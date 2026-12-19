import { transaction } from './database.js';

export function registerUserManagementRoutes(app, { db, fail, textValue, passwordHash, audit, broadcast, closeUserSessions, login }) {
  const superadmin = (req, res, next) => {
    if (req.user.role !== 'admin' || req.user.is_superadmin !== 1) return res.status(403).json({ error: 'Superadmin access is required.' });
    next();
  };
  app.put('/api/users/:id', superadmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) fail('User not found.', 404);
    const user = db.prepare('SELECT id,name,role,is_superadmin FROM users WHERE id=?').get(id);
    if (!user) fail('User not found.', 404);
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) fail('Enter the user account details.');
    if (Object.keys(req.body).some(key => !['name', 'password'].includes(key))) fail('Only the name and a new password can be changed here.');
    const name = textValue(req.body.name, 'Name', 80);
    if (db.prepare('SELECT id FROM users WHERE name=? COLLATE NOCASE AND id<>?').get(name, id)) fail('An account with this name already exists. Use a distinct full name.', 409);
    if (req.body.password !== undefined && typeof req.body.password !== 'string') fail('Enter a valid new password.');
    const resetPassword = typeof req.body.password === 'string' && req.body.password.length > 0;
    transaction(db, () => {
      db.prepare('UPDATE users SET name=? WHERE id=?').run(name, id);
      if (resetPassword) {
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHash(req.body.password), id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      }
      audit('USER_UPDATED', req.user, null, `Account ${id}: ${user.name} → ${name}.${resetPassword ? ' Password reset; previous sessions revoked.' : ''}`);
    });
    const updated = { ...user, name };
    if (resetPassword) {
      closeUserSessions(id);
      if (id === req.user.id) login(req, res, updated);
    }
    broadcast();
    res.json({ user: updated });
  });
}
