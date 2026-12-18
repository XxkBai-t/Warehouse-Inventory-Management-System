<script setup>
import { ref, onMounted, watch } from 'vue';
import {
  Users,
  ShieldCheck,
  DatabaseBackup,
  Mail,
  Download,
  Send,
  LogOut,
  KeyRound,
} from 'lucide-vue-next';
import { api } from '../api/index.js';
import { useAuth } from '../stores/auth.js';

const { state, isAdmin, isRootAdmin, roleLabel, logout } = useAuth();

const subTab = ref(isAdmin.value ? 'users' : 'account'); // 'users' | 'backup' | 'account'

// --- Users state ---
const users = ref([]);
const userForm = ref({ username: '', name: '', password: '', role: 'operator' });
const userError = ref('');
const userSuccess = ref('');

// --- Backup state ---
const backupForm = ref({
  enabled: true,
  to: '867934790@qq.com',
  smtpHost: 'smtp.qq.com',
  smtpPort: 465,
  smtpUser: '867934790@qq.com',
  smtpPass: '',
  hasSmtpPass: false,
  scheduleTime: '03:00',
  lastSentAt: '',
  lastStatus: '',
});
const backupSaving = ref(false);
const backupSending = ref(false);
const backupMsg = ref({ type: '', text: '' });

// --- Change password state ---
const pwForm = ref({ oldPassword: '', newPassword: '' });
const pwMsg = ref({ type: '', text: '' });

const ROLE_LABELS = {
  admin: '管理员',
  operator: '操作员',
  viewer: '只读人员',
};

async function fetchUsers() {
  if (!isAdmin.value) return;
  const res = await api.getUsers();
  users.value = res.users || [];
}

async function fetchBackupConfig() {
  if (!isRootAdmin.value) return;
  try {
    const { config } = await api.getBackupConfig();
    backupForm.value = { ...config, smtpPass: '' };
  } catch {
    // ignore
  }
}

async function saveBackupConfig() {
  backupSaving.value = true;
  backupMsg.value = { type: '', text: '' };
  try {
    const { config, message } = await api.saveBackupConfig({
      enabled: backupForm.value.enabled,
      to: backupForm.value.to,
      smtpHost: backupForm.value.smtpHost,
      smtpPort: backupForm.value.smtpPort,
      smtpUser: backupForm.value.smtpUser,
      smtpPass: backupForm.value.smtpPass,
      scheduleTime: backupForm.value.scheduleTime,
    });
    backupForm.value = { ...config, smtpPass: '' };
    backupMsg.value = { type: 'ok', text: message || '配置已保存' };
  } catch (err) {
    backupMsg.value = { type: 'err', text: err.message || '保存失败' };
  } finally {
    backupSaving.value = false;
  }
}

async function sendBackupNow() {
  backupSending.value = true;
  backupMsg.value = { type: '', text: '' };
  try {
    // Save unsaved form fields first if user typed smtpPass
    if (backupForm.value.smtpPass.trim()) {
      await api.saveBackupConfig({
        enabled: backupForm.value.enabled,
        to: backupForm.value.to,
        smtpHost: backupForm.value.smtpHost,
        smtpPort: backupForm.value.smtpPort,
        smtpUser: backupForm.value.smtpUser,
        smtpPass: backupForm.value.smtpPass,
        scheduleTime: backupForm.value.scheduleTime,
      });
    }
    const { message, config } = await api.sendBackupNow();
    backupForm.value = { ...config, smtpPass: '' };
    backupMsg.value = { type: 'ok', text: message || '备份邮件发送成功' };
  } catch (err) {
    backupMsg.value = { type: 'err', text: err.message || '发送失败' };
    await fetchBackupConfig();
  } finally {
    backupSending.value = false;
  }
}

function downloadBackup() {
  window.open(api.downloadBackupUrl(), '_blank');
}

watch(subTab, (tab) => {
  if (tab === 'users' && isAdmin.value) fetchUsers();
  if (tab === 'backup' && isRootAdmin.value) fetchBackupConfig();
});

