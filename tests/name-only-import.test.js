import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import ExcelJS from 'exceljs';
import { openDatabase } from '../server/database.js';

test('upgrade retains existing accounts, employee keys, and attendance',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'onyx-upgrade-')),path=join(temp,'existing.sqlite');
  try{
    let db=openDatabase(path);
    db.prepare('DELETE FROM departments WHERE id IN (0,11)').run();
    db.prepare("INSERT INTO users (id,name,username,password_hash,role) VALUES (1,'Existing Administrator','existing-login','existing-password-hash','admin')").run();
    db.prepare("INSERT INTO employees (id,employee_id,full_name,department_id) VALUES (42,'LEGACY-EMP-42','Existing Employee',6)").run();
    db.prepare("INSERT INTO attendance (employee_id,event_id,checked_in_at,checked_in_by) VALUES (42,1,'2026-12-10T05:00:00Z',1)").run();
    db.close();db=openDatabase(path);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n,1);
    assert.equal(db.prepare('SELECT password_hash FROM users WHERE id=1').get().password_hash,'existing-password-hash');
    assert.equal(db.prepare('SELECT employee_id FROM employees WHERE id=42').get().employee_id,'LEGACY-EMP-42');
    assert.equal(db.prepare('SELECT checked_in_at FROM attendance WHERE employee_id=42').get().checked_in_at,'2026-12-10T05:00:00Z');
    assert.equal(db.prepare('SELECT name FROM departments WHERE id=0').get().name,'UNASSIGNED');
    assert.equal(db.prepare('SELECT name FROM departments WHERE id=11').get().name,'INTERNAL SECURITY');assert.equal(db.prepare('SELECT department_id FROM employees WHERE id=42').get().department_id,6);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);db.close();
  }finally{await rm(temp,{recursive:true,force:true});}
});

