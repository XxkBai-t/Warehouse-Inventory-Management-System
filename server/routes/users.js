import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';

const router = express.Router();

function isProtectedAdmin(username) {
  const protectedAdmin = (process.env.INIT_ADMIN_USER || 'admin').toLowerCase();
  return String(username || '').toLowerCase() === protectedAdmin;
}

// Lightweight list for log filters (all authenticated users can see id & name)
router.get('/options', requireAuth, (req, res) => {
  const users = db
    .prepare('SELECT id, name, username, role, is_active FROM users ORDER BY id ASC')
    .all();
  res.json({ users });
});

// Admin-only full user management
router.get('/', requireAuth, requireRoles('admin'), (req, res) => {
  const users = db
    .prepare('SELECT id, username, name, role, is_active, created_at FROM users ORDER BY id ASC')
    .all();
  res.json({ users });
});

router.post('/', requireAuth, requireRoles('admin'), (req, res) => {
  const { username, password, name, role } = req.body || {};
  const cleanUser = String(username || '').trim();
  const cleanName = String(name || '').trim();
  const cleanPass = String(password || '');

  if (!cleanUser || !cleanName || cleanPass.length < 6) {
    return res.status(400).json({ error: '账号、姓名不能为空，且密码不少于 6 位' });
  }
  if (!['admin', 'operator', 'viewer'].includes(role)) {
    return res.status(400).json({ error: '角色无效' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUser);
  if (existing) {
    return res.status(409).json({ error: '该登录账号已存在' });
  }

  const hash = bcrypt.hashSync(cleanPass, 10);
  const info = db
    .prepare('INSERT INTO users (username, password_hash, name, role, is_active) VALUES (?, ?, ?, ?, 1)')
    .run(cleanUser, hash, cleanName, role);

  const created = db
    .prepare('SELECT id, username, name, role, is_active, created_at FROM users WHERE id = ?')
    .get(info.lastInsertRowid);
  res.status(201).json({ user: created });
});

router.put('/:id', requireAuth, requireRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!target) return res.status(404).json({ error: '用户不存在' });

  if (isProtectedAdmin(target.username)) {
    return res.status(403).json({ error: '系统默认管理员账号受保护，不可更改角色、禁用或修改' });
  }

  const { name, role, is_active } = req.body || {};
  const nextName = name !== undefined ? String(name).trim() : target.name;
  const nextRole = role !== undefined ? role : target.role;
  const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : target.is_active;

  if (!nextName) return res.status(400).json({ error: '姓名不能为空' });
  if (!['admin', 'operator', 'viewer'].includes(nextRole)) {
    return res.status(400).json({ error: '角色无效' });
  }

  // Prevent disabling or demoting the last active admin
  if (target.role === 'admin' && (nextRole !== 'admin' || nextActive === 0)) {
    const activeAdmins = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?")
      .get(userId).count;
    if (activeAdmins === 0) {
      return res.status(400).json({ error: '系统至少保留一个启用的管理员账号' });
    }
  }

  db.prepare('UPDATE users SET name = ?, role = ?, is_active = ? WHERE id = ?').run(
    nextName,
    nextRole,
    nextActive,
    userId
  );

  const updated = db
    .prepare('SELECT id, username, name, role, is_active, created_at FROM users WHERE id = ?')
    .get(userId);
  res.json({ user: updated });
});

router.post('/:id/reset-password', requireAuth, requireRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  const { newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: '新密码不少于 6 位' });
  }
  const target = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId);
  if (!target) return res.status(404).json({ error: '用户不存在' });

  if (isProtectedAdmin(target.username) && req.user.id !== target.id) {
    return res.status(403).json({ error: '无权重置系统默认管理员的密码' });
  }

  const hash = bcrypt.hashSync(String(newPassword), 10);
  db.prepare('UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?').run(
    hash,
    userId
  );
  res.json({ message: '密码已重置，该账号旧设备登录已立即失效' });
});

router.delete('/:id', requireAuth, requireRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user.id) {
    return res.status(400).json({ error: '不能删除当前正在登录的账号' });
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!target) return res.status(404).json({ error: '用户不存在' });

  if (isProtectedAdmin(target.username)) {
    return res.status(403).json({ error: '系统默认管理员账号不可删除' });
  }

  if (target.role === 'admin') {
    const otherActiveAdmins = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?")
      .get(userId).count;
    if (otherActiveAdmins === 0) {
      return res.status(400).json({ error: '系统至少保留一个启用的管理员账号' });
    }
  }

  const logCount = db.prepare('SELECT COUNT(*) AS count FROM stock_logs WHERE user_id = ?').get(userId).count;
  if (logCount > 0) {
    return res.status(400).json({
      error: '该账号已有历史出入库操作记录，为保证日志可追溯不可彻底删除，请使用「禁用」功能',
    });
  }

  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ message: '账号已删除' });
});

export default router;
