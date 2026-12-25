import { compressImage } from '../utils/image.js';

const TOKEN_KEY = 'wh_auth_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

let unauthorizedHandler = null;
export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
}

async function request(url, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 && unauthorizedHandler && !url.includes('/api/auth/login')) {
      unauthorizedHandler();
    }
    throw new Error(data.error || `请求失败 (${res.status})`);
  }

  return data;
}

export const api = {
  // Auth
  login: (payload) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  me: () => request('/api/auth/me'),
  changePassword: (payload) =>
    request('/api/auth/change-password', { method: 'POST', body: JSON.stringify(payload) }),

  // Items
  getItems: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== '' && v !== undefined && v !== null) qs.set(k, String(v));
    });
    return request(`/api/items?${qs.toString()}`);
  },
  createItem: (payload) => request('/api/items', { method: 'POST', body: JSON.stringify(payload) }),
  updateItem: (id, payload) =>
    request(`/api/items/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  archiveItem: (id, is_archived) =>
    request(`/api/items/${id}/archive`, { method: 'PATCH', body: JSON.stringify({ is_archived }) }),
  deleteItem: (id) => request(`/api/items/${id}`, { method: 'DELETE' }),
  uploadImage: async (file) => {
    const compressed = await compressImage(file);
    const form = new FormData();
    form.append('image', compressed);
    return request('/api/items/upload', { method: 'POST', body: form });
  },

  // Stock operations & logs
  operateStock: (payload) =>
    request('/api/stock/operate', { method: 'POST', body: JSON.stringify(payload) }),
  adjustStock: (payload) =>
    request('/api/stock/adjust', { method: 'POST', body: JSON.stringify(payload) }),
  revertLog: (logId, note = '') =>
    request(`/api/stock/revert/${logId}`, { method: 'POST', body: JSON.stringify({ note }) }),
  getLogs: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== '' && v !== undefined && v !== null) qs.set(k, String(v));
    });
    return request(`/api/stock/logs?${qs.toString()}`);
  },
  getNoteSuggestions: (mode = '') =>
    request(`/api/stock/note-suggestions${mode ? `?mode=${encodeURIComponent(mode)}` : ''}`),

  // Stats & Export
  getStats: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== '' && v !== undefined && v !== null) qs.set(k, String(v));
    });
    return request(`/api/stats/summary?${qs.toString()}`);
  },
  exportExcelUrl: (type, params = {}) => {
    const qs = new URLSearchParams({ token: getToken() });
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, String(v));
    });
    return `/api/stats/export/${type}?${qs.toString()}`;
  },

  // Users
  getUserOptions: () => request('/api/users/options'),
  getUsers: () => request('/api/users'),
  createUser: (payload) => request('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (id, payload) =>
    request(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  resetUserPassword: (id, newPassword) =>
    request(`/api/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),
  deleteUser: (id) => request(`/api/users/${id}`, { method: 'DELETE' }),

  // Backup
  getBackupConfig: () => request('/api/backup/config'),
  saveBackupConfig: (payload) =>
    request('/api/backup/config', { method: 'PUT', body: JSON.stringify(payload) }),
  sendBackupNow: () => request('/api/backup/send-now', { method: 'POST' }),
  downloadBackupUrl: () => `/api/backup/download?token=${encodeURIComponent(getToken())}`,
};
