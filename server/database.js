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
  const insert = db.prepare('INSERT OR IGNORE INTO departments (id,name) VALUES (?,?)');
  // A staging group keeps existing employee/attendance keys intact during upgrades.
  insert.run(0, 'UNASSIGNED');
  DEPARTMENTS.forEach((name, i) => insert.run(i + 1, name));
  db.prepare('INSERT OR IGNORE INTO events (id,name,date) VALUES (1,?,?)').run('Onyx Casino Christmas Party', '2026-12-18');
  return db;
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const value = fn(); db.exec('COMMIT'); return value; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

