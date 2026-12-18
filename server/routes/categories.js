import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const includeInactive = req.query.includeInactive === '1';
  const sql = includeInactive
    ? `SELECT c.*, (SELECT COUNT(*) FROM items i WHERE i.category_id = c.id AND i.is_archived = 0) AS item_count
       FROM categories c ORDER BY c.sort_order ASC, c.id ASC`
    : `SELECT c.*, (SELECT COUNT(*) FROM items i WHERE i.category_id = c.id AND i.is_archived = 0) AS item_count
       FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order ASC, c.id ASC`;
  const categories = db.prepare(sql).all();
  res.json({ categories });
});

router.post('/', requireAuth, requireRoles('admin'), (req, res) => {
  const { name, sort_order = 0 } = req.body || {};
  const cleanName = String(name || '').trim();
  if (!cleanName) return res.status(400).json({ error: '分类名称不能为空' });

  const exists = db.prepare('SELECT id FROM categories WHERE name = ?').get(cleanName);
  if (exists) return res.status(409).json({ error: '分类名称已存在' });

  const info = db
    .prepare('INSERT INTO categories (name, sort_order, is_active) VALUES (?, ?, 1)')
    .run(cleanName, Number(sort_order) || 0);
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ category });
});

router.put('/:id', requireAuth, requireRoles('admin'), (req, res) => {
  const id = Number(req.params.id);
  const current = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!current) return res.status(404).json({ error: '分类不存在' });

  const { name, sort_order, is_active } = req.body || {};
  const nextName = name !== undefined ? String(name).trim() : current.name;
  const nextSort = sort_order !== undefined ? Number(sort_order) || 0 : current.sort_order;
  const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : current.is_active;

  if (!nextName) return res.status(400).json({ error: '分类名称不能为空' });

  const dup = db.prepare('SELECT id FROM categories WHERE name = ? AND id != ?').get(nextName, id);
  if (dup) return res.status(409).json({ error: '分类名称已存在' });

  db.prepare('UPDATE categories SET name = ?, sort_order = ?, is_active = ? WHERE id = ?').run(
    nextName,
    nextSort,
    nextActive,
    id
  );
  const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  res.json({ category: updated });
});

export default router;
