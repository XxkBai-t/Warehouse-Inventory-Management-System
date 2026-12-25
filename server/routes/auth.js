import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import {
  JWT_SECRET,
  requireAuth,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailure,
} from '../middleware/auth.js';

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password, rememberDays = 30 } = req.body || {};
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');

  if (!cleanUser || !cleanPass) {
    return res.status(400).json({ error: '请输入账号和密码' });
  }

  const rateKey = `${req.ip}:${cleanUser.toLowerCase()}`;
  const rateCheck = checkLoginRateLimit(rateKey);
  if (!rateCheck.allowed) {
    return res.status(429).json({ error: `登录失败次数过多，请 ${rateCheck.waitMinutes} 分钟后再试` });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUser);
  if (!user || !bcrypt.compareSync(cleanPass, user.password_hash)) {
    recordLoginFailure(rateKey);
    return res.status(401).json({ error: '账号或密码错误' });
  }

  if (!user.is_active) {
    return res.status(403).json({ error: '该账号已被禁用，请联系管理员' });
  }

  clearLoginFailure(rateKey);

  const days = Math.min(90, Math.max(1, Number(rememberDays) || 30));
  const token = jwt.sign(
    { userId: user.id, tv: user.token_version ?? 0 },
    JWT_SECRET,
    { expiresIn: `${days}d` }
  );

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
    },
  });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/change-password', requireAuth, (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  if (!oldPassword || !newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: '请输入原密码，且新密码不少于 6 位' });
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(oldPassword), user.password_hash)) {
    return res.status(400).json({ error: '原密码不正确' });
  }

  const newHash = bcrypt.hashSync(String(newPassword), 10);
  const nextVersion = (user.token_version ?? 0) + 1;
  db.prepare('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?').run(
    newHash,
    nextVersion,
    req.user.id
  );
  const freshToken = jwt.sign({ userId: req.user.id, tv: nextVersion }, JWT_SECRET, {
    expiresIn: '30d',
  });
  res.json({ message: '密码已更新，其他已登录设备已自动下线', token: freshToken });
});

export default router;
