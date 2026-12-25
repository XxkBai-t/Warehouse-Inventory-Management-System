import express from 'express';
import { db, withTransaction, nowLocalString } from '../db.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';

const router = express.Router();

const IN_REASONS = ['采购入库', '退货入库', '其他入库'];
const OUT_REASONS = ['销售出库', '内部领用', '报损出库', '其他出库'];

function formatItemLabel(item) {
  return item.spec ? `${item.name}（${item.spec}）` : item.name;
}

function makeBatchNo(prefix) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const rand = Math.floor(100 + Math.random() * 900);
  return `${prefix}-${stamp}-${rand}`;
}

// Batch or single In / Out
router.post('/operate', requireAuth, requireRoles('admin', 'operator'), (req, res) => {
  const { action_type, reason, note = '', entries = [] } = req.body || {};

  if (!['in', 'out'].includes(action_type)) {
    return res.status(400).json({ error: '操作类型必须是入库或出库' });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: '请至少选择一个货品并填写数量' });
  }

  const validReasons = action_type === 'in' ? IN_REASONS : OUT_REASONS;
  const finalReason = validReasons.includes(reason) ? reason : validReasons[0];
  const cleanNote = String(note || '').trim();
  const batchNo = makeBatchNo(action_type === 'in' ? 'IN' : 'OUT');

  try {
    const logs = withTransaction(() => {
      const now = nowLocalString();
      const createdLogs = [];

      for (const entry of entries) {
        const itemId = Number(entry.item_id);
        const qty = Math.floor(Number(entry.quantity));

        if (!itemId || !Number.isFinite(qty) || qty <= 0) {
          throw new Error('所有选中货品的数量必须是大于 0 的整数');
        }

        const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
        if (!item) throw new Error(`货品不存在 (ID: ${itemId})`);
        if (item.is_archived) throw new Error(`货品「${formatItemLabel(item)}」已归档，无法出入库`);

        const delta = action_type === 'in' ? qty : -qty;
        const afterStock = item.stock + delta;

        if (afterStock < 0) {
          throw new Error(`货品「${formatItemLabel(item)}」库存不足：当前仅剩 ${item.stock} 件，无法出库 ${qty} 件`);
        }

        db.prepare('UPDATE items SET stock = ?, updated_at = ? WHERE id = ?').run(afterStock, now, itemId);

        const info = db
          .prepare(
            `INSERT INTO stock_logs (batch_no, item_id, user_id, action_type, reason, delta, before_stock, after_stock, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(batchNo, itemId, req.user.id, action_type, finalReason, delta, item.stock, afterStock, cleanNote, now);

        createdLogs.push({
          id: Number(info.lastInsertRowid),
          item_id: itemId,
          item_name: item.name,
          delta,
          before_stock: item.stock,
          after_stock: afterStock,
        });
      }

      return createdLogs;
    });

    res.status(201).json({ batch_no: batchNo, logs });
  } catch (err) {
    res.status(400).json({ error: err.message || '出入库操作失败' });
  }
});

// Stocktake / Inventory adjustment (Admin only)
router.post('/adjust', requireAuth, requireRoles('admin'), (req, res) => {
  const { note = '', entries = [] } = req.body || {};

  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: '请至少选择一个货品进行盘点' });
  }

  const cleanNote = String(note || '').trim();
  const batchNo = makeBatchNo('ADJ');

  try {
    const logs = withTransaction(() => {
      const now = nowLocalString();
      const createdLogs = [];

      for (const entry of entries) {
        const itemId = Number(entry.item_id);
        const actualStock = Math.floor(Number(entry.actual_stock));

        if (!itemId || !Number.isFinite(actualStock) || actualStock < 0) {
          throw new Error('实盘数量必须是不小于 0 的整数');
        }

        const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
        if (!item) throw new Error(`货品不存在 (ID: ${itemId})`);
        if (item.is_archived) throw new Error(`货品「${formatItemLabel(item)}」已归档，无法盘点`);

        const delta = actualStock - item.stock;
        if (delta === 0) continue;

        const reason = delta > 0 ? '盘盈校准' : '盘亏校准';

        db.prepare('UPDATE items SET stock = ?, updated_at = ? WHERE id = ?').run(actualStock, now, itemId);

        const info = db
          .prepare(
            `INSERT INTO stock_logs (batch_no, item_id, user_id, action_type, reason, delta, before_stock, after_stock, note, created_at)
             VALUES (?, ?, ?, 'adjust', ?, ?, ?, ?, ?, ?)`
          )
          .run(batchNo, itemId, req.user.id, reason, delta, item.stock, actualStock, cleanNote, now);

        createdLogs.push({
          id: Number(info.lastInsertRowid),
          item_id: itemId,
          item_name: item.name,
          reason,
          delta,
          before_stock: item.stock,
          after_stock: actualStock,
        });
      }

      if (createdLogs.length === 0) {
        throw new Error('所有货品实盘数量与当前库存一致，无需调整');
      }

      return createdLogs;
    });

    res.status(201).json({ batch_no: batchNo, logs });
  } catch (err) {
    res.status(400).json({ error: err.message || '盘点操作失败' });
  }
});

// Revert / Void a previous log (Admin only)
router.post('/revert/:logId', requireAuth, requireRoles('admin'), (req, res) => {
  const logId = Number(req.params.logId);
  const note = String(req.body?.note || '').trim();

  try {
    const result = withTransaction(() => {
      const orig = db.prepare('SELECT * FROM stock_logs WHERE id = ?').get(logId);
      if (!orig) throw new Error('原操作日志不存在');
      if (orig.action_type === 'revert') throw new Error('冲销流水不能再次被冲销');

      const alreadyReverted = db
        .prepare('SELECT id FROM stock_logs WHERE reverted_log_id = ?')
        .get(logId);
      if (alreadyReverted) throw new Error('该条记录已被撤销冲销，请勿重复操作');

      const item = db.prepare('SELECT * FROM items WHERE id = ?').get(orig.item_id);
      if (!item) throw new Error('关联货品不存在');

      const reverseDelta = -orig.delta;
      const afterStock = item.stock + reverseDelta;
      if (afterStock < 0) {
        throw new Error(`无法冲销：冲销后「${formatItemLabel(item)}」库存将为 ${afterStock} 件（禁止负库存）`);
      }

      const now = nowLocalString();
      const batchNo = makeBatchNo('REV');

      db.prepare('UPDATE items SET stock = ?, updated_at = ? WHERE id = ?').run(afterStock, now, item.id);

      const finalNote = note ? `冲销 #${orig.id}：${note}` : `冲销 #${orig.id}（原操作：${orig.reason}）`;
      const info = db
        .prepare(
          `INSERT INTO stock_logs (batch_no, item_id, user_id, action_type, reason, delta, before_stock, after_stock, note, reverted_log_id, created_at)
           VALUES (?, ?, ?, 'revert', '单据冲销', ?, ?, ?, ?, ?, ?)`
        )
        .run(batchNo, item.id, req.user.id, reverseDelta, item.stock, afterStock, finalNote, orig.id, now);

      return {
        id: Number(info.lastInsertRowid),
        batch_no: batchNo,
        item_name: item.name,
        delta: reverseDelta,
        before_stock: item.stock,
        after_stock: afterStock,
      };
    });

    res.status(201).json({ revert: result });
  } catch (err) {
    res.status(400).json({ error: err.message || '冲销失败' });
  }
});