onMounted(() => {
  if (isAdmin.value) {
    fetchUsers();
  }
});

// User actions
async function createUser() {
  userError.value = '';
  userSuccess.value = '';
  try {
    await api.createUser(userForm.value);
    userForm.value = { username: '', name: '', password: '', role: 'operator' };
    userSuccess.value = '账号创建成功';
    await fetchUsers();
  } catch (err) {
    userError.value = err.message || '创建账号失败';
  }
}

async function changeUserRole(u, role) {
  try {
    await api.updateUser(u.id, { role });
    await fetchUsers();
  } catch (err) {
    alert(err.message || '修改角色失败');
    await fetchUsers();
  }
}

async function toggleUserActive(u) {
  try {
    await api.updateUser(u.id, { is_active: !u.is_active });
    await fetchUsers();
  } catch (err) {
    alert(err.message || '操作失败');
  }
}

async function resetPassword(u) {
  const pw = window.prompt(`为「${u.name} (${u.username})」设置新密码（至少 6 位）：`);
  if (!pw) return;
  try {
    await api.resetUserPassword(u.id, pw);
    alert('密码已重置');
  } catch (err) {
    alert(err.message || '重置失败');
  }
}

async function deleteUser(u) {
  const ok = window.confirm(
    `确定彻底删除账号「${u.name} (@${u.username})」吗？\n\n注意：删除后无法恢复；若该账号已有历史操作日志，请改用「禁用」。`
  );
  if (!ok) return;
  try {
    await api.deleteUser(u.id);
    await fetchUsers();
  } catch (err) {
    alert(err.message || '删除失败');
  }
}

// Self change password
async function submitChangePassword() {
  pwMsg.value = { type: '', text: '' };
  try {
    await api.changePassword(pwForm.value);
    pwForm.value = { oldPassword: '', newPassword: '' };
    pwMsg.value = { type: 'ok', text: '密码修改成功，下次登录请使用新密码' };
  } catch (err) {
    pwMsg.value = { type: 'err', text: err.message || '修改密码失败' };
  }
}
</script>

