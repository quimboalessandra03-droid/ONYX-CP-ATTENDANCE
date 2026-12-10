import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { deploymentSettings } from '../server/deployment.js';
import { databasePath } from '../server/database.js';

test('Railway uses its HTTPS public origin and mounted database',()=>{
  assert.deepEqual(deploymentSettings({RAILWAY_PUBLIC_DOMAIN:'onyx-cp-attendance-production.up.railway.app'}),{
    railway:true,publicOrigin:'https://onyx-cp-attendance-production.up.railway.app',host:'0.0.0.0'
  });
  assert.equal(deploymentSettings({RAILWAY_PUBLIC_DOMAIN:'default.up.railway.app',PUBLIC_ORIGIN:'https://event.example.com/'}).publicOrigin,'https://event.example.com');
  assert.equal(deploymentSettings({}).host,'127.0.0.1');
  assert.throws(()=>deploymentSettings({PUBLIC_ORIGIN:'https://event.example.com/login'}));
  assert.throws(()=>deploymentSettings({PUBLIC_ORIGIN:'https://user:password@event.example.com'}));
  assert.equal(databasePath({RAILWAY_VOLUME_MOUNT_PATH:'/data'}),join('/data','attendance.sqlite'));
  assert.equal(databasePath({RAILWAY_VOLUME_MOUNT_PATH:'/data',DB_PATH:'/custom/existing.sqlite'}),'/custom/existing.sqlite');
});

test('Railway setup accepts the public website and preserves the first administrator',async()=>{
  const volume=await mkdtemp(join(tmpdir(),'onyx-railway-volume-'));
  const port=30000+Math.floor(Math.random()*10000),base=`http://127.0.0.1:${port}`;
  const origin='https://onyx-cp-attendance-production.up.railway.app';
  let server,logs='',accountId;
  async function start(){
    const env={...process.env,PORT:String(port),HOST:'127.0.0.1',RAILWAY_ENVIRONMENT_ID:'test-railway-environment',RAILWAY_PUBLIC_DOMAIN:'onyx-cp-attendance-production.up.railway.app',RAILWAY_VOLUME_MOUNT_PATH:volume};
    delete env.DB_PATH;delete env.PUBLIC_ORIGIN;
    server=spawn(process.execPath,['server/index.js'],{env,stdio:['ignore','pipe','pipe']});
    server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);
    for(let i=0;i<100;i++){try{if((await fetch(`${base}/api/health`)).ok)return;}catch{}if(server.exitCode!==null)throw new Error(logs);await delay(100);}
    throw new Error(`Railway simulation did not start: ${logs}`);
  }
  async function stop(){if(!server||server.exitCode!==null)return;const ended=new Promise(resolve=>server.once('exit',resolve));server.kill('SIGTERM');await ended;}
  async function post(path,body,headers={}){
    const response=await fetch(`${base}/api${path}`,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,'X-Forwarded-Proto':'https','X-Forwarded-Host':'onyx-cp-attendance-production.up.railway.app',...headers},body:JSON.stringify(body)});
    return {response,data:await response.json()};
  }
  const account={name:'Permanent Administrator',password:'event-password',eventName:'Onyx Casino Christmas Party',eventDate:'2026-12-12'};
  try{
    await start();
    assert.equal((await (await fetch(`${base}/api/session`)).json()).needsSetup,true);
    // The upstream Host is internal/loopback here, while Origin is the public HTTPS URL.
    const setup=await post('/setup',account);
    assert.equal(setup.response.status,201);accountId=setup.data.user.id;
    assert.match(setup.response.headers.get('set-cookie'),/; Secure/);
    assert.equal((await post('/setup',{...account,name:'Replacement Admin'})).response.status,409);
    assert.equal((await post('/login',{name:account.name,password:account.password},{Origin:'https://untrusted.example','X-Forwarded-Host':'untrusted.example'})).response.status,403);
    await stop();await start();
    const session=await (await fetch(`${base}/api/session`)).json();
    assert.equal(session.needsSetup,false);assert.equal(session.user,null);
    const signIn=await post('/login',{name:account.name,password:account.password});
    assert.equal(signIn.response.status,200);assert.equal(signIn.data.user.id,accountId);
    assert.equal(signIn.data.user.role,'admin');
    assert.equal((await post('/setup',{...account,name:'Another Admin'})).response.status,409);
    assert.equal((await post('/login',{name:account.name,password:'incorrect'})).response.status,401);
  }finally{await stop();await rm(volume,{recursive:true,force:true});}
});