// Query operation logs
router.get('/logs', requireAuth, (req, res) => {
  const {
    startDate = '',
    endDate = '',
    userId = '',
    itemId = '',
    actionType = '',
    q = '',
    itemQ = '',
    excludeReverted = '',
    limit = '100',
    offset = '0',
  } = req.query;

  const conditions = [];
  const params = [];

  if (startDate) {
    conditions.push('l.created_at >= ?');
    params.push(`${startDate} 00:00:00`);
  }
  if (endDate) {
    conditions.push('l.created_at <= ?');
    params.push(`${endDate} 23:59:59`);
  }
  if (userId && Number(userId) > 0) {
    conditions.push('l.user_id = ?');
    params.push(Number(userId));
  }
  if (itemId && Number(itemId) > 0) {
    conditions.push('l.item_id = ?');
    params.push(Number(itemId));
  }
  if (actionType && ['in', 'out', 'adjust', 'revert'].includes(actionType)) {
    conditions.push('l.action_type = ?');
    params.push(actionType);
  }
  if (excludeReverted === '1') {
    conditions.push(
      "l.action_type != 'revert' AND NOT EXISTS (SELECT 1 FROM stock_logs r WHERE r.reverted_log_id = l.id)"
    );
  }
  if (String(q).trim()) {
    conditions.push('(i.name LIKE ? OR i.spec LIKE ? OR l.note LIKE ? OR l.reason LIKE ? OR l.batch_no LIKE ?)');
    const like = `%${String(q).trim()}%`;
    params.push(like, like, like, like, like);
  }
  if (String(itemQ).trim()) {
    conditions.push('(i.name LIKE ? OR i.spec LIKE ?)');
    const like = `%${String(itemQ).trim()}%`;
    params.push(like, like);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 100));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const logs = db
    .prepare(
      `SELECT
         l.*,
         i.name AS item_name,
         i.spec AS item_spec,
         i.unit AS item_unit,
         u.name AS operator_name,
         u.username AS operator_username,
         (SELECT r.id FROM stock_logs r WHERE r.reverted_log_id = l.id LIMIT 1) AS reverted_by_id
       FROM stock_logs l
       JOIN items i ON l.item_id = i.id
       JOIN users u ON l.user_id = u.id
       ${whereClause}
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, safeLimit, safeOffset);

  const total = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM stock_logs l
       JOIN items i ON l.item_id = i.id
       ${whereClause}`
    )
    .get(...params).count;

  res.json({ logs, total });
});

export default router;
