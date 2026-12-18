import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const dbPath = path.join(DATA_DIR, 'warehouse.db');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'operator', 'viewer')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category_id INTEGER REFERENCES categories(id),
    spec TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '件',
    stock INTEGER NOT NULL DEFAULT 0,
    min_stock INTEGER NOT NULL DEFAULT 5,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS stock_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_no TEXT NOT NULL DEFAULT '',
    item_id INTEGER NOT NULL REFERENCES items(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    action_type TEXT NOT NULL CHECK(action_type IN ('in', 'out', 'adjust', 'revert')),
    reason TEXT NOT NULL DEFAULT '',
    delta INTEGER NOT NULL,
    before_stock INTEGER NOT NULL,
    after_stock INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    reverted_log_id INTEGER REFERENCES stock_logs(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id);
  CREATE INDEX IF NOT EXISTS idx_items_archived ON items(is_archived);
  CREATE INDEX IF NOT EXISTS idx_logs_item ON stock_logs(item_id);
  CREATE INDEX IF NOT EXISTS idx_logs_created ON stock_logs(created_at);
  CREATE INDEX IF NOT EXISTS idx_logs_reverted ON stock_logs(reverted_log_id);
`);

export function withTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors if already rolled back
    }
    throw err;
  }
}

export function nowLocalString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function seedInitialData() {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount > 0) return;

  withTransaction(() => {
    const adminHash = bcrypt.hashSync('admin123', 10);
    const opHash = bcrypt.hashSync('123456', 10);
    const viewerHash = bcrypt.hashSync('123456', 10);

    const insertUser = db.prepare(
      'INSERT INTO users (username, password_hash, name, role, is_active) VALUES (?, ?, ?, ?, 1)'
    );
    const adminId = Number(insertUser.run('admin', adminHash, '管理员', 'admin').lastInsertRowid);
    const opId = Number(insertUser.run('operator', opHash, '张师傅', 'operator').lastInsertRowid);
    insertUser.run('viewer', viewerHash, '李财务', 'viewer');

    const insertCat = db.prepare('INSERT INTO categories (name, sort_order, is_active) VALUES (?, ?, 1)');
    const cat1 = Number(insertCat.run('五金配件', 10).lastInsertRowid);
    const cat2 = Number(insertCat.run('包装耗材', 20).lastInsertRowid);
    const cat3 = Number(insertCat.run('成品货品', 30).lastInsertRowid);
    const cat4 = Number(insertCat.run('日常工具', 40).lastInsertRowid);

    const insertItem = db.prepare(`
      INSERT INTO items (name, category_id, spec, image_url, unit, stock, min_stock, is_archived)
      VALUES (?, ?, ?, '', '件', ?, ?, 0)
    `);
    const item1 = Number(insertItem.run('304不锈钢合页', cat1, '4寸加厚', 120, 30).lastInsertRowid);
    const item2 = Number(insertItem.run('瓦楞纸箱（大号）', cat2, '50×40×35cm 五层', 18, 25).lastInsertRowid);
    const item3 = Number(insertItem.run('封箱透明胶带', cat2, '45mm×100码', 8, 20).lastInsertRowid);
    const item4 = Number(insertItem.run('折叠收纳箱', cat3, '60L 乳白色', 65, 15).lastInsertRowid);
    const item5 = Number(insertItem.run('重型美工刀', cat4, '18mm 铝合金', 24, 10).lastInsertRowid);

    const insertLog = db.prepare(`
      INSERT INTO stock_logs (batch_no, item_id, user_id, action_type, reason, delta, before_stock, after_stock, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime', ?))
    `);
    insertLog.run('IN-INIT-01', item1, adminId, 'in', '采购入库', 150, 0, 150, '首批采购入库', '-3 days');
    insertLog.run('OUT-INIT-02', item1, opId, 'out', '销售出库', -30, 150, 120, '客户订单发货', '-1 days');
    insertLog.run('IN-INIT-03', item2, adminId, 'in', '采购入库', 50, 0, 50, '纸箱补货', '-2 days');
    insertLog.run('OUT-INIT-04', item2, opId, 'out', '内部领用', -32, 50, 18, '打包车间领用', '-6 hours');
    insertLog.run('IN-INIT-05', item3, adminId, 'in', '采购入库', 40, 0, 40, '胶带采购', '-4 days');
    insertLog.run('OUT-INIT-06', item3, opId, 'out', '内部领用', -32, 40, 8, '发货打包消耗', '-2 hours');
    insertLog.run('IN-INIT-07', item4, adminId, 'in', '采购入库', 80, 0, 80, '成品入库', '-2 days');
    insertLog.run('OUT-INIT-08', item4, opId, 'out', '销售出库', -15, 80, 65, '渠道出货', '-4 hours');
    insertLog.run('IN-INIT-09', item5, adminId, 'in', '采购入库', 24, 0, 24, '仓库常备工具', '-5 days');
  });
}

seedInitialData();