<template>
  <div class="space-y-4">
    <div>
      <h2 class="text-lg sm:text-xl font-bold text-slate-900">{{ isAdmin ? '系统管理' : '我的账号' }}</h2>
      <p class="text-xs text-slate-500 mt-0.5">
        {{ isAdmin ? '管理内部账号与权限以及个人账号设置' : '管理登录密码、退出登录与手机桌面快捷方式' }}
      </p>
    </div>

    <!-- Admin Sub-tabs -->
    <div v-if="isAdmin" class="flex gap-2 overflow-x-auto no-scrollbar pb-1">
      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium shrink-0 transition cursor-pointer"
        :class="subTab === 'users' ? 'bg-blue-600 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'"
        @click="subTab = 'users'"
      >
        <Users class="w-4 h-4" />
        账号与权限
      </button>
      <button
        v-if="isRootAdmin"
        type="button"
        class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium shrink-0 transition cursor-pointer"
        :class="subTab === 'backup' ? 'bg-blue-600 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'"
        @click="subTab = 'backup'"
      >
        <DatabaseBackup class="w-4 h-4" />
        数据备份
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium shrink-0 transition cursor-pointer"
        :class="subTab === 'account' ? 'bg-blue-600 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'"
        @click="subTab = 'account'"
      >
        <ShieldCheck class="w-4 h-4" />
        我的账号
      </button>
    </div>

    <!-- 1. Users & Roles (Admin) -->
    <div v-if="subTab === 'users' && isAdmin" class="space-y-4">
      <div class="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
        <h3 class="text-sm font-semibold text-slate-900">新建内部账号（禁止公开注册）</h3>
        <div v-if="userError" class="text-xs text-rose-600 bg-rose-50 px-3 py-2 rounded-lg">{{ userError }}</div>
        <div v-if="userSuccess" class="text-xs text-emerald-700 bg-emerald-50 px-3 py-2 rounded-lg">{{ userSuccess }}</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <input
            v-model="userForm.username"
            type="text"
            placeholder="登录账号（英文/数字）"
            class="px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
          />
          <input
            v-model="userForm.name"
            type="text"
            placeholder="显示姓名（如：王师傅）"
            class="px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
          />
          <input
            v-model="userForm.password"
            type="password"
            placeholder="初始密码（≥6位）"
            class="px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
          />
          <select
            v-model="userForm.role"
            class="px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white outline-none focus:border-blue-500"
          >
            <option value="operator">操作员（出入库/增改货品）</option>
            <option value="viewer">只读人员（仅查看/导出）</option>
            <option value="admin">管理员（全部权限）</option>
          </select>
          <button
            type="button"
            class="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
            @click="createUser"
          >
            创建账号
          </button>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
        <div
          v-for="u in users"
          :key="u.id"
          class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <div class="flex items-center gap-2">
              <span class="font-semibold text-slate-900">{{ u.name }}</span>
              <span class="text-xs text-slate-400">@{{ u.username }}</span>
              <span
                class="text-[11px] px-2 py-0.5 rounded-full font-medium"
                :class="u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-100 text-rose-700'"
              >
                {{ u.is_active ? '正常' : '已禁用' }}
              </span>
            </div>
            <div class="text-xs text-slate-400 mt-0.5">当前角色：{{ ROLE_LABELS[u.role] }} · 创建于 {{ u.created_at }}</div>
          </div>

          <div v-if="u.username === 'admin'" class="shrink-0">
            <span class="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 text-slate-500">
              系统默认管理员
            </span>
          </div>
          <div v-else class="flex flex-wrap items-center gap-2">
            <select
              :value="u.role"
              class="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none"
              @change="changeUserRole(u, $event.target.value)"
            >
              <option value="admin">管理员</option>
              <option value="operator">操作员</option>
              <option value="viewer">只读人员</option>
            </select>
            <button
              type="button"
              class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
              @click="resetPassword(u)"
            >
              重置密码
            </button>
            <button
              type="button"
              class="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
              :class="u.is_active ? 'bg-amber-50 text-amber-800 hover:bg-amber-100' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'"
              @click="toggleUserActive(u)"
            >
              {{ u.is_active ? '禁用' : '启用' }}
            </button>
            <button
              v-if="u.id !== state.user?.id"
              type="button"
              class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
              @click="deleteUser(u)"
            >
              删除
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. Data Backup (Root Admin only) -->
    <div v-if="subTab === 'backup' && isRootAdmin" class="space-y-4 max-w-2xl">
      <!-- Local Download Card -->
      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div class="text-sm font-semibold text-slate-900">手动下载整库快照</div>
          <p class="text-xs text-slate-500 mt-0.5">
            立即导出完整 SQLite 数据库文件（含全部货品、库存、账号与操作日志），保存到本地留底。
          </p>
        </div>
        <button
          type="button"
          class="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-slate-800 text-white hover:bg-slate-700 cursor-pointer shrink-0"
          @click="downloadBackup"
        >
          <Download class="w-4 h-4" />
          下载 .db 备份
        </button>
      </div>

      <!-- Scheduled Email Backup Card -->
      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <Mail class="w-4 h-4 text-blue-600" />
            <h3 class="text-sm font-semibold text-slate-900">每日定时邮件自动备份</h3>
          </div>
          <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input v-model="backupForm.enabled" type="checkbox" class="w-4 h-4 accent-blue-600 rounded" />
            <span>启用每日自动发送</span>
          </label>
        </div>

        <div
          v-if="backupMsg.text"
          class="text-xs px-3.5 py-2.5 rounded-xl border"
          :class="
            backupMsg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-700 border-rose-200'
          "
        >
          {{ backupMsg.text }}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">收件邮箱</label>
            <input
              v-model="backupForm.to"
              type="email"
              placeholder="867934790@qq.com"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">每日发送时间</label>
            <input
              v-model="backupForm.scheduleTime"
              type="time"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">发件邮箱（QQ 邮箱可与收件邮箱相同）</label>
            <input
              v-model="backupForm.smtpUser"
              type="email"
              placeholder="867934790@qq.com"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">
              QQ 邮箱 SMTP 授权码
              <span v-if="backupForm.hasSmtpPass" class="text-emerald-600 font-normal">（已配置，留空则不修改）</span>
              <span v-else class="text-rose-500 font-normal">（必填）</span>
            </label>
            <input
              v-model="backupForm.smtpPass"
              type="password"
              :placeholder="backupForm.hasSmtpPass ? '已保存授权码，如需更换请重新输入' : '请输入 16 位 QQ 邮箱 SMTP 授权码'"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">SMTP 服务器</label>
            <input
              v-model="backupForm.smtpHost"
              type="text"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">SMTP 端口（SSL 默认 465）</label>
            <input
              v-model.number="backupForm.smtpPort"
              type="number"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div class="bg-blue-50/70 border border-blue-100 rounded-xl p-3 text-xs text-blue-900 leading-relaxed">
          <strong>如何获取 QQ 邮箱授权码：</strong>登录网页版 QQ 邮箱 → 右上角「设置」→「账号与安全 / 账户」→ 找到「POP3/IMAP/SMTP 服务」→ 开启「POP3/SMTP 服务」并按提示发短信，即可获得 16 位授权码（<strong>不是</strong> QQ 登录密码）。
        </div>

        <div v-if="backupForm.lastStatus || backupForm.lastSentAt" class="text-xs text-slate-500 bg-slate-50 px-3.5 py-2.5 rounded-xl space-y-0.5">
          <div v-if="backupForm.lastSentAt">上次成功发送：<strong>{{ backupForm.lastSentAt }}</strong></div>
          <div v-if="backupForm.lastStatus">最近状态：{{ backupForm.lastStatus }}</div>
        </div>

        <div class="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            :disabled="backupSaving"
            class="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            @click="saveBackupConfig"
          >
            {{ backupSaving ? '保存中...' : '保存配置' }}
          </button>
          <button
            type="button"
            :disabled="backupSending"
            class="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            @click="sendBackupNow"
          >
            <Send class="w-4 h-4" />
            {{ backupSending ? '发送中...' : '立即发送测试备份' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 3. Account Settings -->
    <div v-if="subTab === 'account' || !isAdmin" class="space-y-4 max-w-lg">
      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 flex items-center justify-between">
        <div>
          <div class="text-base font-bold text-slate-900">{{ state.user?.name }}</div>
          <div class="text-xs text-slate-500 mt-0.5">
            账号：{{ state.user?.username }} · 角色：{{ roleLabel }}
          </div>
        </div>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
          @click="logout"
        >
          <LogOut class="w-4 h-4" />
          退出登录
        </button>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3">
        <div class="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <KeyRound class="w-4 h-4 text-blue-600" />
          修改我的密码
        </div>
        <div
          v-if="pwMsg.text"
          class="text-xs px-3 py-2 rounded-xl"
          :class="pwMsg.type === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'"
        >
          {{ pwMsg.text }}
        </div>
        <input
          v-model="pwForm.oldPassword"
          type="password"
          placeholder="当前密码"
          class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
        />
        <input
          v-model="pwForm.newPassword"
          type="password"
          placeholder="新密码（至少 6 位）"
          class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
        />
        <button
          type="button"
          class="w-full py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
          @click="submitChangePassword"
        >
          确认修改密码
        </button>
      </div>

      <div class="bg-blue-50/70 border border-blue-100 rounded-2xl p-4 text-xs text-blue-900 space-y-1">
        <div class="font-semibold">添加到手机桌面（PWA）小贴士</div>
        <p class="text-blue-800/90 leading-relaxed">
          在手机浏览器（Safari / Chrome / Edge）中点击「分享」或菜单按钮，选择<strong>「添加到主屏幕」</strong>，即可在桌面生成独立图标，点开全屏使用，无需每次输入网址。
        </p>
      </div>
    </div>
  </div>
</template>
