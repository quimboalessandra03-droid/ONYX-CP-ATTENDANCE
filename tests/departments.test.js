import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import ExcelJS from 'exceljs';

test('administrators can add persistent departments used by employees, imports, and reports',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'onyx-departments-')),port=53000+Math.floor(Math.random()*7000),base=`http://127.0.0.1:${port}`;
  let server,cookie='',logs='';
  async function start(){server=spawn(process.execPath,['server/index.js'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DB_PATH:join(directory,'test.sqlite')},stdio:['ignore','pipe','pipe']});server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)return;}catch{}if(server.exitCode!==null)throw new Error(logs);await delay(100);}throw new Error(logs);}
  async function stop(){if(server&&server.exitCode===null){const stopped=new Promise(resolve=>server.once('exit',resolve));server.kill('SIGTERM');await stopped;}}
  async function request(path,method='GET',body,as=cookie){const response=await fetch(base+'/api'+path,{method,headers:{Cookie:as,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};}
  try{
    await start();assert.equal((await request('/departments','POST',{name:'Unauthenticated'},'')).status,401);
    const setup=await request('/setup','POST',{name:'Department Admin',password:'test',eventName:'Department Event',eventDate:'2026-12-19'});assert.equal(setup.status,201);cookie=setup.cookie;
    await request('/users','POST',{name:'Department Admin Two',password:'test',role:'admin'});
    const admin=await request('/login','POST',{name:'Department Admin Two',password:'test'},'');
    assert.equal((await request('/departments','POST',{name:'Admin Created'},admin.cookie)).status,201);
    const initial=(await request('/state')).data;
    for(const name of ['', '   ', 42, 'X'.repeat(81)])assert.equal((await request('/departments','POST',{name})).status,400);
    const created=await request('/departments','POST',{name:'  human   resources  '});assert.equal(created.status,201);const department=created.data.department;assert.equal(department.name,'HUMAN RESOURCES');assert.ok(department.id>11);
    for(const name of ['Human Resources','ＨＵＭＡＮ　ＲＥＳＯＵＲＣＥＳ',' Unassigned '])assert.equal((await request('/departments','POST',{name})).status,409);
    let state=(await request('/state')).data;assert.equal(state.departments.length,initial.departments.length+1);for(const old of initial.departments)assert.deepEqual(state.departments.find(d=>d.id===old.id),old);assert.ok(state.history.some(h=>h.action==='DEPARTMENT_ADDED'&&h.department===department.name));
    const original=await request('/employees','POST',{full_name:'Original IT Employee',department_id:6});
    const employee=await request('/employees','POST',{full_name:'New Department Employee',department_id:department.id});assert.equal(employee.status,201);
    await request('/employees/'+employee.data.id+'/check-in','POST');
    const checkedIn=(await request('/state')).data.employees.find(e=>e.id===employee.data.id).checked_in_at;
    const unassigned=await request('/employees','POST',{full_name:'Assign Me Later'});
    assert.equal((await request('/employees/assign-department','POST',{employeeIds:[unassigned.data.id],department_id:department.id})).status,200);
    const previewResponse=await fetch(base+'/api/import/preview',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':'departments.csv'},body:'Name,Department\nImported Department Employee,human   resources\n'});assert.equal(previewResponse.status,200);const preview=await previewResponse.json();assert.equal(preview.errorCount,0);assert.equal(preview.employees[0].department_id,department.id);
    assert.equal((await request('/import','POST',{employees:preview.employees})).data.added,1);
    const exported=await fetch(base+'/api/export/employees',{headers:{Cookie:cookie}});assert.equal(exported.status,200);const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(await exported.arrayBuffer()));const summary=workbook.getWorksheet('Department summary');const row=summary.getRows(2,summary.rowCount-1).find(r=>r.getCell(1).text===department.name);assert.equal(row.getCell(2).value,3);assert.equal(row.getCell(3).value,1);
    await stop();await start();state=(await request('/state')).data;
    assert.equal(state.departments.find(d=>d.id===department.id).name,department.name);assert.equal(state.employees.find(e=>e.id===employee.data.id).checked_in_at,checkedIn);assert.equal(state.employees.find(e=>e.id===original.data.id).department_id,6);assert.equal((await request('/departments','POST',{name:'Human Resources'})).status,409);
  } finally {await stop();await rm(directory,{recursive:true,force:true});}
});
