import {transaction} from './database.js';

export const normalizeDepartmentName = name => name.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();

export function registerDepartmentRoutes(app,{db,admin,fail,audit,broadcast}) {
  app.post('/api/departments',admin,(req,res)=>{
    if(typeof req.body.name!=='string')fail('Enter a department name.');
    const name=normalizeDepartmentName(req.body.name);
    if(!name||name.length>80)fail('Department name is required and must be 80 characters or fewer.');
    const department=transaction(db,()=>{
      if(db.prepare('SELECT id FROM departments WHERE name=? COLLATE NOCASE').get(name))fail('This department already exists.',409);
      const result=db.prepare('INSERT INTO departments (name) VALUES (?)').run(name);
      audit('DEPARTMENT_ADDED',req.user,{department:name},`Added department: ${name}`);
      return {id:Number(result.lastInsertRowid),name};
    });
    broadcast();res.status(201).json({department});
  });
}
