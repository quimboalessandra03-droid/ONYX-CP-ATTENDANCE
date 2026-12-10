import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import ExcelJS from 'exceljs';

test('attendance application end-to-end', async t => {
  const temp=await mkdtemp(join(tmpdir(),'noel-attendance-test-'));
  const port=19000+Math.floor(Math.random()*10000),base=`http://127.0.0.1:${port}`;
  let server,cookie='',staffCookie='',logs='';
  async function start() {
    server=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:String(port),DB_PATH:join(temp,'test.sqlite')},stdio:['ignore','pipe','pipe']});
    server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);
    for(let i=0;i<100;i++){try{if((await fetch(`${base}/api/session`)).ok)return;}catch{}if(server.exitCode!==null)throw new Error(logs);await delay(100);}throw new Error(`Server did not start: ${logs}`);
  }
  async function stop() { if(server.exitCode!==null)return;const ended=new Promise(resolve=>server.once('exit',resolve));server.kill('SIGTERM');await ended; }
  async function request(path,{method='GET',body,cookieOverride,headers={}}={}) {
    const response=await fetch(`${base}/api${path}`,{method,headers:{'Content-Type':'application/json',Cookie:cookieOverride??cookie,...headers},body:body===undefined?undefined:JSON.stringify(body)});
    return {response,data:await response.json()};
  }
  try {
    await start();
    await t.test('first-run setup, authentication, and origin protection',async()=>{
      assert.equal((await request('/state')).response.status,401);
      assert.equal((await request('/session')).data.needsSetup,true);
      assert.equal((await request('/setup',{method:'POST',body:{name:'Admin',password:'',eventName:'Team Christmas',eventDate:'2026-12-18'}})).response.status,400);
      const r=await request('/setup',{method:'POST',body:{name:'Alexandra Santos',password:'1',eventName:'Team Christmas 2026',eventDate:'2026-12-18'}});
      assert.equal(r.response.status,201);cookie=r.response.headers.get('set-cookie').split(';')[0];
      assert.match(r.response.headers.get('set-cookie'),/HttpOnly/);assert.match(r.response.headers.get('set-cookie'),/SameSite=Strict/);
      const signedIn=await request('/login',{method:'POST',body:{name:'alexandra santos',password:'1'},cookieOverride:''});
      assert.equal(signedIn.response.status,200);assert.equal(signedIn.data.user.name,'Alexandra Santos');
      assert.equal((await request('/login',{method:'POST',body:{name:'Alexandra Santos',password:'wrong-password'},cookieOverride:''})).response.status,401);
      assert.equal((await request('/setup',{method:'POST',body:{}})).response.status,409);
      assert.equal((await request('/event',{method:'PUT',headers:{Origin:'https://untrusted.example'},body:{name:'Bad',date:'2026-12-20'}})).response.status,403);
      const state=(await request('/state')).data;assert.equal(state.departments.filter(d=>d.id>0).length,11);assert.equal(state.employees.length,0);
    });
    let employeeId;
    await t.test('HTTPS tunnel origin checks and secure session cookies',async()=>{
      const health=await request('/health',{cookieOverride:''});assert.equal(health.response.status,200);assert.equal(health.data.service,'onyx-attendance');
      const proxyHeaders={'X-Forwarded-Proto':'http, https',Origin:`https://127.0.0.1:${port}`};
      const r=await request('/login',{method:'POST',cookieOverride:'',headers:proxyHeaders,body:{name:'Alexandra Santos',password:'1'}});
      assert.equal(r.response.status,200);assert.match(r.response.headers.get('set-cookie'),/; Secure/);
      const blocked=await request('/login',{method:'POST',cookieOverride:'',headers:{...proxyHeaders,Origin:'https://untrusted.example'},body:{name:'Alexandra Santos',password:'1'}});
      assert.equal(blocked.response.status,403);
    });
    await t.test('employee CRUD works without IDs and validates departments',async()=>{
      let r=await request('/employees',{method:'POST',body:{employee_id:'EMP-001',full_name:'Maria Santos',department_id:1}});assert.equal(r.response.status,201);employeeId=r.data.id;
      const unassigned=await request('/employees',{method:'POST',body:{full_name:'Temporary Unassigned'}});assert.equal(unassigned.response.status,201);assert.equal((await request('/state')).data.employees.find(e=>e.id===unassigned.data.id).department_id,0);await request('/employees/'+unassigned.data.id,{method:'DELETE'});
      assert.equal((await request('/employees',{method:'POST',body:{employee_id:'EMP-002',full_name:'Invalid',department_id:99}})).response.status,400);
      assert.equal((await request(`/employees/${employeeId}`,{method:'PUT',body:{employee_id:'EMP-001',full_name:'Maria Angela Santos',department_id:6}})).response.status,200);
      assert.equal((await request('/state')).data.employees[0].department,'IT');
    });
    await t.test('staff can check in but cannot manage or correct records',async()=>{
      assert.equal((await request('/users',{method:'POST',body:{name:'Event Staff',password:'2',role:'staff'}})).response.status,201);
      assert.equal((await request('/users',{method:'POST',body:{name:'event staff',password:'2',role:'staff'}})).response.status,409);
      const r=await request('/login',{method:'POST',body:{name:'Event Staff',password:'2'},cookieOverride:''});assert.equal(r.response.status,200);staffCookie=r.response.headers.get('set-cookie').split(';')[0];
      for(const path of ['/employees','/employees/assign-department','/reset','/users','/import'])assert.equal((await request(path,{method:'POST',body:{},cookieOverride:staffCookie})).response.status,403);
      assert.equal((await request(`/employees/${employeeId}/check-in`,{method:'DELETE',body:{reason:'Test'},cookieOverride:staffCookie})).response.status,403);
      assert.equal((await request('/users',{cookieOverride:staffCookie})).response.status,403);
    });
    await t.test('concurrent check-ins produce exactly one record and real-time update',async()=>{
      const controller=new AbortController();
      const stream=await fetch(`${base}/api/stream`,{headers:{Cookie:cookie},signal:controller.signal});assert.equal(stream.headers.get('content-encoding'),null);const reader=stream.body.getReader();await reader.read();
      const results=await Promise.all(Array.from({length:10},()=>request(`/employees/${employeeId}/check-in`,{method:'POST',cookieOverride:staffCookie})));
      assert.equal(results.filter(r=>r.data.alreadyCheckedIn===false).length,1);assert.equal(results.filter(r=>r.data.alreadyCheckedIn===true).length,9);
      const event=await Promise.race([reader.read(),delay(3000).then(()=>{throw new Error('No live update received');})]);assert.match(new TextDecoder().decode(event.value),/event: update/);controller.abort();
      const state=(await request('/state')).data;assert.equal(state.employees.filter(e=>e.checked_in_at).length,1);assert.equal(state.history.filter(h=>h.action==='CHECKED_IN').length,1);
    });
    await t.test('check-in, accounts, and session survive server restart',async()=>{
      const before=(await request('/state')).data.employees[0].checked_in_at;await stop();await start();
      const state=(await request('/state')).data;assert.equal(state.employees[0].checked_in_at,before);assert.equal((await request('/session')).data.user.name,'Alexandra Santos');
    });
    await t.test('corrections require a reason and preserve the previous check-in in history',async()=>{
      assert.equal((await request(`/employees/${employeeId}/check-in`,{method:'DELETE',body:{reason:''}})).response.status,400);
      assert.equal((await request(`/employees/${employeeId}/check-in`,{method:'DELETE',body:{reason:'Wrong employee selected'}})).response.status,200);
      let state=(await request('/state')).data;assert.equal(state.employees[0].checked_in_at,null);assert.ok(state.history.some(h=>h.action==='CHECK_IN_CORRECTED'&&h.note.includes('Wrong employee selected')&&h.note.includes('Original check-in:')));assert.ok(state.history.some(h=>h.action==='CHECKED_IN'));
      await request(`/employees/${employeeId}/check-in`,{method:'POST'});
    });
    await t.test('CSV and Excel imports preview invalid rows and import atomically',async()=>{
      const csv='Employee ID,Full Name,Department\nEMP-010,Daniel Cruz,INTERNAL SECURITY\nEMP-011,Ana Reyes,TREASURY\nEMP-012,Invalid Department,UNKNOWN\n';
      const preview=await fetch(`${base}/api/import/preview`,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':'employees.csv'},body:csv});const data=await preview.json();assert.equal(data.employees.length,2);assert.equal(data.errorCount,1);
      const result=await request('/import',{method:'POST',body:{employees:data.employees}});assert.equal(result.data.added,2);
      assert.equal((await request('/import',{method:'POST',body:{employees:data.employees}})).data.skipped,2);
      const invalid=await request('/import',{method:'POST',body:{employees:[{employee_id:'EMP-020',full_name:'No partial import',department_id:1},{employee_id:'BAD',full_name:'Invalid',department_id:999}]}});assert.equal(invalid.response.status,400);assert.equal((await request('/state')).data.employees.length,3);
      const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('Employees');sheet.addRows([['Employee ID','Full Name','Department'],['EMP-030','Excel Employee','MARKETING']]);
      const excelPreview=await fetch(`${base}/api/import/preview`,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':'employees.xlsx'},body:Buffer.from(await workbook.xlsx.writeBuffer())});const excelData=await excelPreview.json();assert.equal(excelData.errorCount,0);assert.equal(excelData.employees[0].department_id,8);
      const zeroPreview=await fetch(`${base}/api/import/preview`,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/octet-stream','X-File-Name':'leading-zero.csv'},body:'Employee ID,Full Name,Department\n000123,Leading Zero Employee,ADMIN\n'});assert.equal('employee_id' in (await zeroPreview.json()).employees[0],false);
    });
    await t.test('Excel reports contain employee, timestamp, event, and department totals',async()=>{
      const compressed=await fetch(`${base}/api/state`,{headers:{Cookie:cookie,'Accept-Encoding':'gzip'}});assert.equal(compressed.headers.get('content-encoding'),'gzip');assert.equal((await compressed.json()).employees.length,3);
      const response=await fetch(`${base}/api/export/present`,{headers:{Cookie:staffCookie}});assert.equal(response.status,200);assert.match(response.headers.get('content-disposition'),/\.xlsx/);
      const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));assert.equal(workbook.worksheets.length,3);
      const attendees=workbook.getWorksheet('Present employees');assert.equal(attendees.rowCount,2);assert.equal(attendees.getRow(2).getCell(1).text,'Maria Angela Santos');assert.match(attendees.getRow(2).getCell(3).text,/Z$/);
      const summary=workbook.getWorksheet('Department summary');assert.equal(summary.rowCount,14);assert.equal(summary.getRow(14).getCell(2).value,3);assert.equal(summary.getRow(14).getCell(3).value,1);const security=summary.getRows(2,12).find(row=>row.getCell(1).text==='INTERNAL SECURITY');assert.equal(security.getCell(2).value,1);assert.equal(security.getCell(3).value,0);
      assert.equal((await fetch(`${base}/api/export/employees`,{headers:{Cookie:staffCookie}})).status,403);
      for(const kind of ['employees','template']) assert.equal((await fetch(`${base}/api/export/${kind}`,{headers:{Cookie:cookie}})).status,200);
    });
    await t.test('event updates, reset confirmation, deletion, and history',async()=>{
      assert.equal((await request('/event',{method:'PUT',body:{name:'Our Christmas Party',date:'2026-12-20'}})).response.status,200);
      assert.equal((await request('/event',{method:'PUT',body:{name:'Bad date',date:'2026-02-30'}})).response.status,400);
      assert.equal((await request('/reset',{method:'POST',body:{confirmation:'wrong'}})).response.status,400);
      assert.equal((await request('/state')).data.employees.filter(e=>e.checked_in_at).length,1);
      assert.equal((await request('/reset',{method:'POST',body:{confirmation:'RESET ATTENDANCE'}})).response.status,200);
      let state=(await request('/state')).data;assert.equal(state.employees.filter(e=>e.checked_in_at).length,0);assert.equal(state.employees.length,3);assert.ok(state.history.some(h=>h.action==='ATTENDANCE_RESET'));assert.ok(state.history.some(h=>h.action==='CHECKED_IN'));
      assert.equal((await request(`/employees/${employeeId}`,{method:'DELETE'})).response.status,200);state=(await request('/state')).data;assert.equal(state.employees.length,2);assert.ok(state.history.some(h=>h.action==='EMPLOYEE_DELETED'&&h.employee_name==='Maria Angela Santos'));
      const history=(await request('/history?page=1')).data;assert.equal(history.total,state.history.length);assert.ok(history.items.some(h=>h.action==='EMPLOYEE_DELETED'));
    });
    await t.test('password changes invalidate other sessions and logout ends access',async()=>{
      const oldCookie=cookie;const r=await request('/password',{method:'PUT',body:{currentPassword:'1',password:'3'}});assert.equal(r.response.status,200);cookie=r.response.headers.get('set-cookie').split(';')[0];assert.equal((await request('/state',{cookieOverride:oldCookie})).response.status,401);
      assert.equal((await request('/logout',{method:'POST'})).response.status,200);assert.equal((await request('/state')).response.status,401);
    });
  } finally { await stop();await rm(temp,{recursive:true,force:true}); }
});
