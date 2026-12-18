import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { db, DATA_DIR, getSetting, setSetting, nowLocalString } from '../db.js';

export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

function todayLocalDate() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function currentLocalHHMM() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Creates a consistent, compacted hot backup of the SQLite database using VACUUM INTO.
 */
export function createHotBackup(tag = todayLocalDate()) {
  const safeTag = String(tag).replace(/[^0-9a-zA-Z_-]/g, '');
  const filename = `warehouse-${safeTag}.db`;
  const targetPath = path.join(BACKUP_DIR, filename);

  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }

  // VACUUM INTO creates a self-contained single-file snapshot even in WAL mode
  const escaped = targetPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);

  // Prune old local backups (keep latest 7)
  try {
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('warehouse-') && f.endsWith('.db'))
      .sort()
      .reverse();
    for (const oldFile of files.slice(7)) {
      fs.unlinkSync(path.join(BACKUP_DIR, oldFile));
    }
  } catch {
    // ignore cleanup errors
  }

  return { filename, filePath: targetPath };
}

export function getBackupConfig(maskSecret = true) {
  const pass = getSetting('backup_smtp_pass', '');
  return {
    enabled: getSetting('backup_email_enabled', '1') === '1',
    to: getSetting('backup_email_to', '867934790@qq.com'),
    smtpHost: getSetting('backup_smtp_host', 'smtp.qq.com'),
    smtpPort: Number(getSetting('backup_smtp_port', '465')) || 465,
    smtpUser: getSetting('backup_smtp_user', '867934790@qq.com'),
    hasSmtpPass: !!pass,
    smtpPass: maskSecret ? '' : pass,
    scheduleTime: getSetting('backup_schedule_time', '03:00'),
    lastSentAt: getSetting('backup_last_sent_at', ''),
    lastStatus: getSetting('backup_last_status', ''),
  };
}

export function saveBackupConfig(input = {}) {
  if (input.enabled !== undefined) {
    setSetting('backup_email_enabled', input.enabled ? '1' : '0');
  }
  if (input.to !== undefined) {
    const cleanTo = String(input.to).trim();
    if (!cleanTo || !cleanTo.includes('@')) throw new Error('请输入有效的收件邮箱地址');
    setSetting('backup_email_to', cleanTo);
  }
  if (input.smtpHost !== undefined) {
    const cleanHost = String(input.smtpHost).trim();
    if (!cleanHost) throw new Error('SMTP 服务器不能为空');
    setSetting('backup_smtp_host', cleanHost);
  }
  if (input.smtpPort !== undefined) {
    const port = Math.floor(Number(input.smtpPort));
    if (!port || port < 1 || port > 65535) throw new Error('SMTP 端口无效');
    setSetting('backup_smtp_port', String(port));
  }
  if (input.smtpUser !== undefined) {
    const cleanUser = String(input.smtpUser).trim();
    if (!cleanUser) throw new Error('发件邮箱账号不能为空');
    setSetting('backup_smtp_user', cleanUser);
  }
  if (input.smtpPass !== undefined && String(input.smtpPass).trim() !== '') {
    setSetting('backup_smtp_pass', String(input.smtpPass).trim());
  }
  if (input.scheduleTime !== undefined) {
    const t = String(input.scheduleTime).trim();
    if (!/^\d{2}:\d{2}$/.test(t)) throw new Error('发送时间格式需为 HH:mm（例如 03:00）');
    setSetting('backup_schedule_time', t);
  }
  return getBackupConfig(true);
}

let isSending = false;

export async function sendBackupEmail(trigger = 'manual') {
  if (isSending) {
    throw new Error('正在发送备份邮件，请稍候');
  }

  const cfg = getBackupConfig(false);
  if (!cfg.to) throw new Error('未配置收件邮箱');
  if (!cfg.smtpUser || !cfg.smtpPass) {
    throw new Error('尚未填写发件邮箱或 SMTP 授权码，请先在「数据备份」中配置 QQ 邮箱授权码');
  }

  isSending = true;
  try {
    const dateStr = todayLocalDate();
    const { filename, filePath } = createHotBackup(dateStr);
    const sizeKB = Math.max(1, Math.round(fs.statSync(filePath).size / 1024));

    const overview = db
      .prepare(
        `SELECT
           COUNT(*) AS active_items,
           COALESCE(SUM(stock), 0) AS total_stock,
           SUM(CASE WHEN stock < min_stock THEN 1 ELSE 0 END) AS low_stock_count
         FROM items WHERE is_archived = 0`
      )
      .get();
    const logCount = db.prepare('SELECT COUNT(*) AS count FROM stock_logs').get().count;

    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpPort === 465,
      auth: {
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
      },
    });

    const nowStr = nowLocalString();
    const triggerLabel = trigger === 'schedule' ? '每日定时自动备份' : '管理员手动触发备份';

    await transporter.sendMail({
      from: `"仓库库存管理系统" <${cfg.smtpUser}>`,
      to: cfg.to,
      subject: `[仓库库存备份] ${dateStr} 数据库备份 (${sizeKB} KB)`,
      text: [
        `仓库库存管理系统数据备份通知（${triggerLabel}）`,
        ``,
        `备份时间：${nowStr}`,
        `在用货品种类：${overview.active_items} 种`,
        `当前总库存：${overview.total_stock} 件`,
        `低库存预警货品：${overview.low_stock_count || 0} 种`,
        `累计操作日志：${logCount} 条`,
        `备份文件：${filename}（约 ${sizeKB} KB）`,
        ``,
        `恢复方法：将附件重命名为 warehouse.db，替换服务器 server/data/warehouse.db 后重启服务即可完整恢复。`,
      ].join('\n'),
      attachments: [{ filename, path: filePath }],
    });

    setSetting('backup_last_sent_at', nowStr);
    setSetting('backup_last_sent_date', dateStr);
    setSetting('backup_last_status', `发送成功（${triggerLabel}，${sizeKB} KB）`);

    return { sentAt: nowStr, filename, sizeKB, to: cfg.to };
  } catch (err) {
    const errMsg = err.message || '发送失败';
    setSetting('backup_last_status', `发送失败：${errMsg}`);
    throw err;
  } finally {
    isSending = false;
  }
}

export function startBackupScheduler() {
  // Check every 30 seconds if it's time to send today's scheduled backup
  setInterval(async () => {
    try {
      const enabled = getSetting('backup_email_enabled', '1') === '1';
      if (!enabled) return;

      const pass = getSetting('backup_smtp_pass', '');
      if (!pass) return;

      const targetTime = getSetting('backup_schedule_time', '03:00');
      const nowHHMM = currentLocalHHMM();
      if (nowHHMM !== targetTime) return;

      const today = todayLocalDate();
      const lastDate = getSetting('backup_last_sent_date', '');
      if (lastDate === today) return;

      console.log(`[Backup] Triggering scheduled daily email backup (${today} ${nowHHMM})...`);
      const res = await sendBackupEmail('schedule');
      console.log(`[Backup] Daily email backup sent to ${res.to} (${res.filename})`);
    } catch (err) {
      console.error('[Backup] Scheduled email backup failed:', err.message);
    }
  }, 30 * 1000);
}
