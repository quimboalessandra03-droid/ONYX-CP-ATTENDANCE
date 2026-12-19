import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openDatabase } from '../server/database.js';

function hash(password) { const salt=randomBytes(16).toString('hex');return `${salt}:${scryptSync(password,salt,64).toString('hex')}`; }
function legacyDatabase(path, accounts=[['Elijah','admin'],['Existing Operator','staff']]) {
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE users (id INTEGER PRIMARY KEY,name TEXT NOT NULL,username TEXT NOT NULL UNIQUE COLLATE NOCASE,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','staff')));
    CREATE TABLE events (id INTEGER PRIMARY KEY,name TEXT NOT NULL,date TEXT NOT NULL);
    CREATE TABLE departments (id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE);
    CREATE TABLE employees (id INTEGER PRIMARY KEY,employee_id TEXT NOT NULL UNIQUE COLLATE NOCASE,full_name TEXT NOT NULL,department_id INTEGER NOT NULL REFERENCES departments(id));
    CREATE TABLE sessions (token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL);
    CREATE TABLE attendance (id INTEGER PRIMARY KEY,employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,event_id INTEGER NOT NULL REFERENCES events(id),checked_in_at TEXT NOT NULL,checked_in_by INTEGER REFERENCES users(id),UNIQUE(employee_id,event_id));
    CREATE TABLE history (id INTEGER PRIMARY KEY,event_id INTEGER NOT NULL REFERENCES events(id),employee_code TEXT,employee_name TEXT,department TEXT,action TEXT NOT NULL,actor TEXT NOT NULL,occurred_at TEXT NOT NULL,note TEXT);
    INSERT INTO events VALUES (1,'Existing Christmas Party','2026-12-18');
    INSERT INTO departments VALUES (6,'IT');
    INSERT INTO departments VALUES (77,'CUSTOM DEPARTMENT');
    INSERT INTO employees VALUES (42,'legacy-key','Existing Employee',77);`);
  accounts.forEach(([name,role],index)=>db.prepare('INSERT INTO users VALUES (?,?,?,?,?)').run(index+1,name,`legacy-${index}`,hash('old-password'),role));
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(createHash('sha256').update('legacy-session').digest('hex'),1,Date.now()+600000);
  db.exec("INSERT INTO attendance VALUES (9,42,1,'2026-12-18T10:00:00Z',1); INSERT INTO history (id,event_id,action,actor,occurred_at,note) VALUES (1,1,'CHECKED_IN','Original admin','2026-12-18T10:00:00Z','Original history');");
  const original={users:db.prepare('SELECT * FROM users ORDER BY id').all(),attendance:db.prepare('SELECT * FROM attendance').all(),sessions:db.prepare('SELECT * FROM sessions').all()};
  db.close();return original;
}

test('legacy upgrade grants Elijah Superadmin once and preserves existing records',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'onyx-superadmin-migration-')),path=join(directory,'test.sqlite');let db;
  try {
    const original=legacyDatabase(path);db=openDatabase(path);
    assert.equal(db.prepare('SELECT is_superadmin FROM users WHERE id=1').get().is_superadmin,1);
    assert.equal(db.prepare('SELECT is_superadmin FROM users WHERE id=2').get().is_superadmin,0);
    assert.deepEqual(db.prepare('SELECT id,name,username,password_hash,role FROM users ORDER BY id').all().map(user=>({...user})),original.users.map(user=>({...user,role:'admin'})));
    assert.deepEqual(db.prepare('SELECT * FROM sessions').all(),original.sessions);
    assert.deepEqual(db.prepare('SELECT * FROM attendance').all(),original.attendance);
    assert.equal(db.prepare('SELECT department_id FROM employees WHERE id=42').get().department_id,77);
    assert.equal(db.prepare('SELECT name FROM events WHERE id=1').get().name,'Existing Christmas Party');
    assert.equal(db.prepare('SELECT note FROM history WHERE id=1').get().note,'Original history');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
    db.exec("UPDATE users SET name='Event Owner' WHERE id=1");
    db.prepare("INSERT INTO users (name,username,password_hash,role) VALUES ('Elijah','later-account',?,'admin')").run(hash('later'));
    db.close();db=openDatabase(path);
    assert.deepEqual(db.prepare('SELECT id FROM users WHERE is_superadmin=1').all().map(user=>user.id),[1]);
    assert.equal(db.prepare("SELECT count(*) AS n FROM history WHERE action='SUPERADMIN_GRANTED'").get().n,1);
  } finally {db?.close();await rm(directory,{recursive:true,force:true});}
});

test('upgrade never grants Superadmin to a staff member or an ambiguous name',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'onyx-superadmin-ambiguous-'));
  try {
    for(const [index,accounts] of [[['Elijah','staff']],[['Elijah','admin'],['ELIJAH','admin']],[['Another Admin','admin']]].entries()) {
      const path=join(directory,`${index}.sqlite`);legacyDatabase(path,accounts);const db=openDatabase(path);
      assert.equal(db.prepare('SELECT count(*) AS n FROM users WHERE is_superadmin=1').get().n,0);db.close();
    }
  } finally {await rm(directory,{recursive:true,force:true});}
});

test('Superadmin can edit names and reset passwords; other roles cannot',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'onyx-superadmin-api-')),path=join(directory,'test.sqlite'),port=43000+Math.floor(Math.random()*7000),base=`http://127.0.0.1:${port}`;
  legacyDatabase(path);let server,cookie='noel_session=legacy-session',logs='';
  async function start(){server=spawn(process.execPath,['server/index.js'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DB_PATH:path},stdio:['ignore','pipe','pipe']});server.stdout.on('data',value=>logs+=value);server.stderr.on('data',value=>logs+=value);for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)return;}catch{}if(server.exitCode!==null)throw new Error(logs);await delay(100);}throw new Error(logs);}
  async function stop(){if(server&&server.exitCode===null){const ended=new Promise(resolve=>server.once('exit',resolve));server.kill('SIGTERM');await ended;}}
  async function request(route,method='GET',body,as=cookie){const response=await fetch(base+'/api'+route,{method,headers:{Cookie:as,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};}
  try {
    await start();assert.equal((await request('/session')).data.user.is_superadmin,1);
    assert.equal((await request('/users/2','PUT',{name:'Blocked'},'')).status,401);
    await request('/users','POST',{name:'Other Admin',password:'admin-test',role:'admin',is_superadmin:1});
    let users=(await request('/users')).data;const admin=users.find(user=>user.name==='Other Admin');assert.equal(admin.is_superadmin,0);assert.ok(users.every(user=>user.role==='admin'));
    assert.equal((await request('/users','POST',{name:'Removed Staff Role',password:'test',role:'staff'})).status,400);
    assert.equal((await request('/users','POST',{name:'Extra Owner',password:'test',role:'superadmin'})).status,400);
    assert.ok(users.every(user=>!('password_hash' in user)&&!('password' in user)));
    const adminLogin=await request('/login','POST',{name:'Other Admin',password:'admin-test'},'');
    const staffLogin=await request('/login','POST',{name:'Existing Operator',password:'old-password'},'');
    for(const as of [adminLogin.cookie,staffLogin.cookie]) {
      for(const id of [1,2,admin.id])assert.equal((await request(`/users/${id}`,'PUT',{name:'Forbidden',password:'new'},as)).status,403);
    }
    for(const body of [[],{name:''},{name:'X'.repeat(81)},{name:'Existing Operator',password:42},{name:'Existing Operator',role:'admin'},{name:'Existing Operator',is_superadmin:1}])assert.equal((await request('/users/2','PUT',body)).status,400);
    assert.equal((await request('/users/99999','PUT',{name:'Missing'})).status,404);
    assert.equal((await request('/users/no-id','PUT',{name:'Missing'})).status,404);
    assert.equal((await request('/users/2','PUT',{name:'elijah',password:'must-not-change'})).status,409);
    const renamed=await request('/users/2','PUT',{name:'Updated Staff',password:''});assert.equal(renamed.status,200);
    assert.equal(renamed.data.user.is_superadmin,0);assert.ok(!('password_hash' in renamed.data.user));
    assert.equal((await request('/session','GET',undefined,staffLogin.cookie)).data.user.name,'Updated Staff');
    assert.equal((await request('/login','POST',{name:'Updated Staff',password:'old-password'},'')).status,200);
    assert.equal((await request('/login','POST',{name:'Existing Operator',password:'old-password'},'')).status,401);
    const reset=await request('/users/2','PUT',{name:'Updated Staff',password:'replacement-secret'});assert.equal(reset.status,200);
    assert.equal((await request('/state','GET',undefined,staffLogin.cookie)).status,401);
    assert.equal((await request('/login','POST',{name:'Updated Staff',password:'old-password'},'')).status,401);
    assert.equal((await request('/login','POST',{name:'Updated Staff',password:'replacement-secret'},'')).status,200);
    assert.equal((await request(`/users/${admin.id}`,'PUT',{name:'Renamed Admin',password:'new-admin-secret'})).status,200);
    assert.equal((await request('/state','GET',undefined,adminLogin.cookie)).status,401);
    let state=(await request('/state')).data;assert.equal(state.employees[0].checked_in_at,'2026-12-18T10:00:00Z');
    const history=JSON.stringify(state.history);for(const secret of ['replacement-secret','new-admin-secret','must-not-change'])assert.ok(!history.includes(secret));
    const self=await request('/users/1','PUT',{name:'Elijah Owner',password:'new-owner-secret'});assert.equal(self.status,200);assert.ok(self.cookie);
    assert.equal((await request('/state')).status,401);cookie=self.cookie;
    assert.equal((await request('/session')).data.user.name,'Elijah Owner');assert.equal((await request('/session')).data.user.is_superadmin,1);
    await stop();await start();assert.equal((await request('/session')).data.user.is_superadmin,1);
    assert.equal((await request('/login','POST',{name:'Elijah Owner',password:'new-owner-secret'},'')).status,200);
    state=(await request('/state')).data;assert.ok(!JSON.stringify(state.history).includes('new-owner-secret'));
  } finally {await stop();await rm(directory,{recursive:true,force:true});}
});
