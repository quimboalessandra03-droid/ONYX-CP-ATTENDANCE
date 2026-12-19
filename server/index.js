import express from 'express';
import compression from 'compression';
import { createServer } from 'node:http';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { openDatabase, transaction, databasePath } from './database.js';
import { deploymentSettings } from './deployment.js';
import { importLayout, cellText } from './employee-import.js';
import { registerDepartmentRoutes, normalizeDepartmentName } from './departments.js';
import { registerUserManagementRoutes } from './user-management.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const deployment = deploymentSettings();
const dbPath = databasePath();
const db = openDatabase(dbPath);
const app = express();
app.disable('x-powered-by');
// Railway terminates HTTPS outside the container; local tunnels connect over loopback.
// A configured public origin remains authoritative for browser mutation requests.
app.set('trust proxy', deployment.railway ? 1 : 'loopback');
app.use((req,res,next) => {
  const local = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  if ((local || deployment.railway) && req.headers['x-forwarded-proto']) {
    const scheme = req.headers['x-forwarded-proto'].split(',').at(-1).trim().toLowerCase();
    if (!['http','https'].includes(scheme)) return res.status(400).json({error:'Invalid forwarded request scheme.'});
    req.headers['x-forwarded-proto'] = scheme;
  }
  next();
});
app.use(compression({filter:(req,res)=>req.path!=='/api/stream' && compression.filter(req,res)}));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  const expectedOrigin = deployment.publicOrigin || `${req.protocol}://${req.get('host')}`;
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin && req.headers.origin !== expectedOrigin) return res.status(403).json({ error: 'Request origin is not allowed.' });
  next();
});
app.use(express.json({ limit: '3mb' }));
const clients = new Map();
const now = () => new Date().toISOString();
const event = () => db.prepare('SELECT * FROM events WHERE id=1').get();
const hashToken = t => createHash('sha256').update(t).digest('hex');
function passwordHash(password) { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`; }
function passwordMatches(password, hash) { const [salt, value] = hash.split(':'); return timingSafeEqual(Buffer.from(value, 'hex'), scryptSync(password, salt, 64)); }
function fail(message, status = 400) { const error = new Error(message); error.status = status; throw error; }
function textValue(value, label, max = 120) { if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(`${label} is required and must be ${max} characters or fewer.`); return value.trim(); }
function validDate(value) { const parsed = new Date(value); if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== value) fail('Enter a valid event date.'); return value; }
function audit(action, user, employee, note = '') { db.prepare('INSERT INTO history (event_id,employee_code,employee_name,department,action,actor,occurred_at,note) VALUES (1,?,?,?,?,?,?,?)').run(employee?.employee_id || null, employee?.full_name || null, employee?.department || null, action, user.name, now(), note); }
function broadcast() { for (const [client, expires] of clients) { if (expires < Date.now()) { client.end(); clients.delete(client); } else client.write('event: update\ndata: {}\n\n'); } }
function closeUserSessions(id) { for (const [client] of clients) { if (client.userId === id) { client.end(); clients.delete(client); } } }
function login(req, res, user) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hashToken(token), user.id, Date.now() + 12 * 60 * 60 * 1000);
  res.cookie('noel_session', token, { httpOnly: true, sameSite: 'strict', secure: req.secure || deployment.publicOrigin.startsWith('https:') || process.env.COOKIE_SECURE === 'true', maxAge: 12 * 60 * 60 * 1000, path: '/' });
}
app.get('/api/health', (req,res) => res.json({ok:true,service:'onyx-attendance'}));
app.use('/api', (req, res, next) => {
  const token = req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('noel_session='))?.slice(13);
  if (token) req.user = db.prepare('SELECT u.id,u.name,u.role,u.is_superadmin,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>?').get(hashToken(token), Date.now());
  next();
});
app.get('/api/session', (req, res) => res.json({ user: req.user || null, needsSetup: !db.prepare('SELECT id FROM users LIMIT 1').get() }));
app.post('/api/setup', (req, res) => {
  if (db.prepare('SELECT id FROM users LIMIT 1').get()) fail('The administrator account has already been created.', 409);
  const name = textValue(req.body.name, 'Name', 80);
  if (typeof req.body.password !== 'string' || req.body.password.length === 0) fail('Enter a password.');
  const eventName = textValue(req.body.eventName, 'Event name'), eventDate = validDate(req.body.eventDate);
  transaction(db, () => {
    db.prepare('INSERT INTO users (name,username,password_hash,role,is_superadmin) VALUES (?,?,?,?,1)').run(name, randomBytes(16).toString('hex'), passwordHash(req.body.password), 'admin');
    db.prepare('UPDATE events SET name=?,date=? WHERE id=1').run(eventName, eventDate);
  });
  const user = db.prepare('SELECT id,name,role,is_superadmin FROM users WHERE name=? COLLATE NOCASE').get(name);
  login(req, res, user); res.status(201).json({ user });
});
const attempts = new Map();
app.post('/api/login', (req, res) => {
  const key = req.ip, current = attempts.get(key);
  if (current && current.until > Date.now() && current.count >= 10) fail('Too many sign-in attempts. Try again in 15 minutes.', 429);
  const { name, password } = req.body;
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || typeof password !== 'string' || !password.length) fail('Enter your name and password.', 401);
  const user = db.prepare('SELECT * FROM users WHERE name=? COLLATE NOCASE').get(name.trim());
  if (!user || !passwordMatches(password, user.password_hash)) {
    const item = current?.until > Date.now() ? current : { count: 0, until: Date.now() + 15*60*1000 };
    item.count++; attempts.set(key, item); fail('Incorrect name or password.', 401);
  }
  attempts.delete(key); login(req, res, user); res.json({ user: { id: user.id, name: user.name, role: user.role, is_superadmin: user.is_superadmin } });
});
app.use('/api', (req,res,next) => { if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' }); next(); });
const admin = (req,res,next) => { if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required.' }); next(); };
registerDepartmentRoutes(app,{db,admin,fail,audit,broadcast});
registerUserManagementRoutes(app,{db,fail,textValue,passwordHash,audit,broadcast,closeUserSessions,login});
app.post('/api/logout', (req,res) => {
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
  for (const [client] of clients) { if (client.userId === req.user.id) { client.end(); clients.delete(client); } }
  res.clearCookie('noel_session', { path: '/' }); res.json({ ok: true });
});
app.get('/api/state', (req,res) => {
  const employees = db.prepare(`SELECT e.id,e.full_name,e.department_id,d.name AS department,a.checked_in_at,u.name AS checked_in_by FROM employees e JOIN departments d ON d.id=e.department_id LEFT JOIN attendance a ON a.employee_id=e.id AND a.event_id=1 LEFT JOIN users u ON u.id=a.checked_in_by ORDER BY e.full_name COLLATE NOCASE`).all();
  res.json({ event: event(), departments: db.prepare('SELECT * FROM departments ORDER BY CASE WHEN id=0 THEN 1 ELSE 0 END,id').all(), employees, history: req.user.role === 'admin' ? db.prepare('SELECT * FROM history ORDER BY id DESC LIMIT 500').all() : [] });
});
app.get('/api/history', admin, (req,res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  res.json({ items: db.prepare('SELECT * FROM history ORDER BY id DESC LIMIT 100 OFFSET ?').all((page-1)*100), total: db.prepare('SELECT COUNT(*) AS n FROM history').get().n });
});
app.get('/api/stream', (req,res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Connection': 'keep-alive', 'Cache-Control': 'no-cache' });
  res.write('retry: 3000\n\n'); res.userId = req.user.id; clients.set(res, req.user.expires_at);
  const timer = setInterval(() => { if (req.user.expires_at < Date.now()) res.end(); else res.write(': heartbeat\n\n'); }, 25000);
  req.on('close', () => { clients.delete(res); clearInterval(timer); });
});
function employeeById(id) { const employee = db.prepare('SELECT e.*,d.name AS department FROM employees e JOIN departments d ON d.id=e.department_id WHERE e.id=?').get(id); if (!employee) fail('Employee not found.', 404); return employee; }
const nameKey = name => name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
function employeeInput(body) {
  const full_name = textValue(body.full_name, 'Full name', 120).replace(/\s+/g,' ');
  const department_id = body.department_id == null || body.department_id === '' ? 0 : Number(body.department_id);
  if (!Number.isSafeInteger(department_id) || !db.prepare('SELECT id FROM departments WHERE id=?').get(department_id)) fail('Choose a department or leave it Unassigned.');
  return { full_name, department_id };
}
function internalEmployeeKey() { return 'auto_' + randomBytes(16).toString('hex'); }
app.post('/api/employees', admin, (req,res) => {
  const e = employeeInput(req.body);
  const id = transaction(db, () => { const result = db.prepare('INSERT INTO employees (employee_id,full_name,department_id) VALUES (?,?,?)').run(internalEmployeeKey(),e.full_name,e.department_id); audit('EMPLOYEE_ADDED',req.user, employeeById(result.lastInsertRowid)); return Number(result.lastInsertRowid); });
  broadcast(); res.status(201).json({ id });
});
app.post('/api/employees/assign-department', admin, (req,res) => {
  const department_id = Number(req.body.department_id);
  if (!Number.isSafeInteger(department_id) || !db.prepare('SELECT id FROM departments WHERE id=?').get(department_id)) fail('Choose a department.');
  if (!Array.isArray(req.body.employeeIds) || !req.body.employeeIds.length || req.body.employeeIds.length>10000 || req.body.employeeIds.some(id=>!Number.isSafeInteger(id)||id<1)) fail('Select between 1 and 10,000 employees.');
  const ids=[...new Set(req.body.employeeIds)];
  transaction(db,()=>{
    const employees=ids.map(employeeById);
    const update=db.prepare('UPDATE employees SET department_id=? WHERE id=?');
    for(const e of employees) { update.run(department_id,e.id); audit('DEPARTMENT_ASSIGNED',req.user,employeeById(e.id),'Previously '+e.department); }
  });
  broadcast();res.json({updated:ids.length});
});
app.put('/api/employees/:id', admin, (req,res) => {
  const old = employeeById(req.params.id), e = employeeInput(req.body);
  transaction(db, () => { db.prepare('UPDATE employees SET full_name=?,department_id=? WHERE id=?').run(e.full_name,e.department_id,old.id); audit('EMPLOYEE_EDITED',req.user,employeeById(old.id),'Previously '+old.full_name+' · '+old.department); });
  broadcast(); res.json({ ok:true });
});
app.delete('/api/employees/:id', admin, (req,res) => {
  const e = employeeById(req.params.id);
  transaction(db, () => { audit('EMPLOYEE_DELETED',req.user,e); db.prepare('DELETE FROM employees WHERE id=?').run(e.id); });
  broadcast(); res.json({ ok:true });
});
app.post('/api/employees/:id/check-in', (req,res) => {
  const e = employeeById(req.params.id);
  const result = transaction(db, () => {
    const existing = db.prepare('SELECT checked_in_at FROM attendance WHERE employee_id=? AND event_id=1').get(e.id);
    if (existing) return { alreadyCheckedIn:true, checked_in_at:existing.checked_in_at };
    const time = now(); db.prepare('INSERT INTO attendance (employee_id,event_id,checked_in_at,checked_in_by) VALUES (?,1,?,?)').run(e.id,time,req.user.id);
    audit('CHECKED_IN',req.user,e,`Check-in timestamp: ${time}`); return { alreadyCheckedIn:false, checked_in_at:time };
  });
  broadcast(); res.json(result);
});
app.delete('/api/employees/:id/check-in', admin, (req,res) => {
  const e = employeeById(req.params.id), reason = textValue(req.body.reason, 'Correction reason', 300);
  transaction(db, () => { const previous=db.prepare('SELECT checked_in_at FROM attendance WHERE employee_id=? AND event_id=1').get(e.id); if (!previous) fail('This employee has not checked in.',409); db.prepare('DELETE FROM attendance WHERE employee_id=? AND event_id=1').run(e.id); audit('CHECK_IN_CORRECTED',req.user,e,`${reason} | Original check-in: ${previous.checked_in_at}`); });
  broadcast(); res.json({ ok:true });
});
app.put('/api/event', admin, (req,res) => {
  const name = textValue(req.body.name,'Event name'), date = validDate(req.body.date);
  transaction(db, () => { db.prepare('UPDATE events SET name=?,date=? WHERE id=1').run(name,date); audit('EVENT_UPDATED',req.user,null,`${name} · ${date}`); });
  broadcast(); res.json({ ok:true });
});
app.post('/api/reset', admin, (req,res) => {
  if (req.body.confirmation !== 'RESET ATTENDANCE') fail('Type RESET ATTENDANCE to confirm.');
  const count = db.prepare('SELECT COUNT(*) AS n FROM attendance WHERE event_id=1').get().n;
  transaction(db, () => { audit('ATTENDANCE_RESET',req.user,null,`${count} check-ins cleared. Previous check-in times remain in history.`); db.prepare('DELETE FROM attendance WHERE event_id=1').run(); });
  broadcast(); res.json({ ok:true });
});
app.delete('/api/demo-employees', admin, (req,res) => {
  if (req.body.confirmation !== 'REMOVE SAMPLE DATA') fail('Type REMOVE SAMPLE DATA to confirm.');
  transaction(db, () => { const demo = db.prepare("SELECT id FROM employees WHERE employee_id LIKE 'DEMO-%'").all(); for(const e of demo) { audit('EMPLOYEE_DELETED',req.user,employeeById(e.id),'Sample data removed'); db.prepare('DELETE FROM employees WHERE id=?').run(e.id); } });
  broadcast(); res.json({ok:true});
});
app.get('/api/users', admin, (req,res) => res.json(db.prepare('SELECT id,name,role,is_superadmin FROM users ORDER BY name').all()));
app.post('/api/users', admin, (req,res) => {
  const name = textValue(req.body.name,'Name',80);
  if (db.prepare('SELECT id FROM users WHERE name=? COLLATE NOCASE').get(name)) fail('An account with this name already exists. Use a distinct full name.',409);
  if (req.body.role !== 'admin') fail('New accounts must use the Admin access level.');
  if (typeof req.body.password !== 'string' || req.body.password.length === 0) fail('Enter a password.');
  transaction(db, () => {
    db.prepare('INSERT INTO users (name,username,password_hash,role) VALUES (?,?,?,?)').run(name,randomBytes(16).toString('hex'),passwordHash(req.body.password),req.body.role);
    audit('USER_CREATED',req.user,null,`Account created: ${name} (Admin).`);
  });
  broadcast();
  res.status(201).json({ok:true});
});
app.put('/api/password', (req,res) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (typeof req.body.currentPassword !== 'string' || !passwordMatches(req.body.currentPassword,user.password_hash)) fail('Your current password is incorrect.');
  if (typeof req.body.password !== 'string' || req.body.password.length === 0) fail('Enter a password.');
  transaction(db, () => { db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHash(req.body.password),user.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id); });
  for (const [client] of clients) { if(client.userId === user.id) { client.end(); clients.delete(client); } }
  login(req,res,user); res.json({ok:true});
});
app.post('/api/import/preview', admin, express.raw({ type:'application/octet-stream',limit:'8mb' }), async (req,res,next) => {
  try {
    if (!Buffer.isBuffer(req.body) || !req.body.length) fail('Choose an Excel (.xlsx) or CSV file.');
    const filename = decodeURIComponent(req.headers['x-file-name'] || '');
    const workbook = new ExcelJS.Workbook();
    if (/\.xlsx$/i.test(filename)) await workbook.xlsx.load(req.body);
    else if (/\.csv$/i.test(filename)) await workbook.csv.read(Readable.from([req.body]), { map: value => value });
    else fail('Only .xlsx and .csv files are supported.');
    let options={};
    if(req.headers['x-import-options']) {
      try { options=JSON.parse(decodeURIComponent(req.headers['x-import-options'])); } catch { fail('Choose valid import columns.'); }
      if(!options||typeof options!=='object'||Array.isArray(options))fail('Choose valid import columns.');
    }
    const {sheet,nameColumn,departmentColumn,startRow,needsMapping,mapping}=importLayout(workbook,options);
    if(needsMapping)return res.json({needsMapping:true,mapping,employees:[],errors:[],errorCount:0,skipped:0,duplicateRows:0});
    const employees = [], errors = [], seen = new Set();let duplicateRows=0;
    let employeeRows=0;
    for(let i=startRow; i<=sheet.rowCount; i++) {
      const row = sheet.getRow(i); if (!row.actualCellCount) continue;
      try {
        const full_name = cellText(row.getCell(nameColumn)).trim();
        const dept = departmentColumn>0?normalizeDepartmentName(cellText(row.getCell(departmentColumn))):'';
        if (!full_name && !dept) continue;
        if(++employeeRows>10000)fail('Import up to 10,000 employees at a time.');
        const unassigned=['','UNASSIGNED','NOT ASSIGNED','N/A','-'].includes(dept);
        const department=unassigned?{id:0}:db.prepare('SELECT id FROM departments WHERE name=?').get(dept);
        const e = employeeInput({full_name,department_id:department?.id ?? -1});
        const key=nameKey(e.full_name);
        if(seen.has(key)) { duplicateRows++;continue; }
        seen.add(key);employees.push(e);
      } catch(error) { errors.push('Row '+i+': '+error.message); }
    }
    const existing = new Set(db.prepare('SELECT full_name FROM employees').all().map(e=>nameKey(e.full_name)));
    res.json({ employees, errors:errors.slice(0,50), errorCount:errors.length, skipped:employees.filter(e=>existing.has(nameKey(e.full_name))).length, duplicateRows, mapping });
  } catch(error) { next(error.status ? error : Object.assign(new Error('This file could not be read. Check the file format and try again.'),{status:400})); }
});
app.post('/api/import', admin, (req,res) => {
  if (!Array.isArray(req.body.employees) || !req.body.employees.length || req.body.employees.length>10000) fail('Provide between 1 and 10,000 employees.');
  const employees = req.body.employees.map(employeeInput); let added=0, skipped=0;
  transaction(db, () => {
    const existing=new Set(db.prepare('SELECT full_name FROM employees').all().map(e=>nameKey(e.full_name)));
    const insert = db.prepare('INSERT INTO employees (employee_id,full_name,department_id) VALUES (?,?,?)');
    for(const e of employees) {
      const key=nameKey(e.full_name);
      if(existing.has(key)){skipped++;continue;}
      insert.run(internalEmployeeKey(),e.full_name,e.department_id);existing.add(key);added++;
    }
    audit('EMPLOYEES_IMPORTED',req.user,null,added+' added; '+skipped+' existing names skipped.');
  }); broadcast(); res.json({added,skipped});
});
app.get('/api/export/:kind', async (req,res,next) => {
  try {
    if (!['present','employees','template'].includes(req.params.kind)) fail('Report not found.',404);
    if(req.params.kind !== 'present' && req.user.role !== 'admin') fail('Administrator access is required.',403);
    const workbook = new ExcelJS.Workbook(); workbook.creator='Onyx Casino Attendance'; workbook.created=new Date();
    const sheet=workbook.addWorksheet(req.params.kind==='present'?'Present employees':req.params.kind==='template'?'Import template':'Employees');
    sheet.columns=[{header:'Full Name',key:'full_name',width:32},{header:'Department',key:'department',width:32},...(req.params.kind==='present'?[{header:'Time Checked In (UTC)',key:'checked_in_at',width:28}]:[])];
    let rows=[];
    if(req.params.kind==='template') rows=[{full_name:'Employee Full Name',department:''}];
    else rows=db.prepare(`SELECT e.full_name,d.name AS department,a.checked_in_at FROM employees e JOIN departments d ON d.id=e.department_id LEFT JOIN attendance a ON a.employee_id=e.id AND a.event_id=1 ${req.params.kind==='present'?'WHERE a.id IS NOT NULL':''} ORDER BY d.name,e.full_name`).all();
    rows.forEach(row=>sheet.addRow(row)); sheet.views=[{state:'frozen',ySplit:1}]; sheet.autoFilter={from:'A1',to:`${req.params.kind==='present'?'C':'B'}${Math.max(rows.length+1,1)}`};
    const summary=workbook.addWorksheet('Department summary');
    summary.columns=[{header:'Department',key:'department',width:32},{header:'Total employees',key:'total',width:20},{header:'Present',key:'present',width:16},{header:'Absent',key:'absent',width:16}];
    db.prepare('SELECT d.name AS department,COUNT(e.id) AS total,COUNT(a.id) AS present,COUNT(e.id)-COUNT(a.id) AS absent FROM departments d LEFT JOIN employees e ON e.department_id=d.id LEFT JOIN attendance a ON a.employee_id=e.id AND a.event_id=1 GROUP BY d.id ORDER BY CASE WHEN d.id=0 THEN 1 ELSE 0 END,d.id').all().forEach(r=>summary.addRow(r));
    summary.addRow({department:'TOTAL',total:summary.getColumn('total').values.slice(2).reduce((a,b)=>a+(Number(b)||0),0),present:summary.getColumn('present').values.slice(2).reduce((a,b)=>a+(Number(b)||0),0),absent:summary.getColumn('absent').values.slice(2).reduce((a,b)=>a+(Number(b)||0),0)});
    const details=workbook.addWorksheet('Event details'); details.addRows([['CHRISTMAS PARTY EMPLOYEE ATTENDANCE'],['Event',event().name],['Event date',event().date],['Generated at (UTC)',now()],['Present employees',db.prepare('SELECT COUNT(*) AS n FROM attendance WHERE event_id=1').get().n]]); details.getColumn(1).width=45; details.getColumn(2).width=40; const logoId=workbook.addImage({filename:resolve(root,'public/onyx-logo.png'),extension:'png'}); details.addImage(logoId,{tl:{col:3,row:0},ext:{width:160,height:160}});
    for(const s of workbook.worksheets) { s.getRow(1).font={bold:true,color:{argb:'FFE4C279'}}; s.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF1D1B16'}}; s.getRow(1).height=28; s.pageSetup={paperSize:9,orientation:'portrait',fitToPage:true,fitToWidth:1,fitToHeight:0}; }
    res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition',`attachment; filename="onyx-casino-${req.params.kind}-${event().date}.xlsx"`);
    const buffer=await workbook.xlsx.writeBuffer(); res.send(Buffer.from(buffer));
  }catch(error){next(error);}
});
app.use('/api', (req,res) => res.status(404).json({error:'API route not found.'}));
app.use((error,req,res,next) => {
  if (res.headersSent) return next(error);
  if (error.message?.includes('UNIQUE constraint failed')) return res.status(409).json({error:'This account already exists.'});
  const status=error.status || 500;
  if(status>=500) console.error(error);
  res.status(status).json({error:status>=500?'The server could not complete this request. Please try again.':error.message});
});
const server=createServer(app);
if(process.argv.includes('--dev')) {
  const {createServer:createViteServer}=await import('vite');
  const vite=await createViteServer({root,server:{middlewareMode:true,hmr:{server}},appType:'spa'});
  app.use(vite.middlewares);
} else { app.use(express.static(resolve(root,'dist'))); app.get('/{*path}', (req,res)=>res.sendFile(resolve(root,'dist/index.html'))); }
const port=Number(process.env.PORT)||3000;
server.listen(port,deployment.host,()=>{
  console.log(`\n  Onyx Casino Attendance is ready at http://${deployment.host}:${port}\n  Database: ${dbPath}\n  Public origin: ${deployment.publicOrigin || 'same as the incoming request'}\n`);
  if (deployment.railway && !process.env.RAILWAY_VOLUME_MOUNT_PATH) console.warn('Attach a Railway volume before creating the administrator account. Without persistent storage, redeploying can erase accounts and attendance.');
});
function shutdown(){ for(const [client] of clients) client.end(); server.close(()=>{db.close();process.exit(0);}); }
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