test('names-only imports, later bulk assignment, and ID-free reports',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'onyx-name-import-')),port=41000+Math.floor(Math.random()*10000),base=`http://127.0.0.1:${port}`;
  let server,cookie='',logs='';
  async function start(){server=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:String(port),DB_PATH:join(temp,'test.sqlite')},stdio:['ignore','pipe','pipe']});server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)return;}catch{}if(server.exitCode!==null)throw new Error(logs);await delay(100);}throw new Error(logs);}
  async function request(path,method='GET',body){const response=await fetch(base+'/api'+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
  async function preview(content,filename,options){const response=await fetch(base+'/api/import/preview',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':filename,...(options?{'X-Import-Options':encodeURIComponent(JSON.stringify(options))}:{})},body:content});assert.equal(response.status,200);return response.json();}
  try{
    await start();const setup=await fetch(base+'/api/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Import Administrator',password:'test',eventName:'Onyx Christmas',eventDate:'2026-12-12'})});assert.equal(setup.status,201);cookie=setup.headers.get('set-cookie').split(';')[0];
    const names=await preview('Full Name\nMaria Santos\nDaniel Cruz\nmaria   santos\n','names.csv');
    assert.equal(names.errorCount,0);assert.equal(names.employees.length,2);assert.equal(names.duplicateRows,1);assert.ok(names.employees.every(e=>e.department_id===0&&!('employee_id'in e)));
    let imported=await request('/import','POST',{employees:names.employees});assert.equal(imported.data.added,2);
    assert.equal((await request('/import','POST',{employees:names.employees})).data.skipped,2);
    const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('Names');sheet.addRows([['Ana Reyes'],['Juan Ramos']]);
    const excel=await preview(Buffer.from(await workbook.xlsx.writeBuffer()),'general-list.xlsx');assert.equal(excel.employees.length,2);assert.equal(excel.employees[0].full_name,'Ana Reyes');assert.ok(excel.employees.every(e=>e.department_id===0));
    await request('/import','POST',{employees:excel.employees});
    const single=await preview('Solo Employee','single.csv');assert.equal(single.employees[0].full_name,'Solo Employee');
    const masterlist=new ExcelJS.Workbook(),masterSheet=masterlist.addWorksheet('General');
    masterSheet.getCell('B4').value='Masterlist First';masterSheet.getCell('B5').value='Masterlist Last';
    for(const column of ['C','D','E','F'])masterSheet.getCell(column+'4').value='ONYX';
    const masterBytes=Buffer.from(await masterlist.xlsx.writeBuffer());
    const selection=await preview(masterBytes,'masterlist.xlsx');assert.equal(selection.needsMapping,undefined);assert.equal(selection.errorCount,0);assert.deepEqual(selection.employees.map(e=>e.full_name),['Masterlist First','Masterlist Last']);assert.equal(selection.mapping,undefined);
    const masterPreview=await preview(masterBytes,'masterlist.xlsx',{sheetId:masterSheet.id,nameColumn:2,departmentColumn:0,startRow:4});
    assert.equal(masterPreview.errorCount,0);assert.deepEqual(masterPreview.employees.map(e=>e.full_name),['Masterlist First','Masterlist Last']);assert.ok(masterPreview.employees.every(e=>e.department_id===0));
    assert.equal((await request('/import','POST',{employees:masterPreview.employees})).data.added,2);
    for(const employee of (await request('/state')).data.employees.filter(e=>e.full_name.startsWith('Masterlist ')))await request('/employees/'+employee.id,'DELETE');
    const mixed=await preview('Name,Department\nAssigned Employee,IT\nPending Employee,\nSecurity Employee,INTERNAL SECURITY\nInvalid Employee,UNKNOWN\n','departments.csv');assert.equal(mixed.errorCount,1);assert.deepEqual(mixed.employees.map(e=>e.department_id),[6,0,11]);
    let state=(await request('/state')).data;assert.equal(state.employees.length,4);assert.ok(state.employees.every(e=>e.department==='UNASSIGNED'&&!('employee_id'in e)));
    const ids=state.employees.slice(0,2).map(e=>e.id);await request('/employees/'+ids[0]+'/check-in','POST');
    const before=(await request('/state')).data.employees.find(e=>e.id===ids[0]).checked_in_at;
    const assigned=await request('/employees/assign-department','POST',{employeeIds:ids,department_id:11});assert.equal(assigned.status,200);assert.equal(assigned.data.updated,2);
    state=(await request('/state')).data;assert.equal(state.employees.filter(e=>e.department_id===11).length,2);assert.equal(state.employees.find(e=>e.id===ids[0]).checked_in_at,before);
    const again=await preview('Full Name\n'+state.employees.find(e=>e.id===ids[0]).full_name+'\n','reimport.csv');assert.equal(again.skipped,1);await request('/import','POST',{employees:again.employees});assert.equal((await request('/state')).data.employees.find(e=>e.id===ids[0]).department_id,11);
    const invalid=await request('/employees/assign-department','POST',{employeeIds:[ids[0],999999],department_id:9});assert.equal(invalid.status,404);assert.equal((await request('/state')).data.employees.find(e=>e.id===ids[0]).department_id,11);
    const changed=await request('/employees/'+ids[0],'PUT',{full_name:'Updated Employee Name'});assert.equal(changed.status,200);state=(await request('/state')).data;assert.equal(state.employees.find(e=>e.id===ids[0]).department_id,0);assert.equal(state.employees.find(e=>e.id===ids[0]).checked_in_at,before);
    for(const kind of ['template','employees','present']){
      const response=await fetch(base+'/api/export/'+kind,{headers:{Cookie:cookie}});assert.equal(response.status,200);const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await response.arrayBuffer()));const exported=book.worksheets[0];const headers=exported.getRow(1).values.slice(1);assert.equal(headers[0],'Full Name');assert.ok(!headers.includes('Employee ID'));assert.ok(headers.includes('Department'));
      if(kind==='present'){assert.equal(exported.getRow(2).getCell(2).text,'UNASSIGNED');const summary=book.getWorksheet('Department summary');assert.ok(summary.getColumn(1).values.includes('UNASSIGNED'));}
    }
  }finally{if(server&&server.exitCode===null){const stopped=new Promise(resolve=>server.once('exit',resolve));server.kill('SIGTERM');await stopped;}await rm(temp,{recursive:true,force:true});}
});
