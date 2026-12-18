import express from 'express';
import { requireAuth, requireRootAdmin } from '../middleware/auth.js';
import {
  createHotBackup,
  getBackupConfig,
  saveBackupConfig,
  sendBackupEmail,
} from '../services/backup.js';

const router = express.Router();

router.get('/config', requireAuth, requireRootAdmin, (_req, res) => {
  res.json({ config: getBackupConfig(true) });
});

router.put('/config', requireAuth, requireRootAdmin, (req, res) => {
  try {
    const config = saveBackupConfig(req.body || {});
    res.json({ config, message: '备份配置已保存' });
  } catch (err) {
    res.status(400).json({ error: err.message || '保存配置失败' });
  }
});

router.post('/send-now', requireAuth, requireRootAdmin, async (_req, res) => {
  try {
    const result = await sendBackupEmail('manual');
    res.json({
      message: `备份邮件已发送至 ${result.to}`,
      result,
      config: getBackupConfig(true),
    });
  } catch (err) {
    res.status(400).json({
      error: err.message || '发送备份邮件失败',
      config: getBackupConfig(true),
    });
  }
});

router.get('/download', requireAuth, requireRootAdmin, (_req, res) => {
  try {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const tag = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    const { filename, filePath } = createHotBackup(tag);
    res.download(filePath, filename);
  } catch (err) {
    res.status(500).json({ error: err.message || '生成备份文件失败' });
  }
});

export default router;
