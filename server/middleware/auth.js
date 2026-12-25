import jwt from 'jsonwebtoken';
import { db } from '../db.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'warehouse-inventory-secret-change-in-prod-2026';

// Simple in-memory login rate limiter (max 10 failed attempts per IP+username in 15 mins)
const loginAttempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

export function checkLoginRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return { allowed: true };
  if (now > entry.resetAt) {
    loginAttempts.delete(key);
    return { allowed: true };
  }
  if (entry.count >= MAX_ATTEMPTS) {
    const waitMinutes = Math.ceil((entry.resetAt - now) / 60000);
    return { allowed: false, waitMinutes };
  }
  return { allowed: true };
}

export function recordLoginFailure(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailure(key) {
  loginAttempts.delete(key);
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : req.query.token;

  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare('SELECT id, username, name, role, is_active, token_version FROM users WHERE id = ?')
      .get(payload.userId);

    if (!user) {
      return res.status(401).json({ error: '账号不存在，请重新登录' });
    }
    if (!user.is_active) {
      return res.status(403).json({ error: '该账号已被禁用，请联系管理员' });
    }
    if ((payload.tv ?? 0) !== (user.token_version ?? 0)) {
      return res.status(401).json({ error: '登录密码已变更，请重新登录' });
    }

    req.user = {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      is_active: user.is_active,
    };
    next();
  } catch {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

export function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: '无权限执行此操作' });
    }
    next();
  };
}

export function isRootAdmin(user) {
  const rootUser = (process.env.INIT_ADMIN_USER || 'admin').toLowerCase();
  return !!user && user.role === 'admin' && String(user.username || '').toLowerCase() === rootUser;
}

export function requireRootAdmin(req, res, next) {
  if (!isRootAdmin(req.user)) {
    return res.status(403).json({ error: '仅系统默认管理员可操作数据备份' });
  }
  next();
}
