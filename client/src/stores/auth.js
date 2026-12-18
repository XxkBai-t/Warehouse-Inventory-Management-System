import { reactive, computed } from 'vue';
import { api, getToken, setToken, onUnauthorized } from '../api/index.js';

const state = reactive({
  user: null,
  ready: false,
});

export function useAuth() {
  const isLoggedIn = computed(() => !!state.user);
  const isAdmin = computed(() => state.user?.role === 'admin');
  const isRootAdmin = computed(() => state.user?.role === 'admin' && state.user?.username === 'admin');
  const canOperate = computed(() => ['admin', 'operator'].includes(state.user?.role));

  const roleLabel = computed(() => {
    const map = { admin: '管理员', operator: '操作员', viewer: '只读人员' };
    return map[state.user?.role] || '';
  });

  async function init() {
    if (!getToken()) {
      state.user = null;
      state.ready = true;
      return;
    }
    try {
      const { user } = await api.me();
      state.user = user;
    } catch {
      setToken('');
      state.user = null;
    } finally {
      state.ready = true;
    }
  }

  async function login(username, password, rememberDays = 30) {
    const { token, user } = await api.login({ username, password, rememberDays });
    setToken(token);
    state.user = user;
    return user;
  }

  function logout() {
    setToken('');
    state.user = null;
  }

  onUnauthorized(() => {
    logout();
  });

  return {
    state,
    isLoggedIn,
    isAdmin,
    isRootAdmin,
    canOperate,
    roleLabel,
    init,
    login,
    logout,
  };
}
