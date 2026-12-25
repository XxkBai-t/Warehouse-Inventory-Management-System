import express from 'express';
import ExcelJS from 'exceljs';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Exclude revert logs and original logs that have been reverted from statistical calculations
const EFFECTIVE_LOG_COND =
  "l.action_type != 'revert' AND NOT EXISTS (SELECT 1 FROM stock_logs r WHERE r.reverted_log_id = l.id)";

function getDateRange(period) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const end = fmtDate(now);
  const startObj = new Date(now);
  if (period === 'day') {
    // today
  } else if (period === 'month') {
    startObj.setDate(startObj.getDate() - 29);
  } else {
    // default week (last 7 days)
    startObj.setDate(startObj.getDate() - 6);
  }
  return { startDate: fmtDate(startObj), endDate: end };
}

function safeFilenameTag(str) {
  return String(str || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .slice(0, 24);
}

function buildGroupedRanking(rankingRows, cleanQ = '') {
  const activeSummaryRows = cleanQ
    ? db
        .prepare(
          `SELECT
             name,
             COUNT(*) AS active_spec_count,
             COALESCE(SUM(stock), 0) AS total_stock,
             MAX(unit) AS unit
           FROM items
           WHERE is_archived = 0 AND (name LIKE ? OR spec LIKE ?)
           GROUP BY name`
        )
        .all(`%${cleanQ}%`, `%${cleanQ}%`)
    : db
        .prepare(
          `SELECT
             name,
             COUNT(*) AS active_spec_count,
             COALESCE(SUM(stock), 0) AS total_stock,
             MAX(unit) AS unit
           FROM items
           WHERE is_archived = 0
           GROUP BY name`
        )
        .all();

  const activeByName = new Map();
  for (const r of activeSummaryRows) {
    activeByName.set(r.name, r);
  }

  const map = new Map();
  for (const r of rankingRows) {
    let g = map.get(r.item_name);
    if (!g) {
      const activeInfo = activeByName.get(r.item_name);
      g = {
        item_name: r.item_name,
        unit: r.unit || activeInfo?.unit || '件',
        spec_count: activeInfo ? activeInfo.active_spec_count : 0,
        moved_spec_count: 0,
        in_qty: 0,
        out_qty: 0,
        net_qty: 0,
        total_moved: 0,
        current_stock: activeInfo ? activeInfo.total_stock : 0,
        _fallback_stock: 0,
        _has_active: Boolean(activeInfo),
        specs: [],
      };
      map.set(r.item_name, g);
    }

    const net = r.net_qty !== undefined ? r.net_qty : r.in_qty - r.out_qty;
    g.in_qty += r.in_qty;
    g.out_qty += r.out_qty;
    g.net_qty += net;
    g.total_moved += r.total_moved;
    g.moved_spec_count += 1;
    g._fallback_stock += r.current_stock;
    g.specs.push({
      item_id: r.item_id,
      item_spec: r.item_spec || '',
      in_qty: r.in_qty,
      out_qty: r.out_qty,
      net_qty: net,
      total_moved: r.total_moved,
      current_stock: r.current_stock,
    });
  }

  return Array.from(map.values())
    .map((g) => ({
      item_name: g.item_name,
      unit: g.unit,
      spec_count: Math.max(g.spec_count, g.moved_spec_count),
      moved_spec_count: g.moved_spec_count,
      in_qty: g.in_qty,
      out_qty: g.out_qty,
      net_qty: g.net_qty,
      total_moved: g.total_moved,
      current_stock: g._has_active ? g.current_stock : g._fallback_stock,
      specs: [...g.specs].sort(
        (a, b) =>
          (a.item_spec || '').localeCompare(b.item_spec || '', 'zh-CN', { numeric: true }) ||
          a.item_id - b.item_id
      ),
    }))
    .sort((a, b) => b.total_moved - a.total_moved || a.item_name.localeCompare(b.item_name, 'zh-CN'));
}

router.get('/summary', requireAuth, (req, res) => {
  const period = ['day', 'week', 'month'].includes(req.query.period) ? req.query.period : 'week';
  const fallback = getDateRange(period);
  const startDate = req.query.startDate || fallback.startDate;
  const endDate = req.query.endDate || fallback.endDate;
  const cleanQ = String(req.query.q || '').trim();

  const startStr = `${startDate} 00:00:00`;
  const endStr = `${endDate} 23:59:59`;
  const itemFilterSql = cleanQ ? ' AND (i.name LIKE ? OR i.spec LIKE ?)' : '';
  const queryParams = cleanQ ? [startStr, endStr, `%${cleanQ}%`, `%${cleanQ}%`] : [startStr, endStr];

  const totals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN l.delta > 0 THEN l.delta ELSE 0 END), 0) AS total_in,
         COALESCE(SUM(CASE WHEN l.delta < 0 THEN -l.delta ELSE 0 END), 0) AS total_out,
         COALESCE(SUM(l.delta), 0) AS net_change,
         COUNT(*) AS operation_count
       FROM stock_logs l
       JOIN items i ON l.item_id = i.id
       WHERE l.created_at BETWEEN ? AND ?
         AND ${EFFECTIVE_LOG_COND}${itemFilterSql}`
    )
    .get(...queryParams);

  const daily = db
    .prepare(
      `SELECT
         substr(l.created_at, 1, 10) AS day,
         COALESCE(SUM(CASE WHEN l.delta > 0 THEN l.delta ELSE 0 END), 0) AS in_qty,
         COALESCE(SUM(CASE WHEN l.delta < 0 THEN -l.delta ELSE 0 END), 0) AS out_qty,
         COALESCE(SUM(l.delta), 0) AS net_qty
       FROM stock_logs l
       JOIN items i ON l.item_id = i.id
       WHERE l.created_at BETWEEN ? AND ?
         AND ${EFFECTIVE_LOG_COND}${itemFilterSql}
       GROUP BY substr(l.created_at, 1, 10)
       ORDER BY day ASC`
    )
    .all(...queryParams);

  const ranking = db
    .prepare(
      `SELECT
         i.id AS item_id,
         i.name AS item_name,
         i.spec AS item_spec,
         i.unit AS unit,
         i.stock AS current_stock,
         COALESCE(SUM(CASE WHEN l.delta > 0 THEN l.delta ELSE 0 END), 0) AS in_qty,
         COALESCE(SUM(CASE WHEN l.delta < 0 THEN -l.delta ELSE 0 END), 0) AS out_qty,
         COALESCE(SUM(l.delta), 0) AS net_qty,
         COALESCE(SUM(ABS(l.delta)), 0) AS total_moved
       FROM stock_logs l
       JOIN items i ON l.item_id = i.id
       WHERE l.created_at BETWEEN ? AND ?
         AND ${EFFECTIVE_LOG_COND}${itemFilterSql}
       GROUP BY i.id
       ORDER BY total_moved DESC, i.id ASC`
    )
    .all(...queryParams);

  const groupedRanking = buildGroupedRanking(ranking, cleanQ);

  // Order per-spec ranking so same-item specs stay adjacent and sorted naturally ascending,
  // while item groups remain ordered by total movement descending
  const orderedRanking = groupedRanking.flatMap((g) =>
    g.specs.map((sp) => ({
      item_id: sp.item_id,
      item_name: g.item_name,
      item_spec: sp.item_spec,
      unit: g.unit,
      current_stock: sp.current_stock,
      in_qty: sp.in_qty,
      out_qty: sp.out_qty,
      net_qty: sp.net_qty,
      total_moved: sp.total_moved,
    }))
  );

  const inventoryOverview = cleanQ
    ? db
        .prepare(
          `SELECT
             COUNT(*) AS active_items,
             COALESCE(SUM(stock), 0) AS total_stock,
             COALESCE(SUM(CASE WHEN stock < min_stock THEN 1 ELSE 0 END), 0) AS low_stock_count
           FROM items
           WHERE is_archived = 0 AND (name LIKE ? OR spec LIKE ?)`
        )
        .get(`%${cleanQ}%`, `%${cleanQ}%`)
    : db
        .prepare(
          `SELECT
             COUNT(*) AS active_items,
             COALESCE(SUM(stock), 0) AS total_stock,
             COALESCE(SUM(CASE WHEN stock < min_stock THEN 1 ELSE 0 END), 0) AS low_stock_count
           FROM items
           WHERE is_archived = 0`
        )
        .get();

  res.json({
    period,
    startDate,
    endDate,
    q: cleanQ,
    totals,
    daily,
    ranking: orderedRanking,
    groupedRanking,
    inventoryOverview,
  });
});

// Export current inventory to Excel
router.get('/export/inventory', requireAuth, async (req, res) => {
  const cleanQ = String(req.query.q || '').trim();
  const items = cleanQ
    ? db
        .prepare(
          `SELECT
             i.id, i.name, i.spec, i.unit, i.stock, i.min_stock, i.is_archived, i.updated_at
           FROM items i
           WHERE i.is_archived = 0 AND (i.name LIKE ? OR i.spec LIKE ?)`
        )
        .all(`%${cleanQ}%`, `%${cleanQ}%`)
    : db
        .prepare(
          `SELECT
             i.id, i.name, i.spec, i.unit, i.stock, i.min_stock, i.is_archived, i.updated_at
           FROM items i
           WHERE i.is_archived = 0`
        )
        .all();

  // Keep items with the same name adjacent (low-stock groups first) and sort specs naturally ascending
  const invGroups = new Map();
  for (const item of items) {
    let g = invGroups.get(item.name);
    if (!g) {
      g = { name: item.name, hasLow: false, items: [] };
      invGroups.set(item.name, g);
    }
    if (item.stock < item.min_stock) g.hasLow = true;
    g.items.push(item);
  }
  const orderedItems = Array.from(invGroups.values())
    .sort((a, b) => (b.hasLow ? 1 : 0) - (a.hasLow ? 1 : 0) || a.name.localeCompare(b.name, 'zh-CN'))
    .flatMap((g) =>
      g.items.sort(
        (a, b) => (a.spec || '').localeCompare(b.spec || '', 'zh-CN', { numeric: true }) || a.id - b.id
      )
    );

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('当前库存明细');

  sheet.columns = [
    { header: '货品编号', key: 'id', width: 10 },
    { header: '货品名称', key: 'name', width: 24 },
    { header: '规格/型号', key: 'spec', width: 20 },
    { header: '当前库存', key: 'stock', width: 12 },
    { header: '单位', key: 'unit', width: 8 },
    { header: '预警阈值', key: 'min_stock', width: 12 },
    { header: '库存状态', key: 'status', width: 12 },
    { header: '最近更新时间', key: 'updated_at', width: 20 },
  ];

  sheet.getRow(1).font = { bold: true };
  const byName = new Map();
  for (const item of orderedItems) {
    const isLow = item.stock < item.min_stock;
    const row = sheet.addRow({
      ...item,
      status: isLow ? '低库存预警' : '正常',
    });
    if (isLow) {
      row.getCell('status').font = { color: { argb: 'FFDC2626' }, bold: true };
      row.getCell('stock').font = { color: { argb: 'FFDC2626' }, bold: true };
    }

    let g = byName.get(item.name);
    if (!g) {
      g = {
        name: item.name,
        unit: item.unit || '件',
        spec_count: 0,
        total_stock: 0,
        low_count: 0,
        details: [],
      };
      byName.set(item.name, g);
    }
    g.spec_count += 1;
    g.total_stock += item.stock;
    if (isLow) g.low_count += 1;
    g.details.push(`${item.spec || '默认'}(${item.stock})`);
  }

  // Sheet 2: Grouped summary by item name
  const summarySheet = workbook.addWorksheet('按货品汇总');
  summarySheet.columns = [
    { header: '序号', key: 'idx', width: 8 },
    { header: '货品名称', key: 'name', width: 24 },
    { header: '规格数', key: 'spec_count', width: 10 },
    { header: '当前总库存', key: 'total_stock', width: 14 },
    { header: '单位', key: 'unit', width: 8 },
    { header: '低库存规格数', key: 'low_count', width: 14 },
    { header: '各规格库存分布', key: 'detail_text', width: 48 },
  ];
  summarySheet.getRow(1).font = { bold: true };

  const groupedList = Array.from(byName.values()).sort(
    (a, b) => (b.low_count > 0 ? 1 : 0) - (a.low_count > 0 ? 1 : 0) || a.name.localeCompare(b.name, 'zh-CN')
  );
  groupedList.forEach((g, idx) => {
    const row = summarySheet.addRow({
      idx: idx + 1,
      name: g.name,
      spec_count: g.spec_count,
      total_stock: g.total_stock,
      unit: g.unit,
      low_count: g.low_count,
      detail_text: g.details.join('、'),
    });
    if (g.low_count > 0) {
      row.getCell('low_count').font = { color: { argb: 'FFDC2626' }, bold: true };
    }
  });

  const today = new Date().toISOString().slice(0, 10);
  const qTag = cleanQ ? `_${safeFilenameTag(cleanQ)}` : '';
  const filename = encodeURIComponent(`库存汇总${qTag}_${today}.xlsx`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
  await workbook.xlsx.write(res);
  res.end();
});

// Export stock logs to Excel (supports full log filters & optional per-item summary sheet for customer reconciliation)
router.get('/export/logs', requireAuth, async (req, res) => {
  const {
    startDate = '',
    endDate = '',
    userId = '',
    actionType = '',
    excludeReverted = '',
    withSummary = '',
    q = '',
    itemQ = '',
  } = req.query;
  const cleanQ = String(q || '').trim();
  const cleanItemQ = String(itemQ || '').trim();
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
  if (actionType && ['in', 'out', 'adjust', 'revert'].includes(actionType)) {
    conditions.push('l.action_type = ?');
    params.push(actionType);
  }
  if (excludeReverted === '1') {
    conditions.push(EFFECTIVE_LOG_COND);
  }
  if (cleanQ) {
    conditions.push('(i.name LIKE ? OR i.spec LIKE ? OR l.note LIKE ? OR l.reason LIKE ? OR l.batch_no LIKE ?)');
    const like = `%${cleanQ}%`;
    params.push(like, like, like, like, like);
  }
  if (cleanItemQ) {
    conditions.push('(i.name LIKE ? OR i.spec LIKE ?)');
    const like = `%${cleanItemQ}%`;
    params.push(like, like);
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const logs = db
    .prepare(
      `SELECT
         l.id, l.created_at, l.batch_no, u.name AS operator_name,
         l.action_type, l.reason, i.name AS item_name, i.spec AS item_spec,
         l.delta, l.before_stock, l.after_stock, i.unit, l.note
       FROM stock_logs l
       JOIN items i ON l.item_id = i.id
       JOIN users u ON l.user_id = u.id
       ${whereClause}
       ORDER BY l.created_at DESC, l.id DESC`
    )
    .all(...params);

  const typeMap = { in: '入库', out: '出库', adjust: '盘点', revert: '冲销' };

  const workbook = new ExcelJS.Workbook();

  // Optional Sheet 1: Per-item & spec reconciliation summary (effective non-reverted records)
  if (withSummary === '1') {
    const effConds = excludeReverted === '1' ? conditions : [...conditions, EFFECTIVE_LOG_COND];
    const effWhere = effConds.length ? `WHERE ${effConds.join(' AND ')}` : '';
    const breakdownRows = db
      .prepare(
        `SELECT
           i.id AS item_id,
           i.name AS item_name,
           i.spec AS item_spec,
           i.unit AS unit,
           COALESCE(SUM(CASE WHEN l.delta > 0 THEN l.delta ELSE 0 END), 0) AS in_qty,
           COALESCE(SUM(CASE WHEN l.delta < 0 THEN -l.delta ELSE 0 END), 0) AS out_qty,
           COALESCE(SUM(l.delta), 0) AS net_qty,
           COALESCE(SUM(ABS(l.delta)), 0) AS total_moved,
           COUNT(*) AS op_count
         FROM stock_logs l
         JOIN items i ON l.item_id = i.id
         ${effWhere}
         GROUP BY i.id`
      )
      .all(...params);

    const byName = new Map();
    for (const r of breakdownRows) {
      let g = byName.get(r.item_name);
      if (!g) {
        g = { name: r.item_name, totalMoved: 0, rows: [] };
        byName.set(r.item_name, g);
      }
      g.totalMoved += r.total_moved;
      g.rows.push(r);
    }
    const orderedBreakdown = Array.from(byName.values())
      .sort((a, b) => b.totalMoved - a.totalMoved || a.name.localeCompare(b.name, 'zh-CN'))
      .flatMap((g) =>
        g.rows.sort(
          (a, b) =>
            (a.item_spec || '').localeCompare(b.item_spec || '', 'zh-CN', { numeric: true }) ||
            a.item_id - b.item_id
        )
      );

    const sumSheet = workbook.addWorksheet('货品分类汇总');
    sumSheet.columns = [
      { header: '序号', key: 'idx', width: 8 },
      { header: '货品名称', key: 'item_name', width: 24 },
      { header: '规格/型号', key: 'item_spec', width: 20 },
      { header: '期间入库', key: 'in_qty', width: 12 },
      { header: '期间出库', key: 'out_qty', width: 12 },
      { header: '净变动', key: 'net_qty', width: 12 },
      { header: '有效笔数', key: 'op_count', width: 10 },
      { header: '单位', key: 'unit', width: 8 },
    ];
    sumSheet.getRow(1).font = { bold: true };
    orderedBreakdown.forEach((r, idx) => {
      sumSheet.addRow({ idx: idx + 1, ...r });
    });
  }

  const sheet = workbook.addWorksheet('出入库流水明细');

  sheet.columns = [
    { header: '流水号', key: 'id', width: 10 },
    { header: '操作时间', key: 'created_at', width: 20 },
    { header: '批次号', key: 'batch_no', width: 22 },
    { header: '操作人', key: 'operator_name', width: 12 },
    { header: '操作类型', key: 'type_label', width: 10 },
    { header: '原因标签', key: 'reason', width: 14 },
    { header: '货品名称', key: 'item_name', width: 24 },
    { header: '规格/型号', key: 'item_spec', width: 20 },
    { header: '变动数量', key: 'delta', width: 12 },
    { header: '变动前库存', key: 'before_stock', width: 12 },
    { header: '变动后库存', key: 'after_stock', width: 12 },
    { header: '单位', key: 'unit', width: 8 },
    { header: '备注', key: 'note', width: 28 },
  ];

  sheet.getRow(1).font = { bold: true };
  for (const log of logs) {
    sheet.addRow({
      ...log,
      type_label: typeMap[log.action_type] || log.action_type,
    });
  }

  const tag = startDate && endDate ? `${startDate}_${endDate}` : new Date().toISOString().slice(0, 10);
  const labelWord = cleanQ || cleanItemQ;
  const qTag = labelWord ? `_${safeFilenameTag(labelWord)}` : '';
  const prefix = withSummary === '1' ? '往来流水对账' : '出入库流水';
  const filename = encodeURIComponent(`${prefix}${qTag}_${tag}.xlsx`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
  await workbook.xlsx.write(res);
  res.end();
});

// Export item movement ranking to Excel
router.get('/export/ranking', requireAuth, async (req, res) => {
  const { startDate = '', endDate = '', q = '' } = req.query;
  const cleanQ = String(q || '').trim();
  const conditions = [EFFECTIVE_LOG_COND];
  const params = [];

  if (startDate) {
    conditions.push('l.created_at >= ?');
    params.push(`${startDate} 00:00:00`);
  }
  if (endDate) {
    conditions.push('l.created_at <= ?');
    params.push(`${endDate} 23:59:59`);
  }
  if (cleanQ) {
    conditions.push('(i.name LIKE ? OR i.spec LIKE ?)');
    params.push(`%${cleanQ}%`, `%${cleanQ}%`);
  }
  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const rows = db
    .prepare(
      `SELECT
         i.id AS item_id,
         i.name AS item_name,
         i.spec AS item_spec,
         i.unit AS unit,
         i.stock AS current_stock,
         COALESCE(SUM(CASE WHEN l.delta > 0 THEN l.delta ELSE 0 END), 0) AS in_qty,
         COALESCE(SUM(CASE WHEN l.delta < 0 THEN -l.delta ELSE 0 END), 0) AS out_qty,
         COALESCE(SUM(l.delta), 0) AS net_qty,
         COALESCE(SUM(ABS(l.delta)), 0) AS total_moved
       FROM stock_logs l
       JOIN items i ON l.item_id = i.id
       ${whereClause}
       GROUP BY i.id
       ORDER BY total_moved DESC, i.id ASC`
    )
    .all(...params);

  const groupedRows = buildGroupedRanking(rows, cleanQ);

  const workbook = new ExcelJS.Workbook();

  // Sheet 1: Grouped summary by item name
  const groupedSheet = workbook.addWorksheet('按货品汇总');
  groupedSheet.columns = [
    { header: '序号', key: 'rank', width: 8 },
    { header: '货品名称', key: 'item_name', width: 24 },
    { header: '规格总数', key: 'spec_count', width: 10 },
    { header: '本期变动规格数', key: 'moved_spec_count', width: 14 },
    { header: '期间入库', key: 'in_qty', width: 12 },
    { header: '期间出库', key: 'out_qty', width: 12 },
    { header: '期间净变动', key: 'net_qty', width: 12 },
    { header: '流转总量', key: 'total_moved', width: 12 },
    { header: '当前总库存', key: 'current_stock', width: 12 },
    { header: '单位', key: 'unit', width: 8 },
  ];
  groupedSheet.getRow(1).font = { bold: true };
  groupedRows.forEach((g, idx) => {
    groupedSheet.addRow({
      rank: idx + 1,
      ...g,
    });
  });

  // Sheet 2: Per-spec detail
  const sheet = workbook.addWorksheet('按规格明细');

  sheet.columns = [
    { header: '序号', key: 'rank', width: 8 },
    { header: '货品编号', key: 'item_id', width: 10 },
    { header: '货品名称', key: 'item_name', width: 24 },
    { header: '规格/型号', key: 'item_spec', width: 20 },
    { header: '期间入库', key: 'in_qty', width: 12 },
    { header: '期间出库', key: 'out_qty', width: 12 },
    { header: '期间净变动', key: 'net_qty', width: 12 },
    { header: '流转总量', key: 'total_moved', width: 12 },
    { header: '当前库存', key: 'current_stock', width: 12 },
    { header: '单位', key: 'unit', width: 8 },
  ];

  sheet.getRow(1).font = { bold: true };
  // Order detail rows so specs of the same item stay adjacent, matching Sheet 1 group order
  const orderedDetailRows = groupedRows.flatMap((g) =>
    g.specs.map((sp) => ({
      item_id: sp.item_id,
      item_name: g.item_name,
      item_spec: sp.item_spec,
      in_qty: sp.in_qty,
      out_qty: sp.out_qty,
      net_qty: sp.net_qty,
      total_moved: sp.total_moved,
      current_stock: sp.current_stock,
      unit: g.unit,
    }))
  );
  orderedDetailRows.forEach((r, idx) => {
    sheet.addRow({
      rank: idx + 1,
      ...r,
    });
  });

  const tag = startDate && endDate ? `${startDate}_${endDate}` : new Date().toISOString().slice(0, 10);
  const qTag = cleanQ ? `_${safeFilenameTag(cleanQ)}` : '';
  const filename = encodeURIComponent(`货品流转统计${qTag}_${tag}.xlsx`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
  await workbook.xlsx.write(res);
  res.end();
});

export default router;
