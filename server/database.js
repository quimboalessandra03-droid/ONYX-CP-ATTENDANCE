import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';

// Append new departments so existing employee assignments keep their stored IDs.
export const DEPARTMENTS = ['ADMIN', 'BAR', 'CANTEEN', 'CONCIERGE', 'HOUSEKEEPING', 'IT', 'MAINTENANCE', 'MARKETING', 'SLOT MACHINE TECHNICIAN', 'TREASURY', 'INTERNAL SECURITY'];

export function databasePath(env = process.env) {
  return env.DB_PATH || (env.RAILWAY_VOLUME_MOUNT_PATH ? join(env.RAILWAY_VOLUME_MOUNT_PATH,'attendance.sqlite') : 'data/attendance.sqlite');
}

export function openDatabase(path = databasePath()) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS departments (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','staff')));
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS employees (id INTEGER PRIMARY KEY, employee_id TEXT NOT NULL UNIQUE COLLATE NOCASE, full_name TEXT NOT NULL, department_id INTEGER NOT NULL REFERENCES departments(id));
    CREATE TABLE IF NOT EXISTS attendance (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, event_id INTEGER NOT NULL REFERENCES events(id), checked_in_at TEXT NOT NULL, checked_in_by INTEGER REFERENCES users(id), UNIQUE(employee_id,event_id));
    CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id), employee_code TEXT, employee_name TEXT, department TEXT, action TEXT NOT NULL, actor TEXT NOT NULL, occurred_at TEXT NOT NULL, note TEXT);
    CREATE INDEX IF NOT EXISTS attendance_event ON attendance(event_id);
    CREATE INDEX IF NOT EXISTS employee_department ON employees(department_id);`);
  db.prepare('INSERT OR IGNORE INTO events (id,name,date) VALUES (1,?,?)').run('Onyx Casino Christmas Party', '2026-12-18');
  // Keep existing user IDs and foreign keys intact while upgrading account access.
  transaction(db, () => {
    if (!db.prepare('PRAGMA table_info(users)').all().some(column => column.name === 'is_superadmin')) {
      db.exec('ALTER TABLE users ADD COLUMN is_superadmin INTEGER NOT NULL DEFAULT 0 CHECK(is_superadmin IN (0,1))');
    }
    db.exec('CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY); CREATE UNIQUE INDEX IF NOT EXISTS single_superadmin ON users(is_superadmin) WHERE is_superadmin=1;');
    const migration = 'elijah-superadmin-v1';
    if (!db.prepare('SELECT name FROM app_migrations WHERE name=?').get(migration)) {
      const matches = db.prepare("SELECT id,name,role FROM users WHERE trim(name)=? COLLATE NOCASE").all('Elijah');
      if (matches.length === 1 && matches[0].role === 'admin' && !db.prepare('SELECT id FROM users WHERE is_superadmin=1').get()) {
        db.prepare('UPDATE users SET is_superadmin=1 WHERE id=?').run(matches[0].id);
        db.prepare("INSERT INTO history (event_id,action,actor,occurred_at,note) VALUES (1,'SUPERADMIN_GRANTED','System',?,?)").run(new Date().toISOString(), `Existing administrator ${matches[0].name} (account ${matches[0].id}) upgraded to Superadmin.`);
      }
      db.prepare('INSERT INTO app_migrations (name) VALUES (?)').run(migration);
    }
    if (!db.prepare('SELECT name FROM app_migrations WHERE name=?').get('admin-only-roles-v1')) {
      const converted = db.prepare("UPDATE users SET role='admin' WHERE role='staff'").run().changes;
      if (converted) db.prepare("INSERT INTO history (event_id,action,actor,occurred_at,note) VALUES (1,'ACCOUNT_ROLES_UPDATED','System',?,?)").run(new Date().toISOString(), `${converted} Event staff accounts changed to Admin. Existing passwords and sessions retained.`);
      db.prepare('INSERT INTO app_migrations (name) VALUES (?)').run('admin-only-roles-v1');
    }
  });
  const insert = db.prepare('INSERT OR IGNORE INTO departments (id,name) VALUES (?,?)');
  // A staging group keeps existing employee/attendance keys intact during upgrades.
  insert.run(0, 'UNASSIGNED');
  DEPARTMENTS.forEach((name, i) => insert.run(i + 1, name));
  return db;
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const value = fn(); db.exec('COMMIT'); return value; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

