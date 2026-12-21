import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { db, UPLOAD_DIR, withTransaction, nowLocalString } from '../db.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';

const router = express.Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.jpg';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('仅支持上传图片文件'));
    }
  },
});

router.post('/upload', requireAuth, requireRoles('admin', 'operator'), (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || '图片上传失败' });
    }
    if (!req.file) {
      return res.status(400).json({ error: '请选择图片文件' });
    }
    res.json({ url: `/uploads/${req.file.filename}` });
  });
});

router.get('/', requireAuth, (req, res) => {
  const { q = '', lowStock = '', archived = '0' } = req.query;

  const conditions = [];
  const params = [];

  if (archived === '1') {
    conditions.push('i.is_archived = 1');
  } else if (archived === 'all') {
    // no filter
  } else {
    conditions.push('i.is_archived = 0');
  }

  if (String(q).trim()) {
    conditions.push('(i.name LIKE ? OR i.spec LIKE ?)');
    const like = `%${String(q).trim()}%`;
    params.push(like, like);
  }

  if (lowStock === '1') {
    conditions.push('i.stock < i.min_stock');
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  // Low stock items are prioritized at the top
  const items = db
    .prepare(
      `SELECT i.*
       FROM items i
       ${whereClause}
       ORDER BY (CASE WHEN i.stock < i.min_stock THEN 0 ELSE 1 END) ASC, i.updated_at DESC, i.id DESC`
    )
    .all(...params);

  const summary = db
    .prepare(
      `SELECT
         COUNT(*) AS total_items,
         COALESCE(SUM(stock), 0) AS total_stock,
         COALESCE(SUM(CASE WHEN stock < min_stock THEN 1 ELSE 0 END), 0) AS low_stock_count
       FROM items
       WHERE is_archived = 0`
    )
    .get();

  res.json({ items, summary });
});

router.post('/', requireAuth, requireRoles('admin', 'operator'), (req, res) => {
  const { name, spec = '', image_url = '', stock = 0, min_stock = 5 } = req.body || {};
  const cleanName = String(name || '').trim();
  if (!cleanName) return res.status(400).json({ error: '货品名称不能为空' });

  const cleanSpec = String(spec || '').trim();
  const dup = db
    .prepare('SELECT id, is_archived FROM items WHERE name = ? AND spec = ? LIMIT 1')
    .get(cleanName, cleanSpec);
  if (dup) {
    const label = cleanSpec ? `「${cleanName}（${cleanSpec}）」` : `「${cleanName}」`;
    return res.status(409).json({
      error: dup.is_archived
        ? `货品${label}已存在于停用列表中，可直接恢复启用`
        : `货品${label}已存在，请勿重复创建`,
    });
  }

  const initStock = Math.max(0, Math.floor(Number(stock) || 0));
  const minThreshold = Math.max(0, Math.floor(Number(min_stock) || 0));

  const created = withTransaction(() => {
    const now = nowLocalString();
    const info = db
      .prepare(
        `INSERT INTO items (name, category_id, spec, image_url, unit, stock, min_stock, is_archived, created_at, updated_at)
         VALUES (?, NULL, ?, ?, '件', ?, ?, 0, ?, ?)`
      )
      .run(cleanName, cleanSpec, String(image_url || '').trim(), initStock, minThreshold, now, now);

    const itemId = Number(info.lastInsertRowid);

    if (initStock > 0) {
      db.prepare(
        `INSERT INTO stock_logs (batch_no, item_id, user_id, action_type, reason, delta, before_stock, after_stock, note, created_at)
         VALUES (?, ?, ?, 'in', '期初建档', ?, 0, ?, '新增货品期初库存', ?)`
      ).run(`INIT-${Date.now()}`, itemId, req.user.id, initStock, initStock, now);
    }

    return db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
  });

  res.status(201).json({ item: created });
});

router.put('/:id', requireAuth, requireRoles('admin', 'operator'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '货品不存在' });

  const { name, spec, image_url, min_stock } = req.body || {};
  const nextName = name !== undefined ? String(name).trim() : existing.name;
  if (!nextName) return res.status(400).json({ error: '货品名称不能为空' });

  const nextSpec = spec !== undefined ? String(spec).trim() : existing.spec;
  const dup = db
    .prepare('SELECT id, is_archived FROM items WHERE name = ? AND spec = ? AND id != ? LIMIT 1')
    .get(nextName, nextSpec, id);
  if (dup) {
    const label = nextSpec ? `「${nextName}（${nextSpec}）」` : `「${nextName}」`;
    return res.status(409).json({
      error: dup.is_archived
        ? `停用列表中已存在货品${label}`
        : `已存在相同名称和规格的货品${label}`,
    });
  }

  const nextImg = image_url !== undefined ? String(image_url).trim() : existing.image_url;
  const nextMin = min_stock !== undefined ? Math.max(0, Math.floor(Number(min_stock) || 0)) : existing.min_stock;

  db.prepare(
    `UPDATE items SET name = ?, spec = ?, image_url = ?, min_stock = ?, updated_at = ? WHERE id = ?`
  ).run(nextName, nextSpec, nextImg, nextMin, nowLocalString(), id);

  const updated = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  res.json({ item: updated });
});

// Archive or restore item (Admin & Operator; never physically delete)
router.patch('/:id/archive', requireAuth, requireRoles('admin', 'operator'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '货品不存在' });

  const isArchived = req.body?.is_archived ? 1 : 0;
  db.prepare('UPDATE items SET is_archived = ?, updated_at = ? WHERE id = ?').run(isArchived, nowLocalString(), id);

  res.json({ message: isArchived ? '货品已归档' : '货品已恢复启用', is_archived: isArchived });
});

// Permanently delete a disabled item along with all its stock logs (Admin only)
router.delete('/:id', requireAuth, requireRoles('admin'), (req, res) => {
  const id = Number(req.params.id);

  try {
    const { deletedImage, deletedLogs } = withTransaction(() => {
      const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
      if (!existing) {
        const e = new Error('货品不存在');
        e.status = 404;
        throw e;
      }
      if (!existing.is_archived) {
        const e = new Error('请先停用该货品，再执行彻底删除');
        e.status = 400;
        throw e;
      }

      // Break self-referencing foreign keys (reverted_log_id) before deleting logs
      db.prepare('UPDATE stock_logs SET reverted_log_id = NULL WHERE item_id = ?').run(id);
      const logResult = db.prepare('DELETE FROM stock_logs WHERE item_id = ?').run(id);
      db.prepare('DELETE FROM items WHERE id = ?').run(id);

      return {
        deletedImage: existing.image_url || '',
        deletedLogs: Number(logResult.changes || 0),
      };
    });

    if (deletedImage && deletedImage.startsWith('/uploads/')) {
      const refs = db.prepare('SELECT COUNT(*) AS count FROM items WHERE image_url = ?').get(deletedImage).count;
      if (refs === 0) {
        const filePath = path.join(UPLOAD_DIR, path.basename(deletedImage));
        fs.unlink(filePath, () => {});
      }
    }

    res.json({ message: '货品及其历史记录已彻底删除', deletedLogs });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message || '删除失败' });
  }
});

export default router;
