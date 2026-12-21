<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { Package, ArrowLeftRight, BarChart3, History, Settings, User, LogOut } from 'lucide-vue-next';
import { useAuth } from './stores/auth.js';
import LoginView from './views/LoginView.vue';
import InventoryView from './views/InventoryView.vue';
import StockOpView from './views/StockOpView.vue';
import StatsView from './views/StatsView.vue';
import LogsView from './views/LogsView.vue';
import ManageView from './views/ManageView.vue';

const { state, isLoggedIn, isAdmin, canOperate, roleLabel, init, logout } = useAuth();

const activeTab = ref('inventory');
const logInitialQuery = ref('');

function switchTab(tabId) {
  if (tabId === 'logs') {
    logInitialQuery.value = '';
  }
  activeTab.value = tabId;
}

function openLogsForItem(itemName) {
  logInitialQuery.value = String(itemName || '').trim();
  activeTab.value = 'logs';
}

const navItems = computed(() => {
  const list = [{ id: 'inventory', label: '库存', icon: Package }];
  if (canOperate.value) {
    list.push({ id: 'operate', label: '出入库', icon: ArrowLeftRight });
  }
  list.push(
    { id: 'stats', label: '统计', icon: BarChart3 },
    { id: 'logs', label: '日志', icon: History },
    {
      id: 'manage',
      label: isAdmin.value ? '管理' : '我的',
      icon: isAdmin.value ? Settings : User,
    }
  );
  return list;
});

watch(isLoggedIn, (logged) => {
  if (logged) activeTab.value = 'inventory';
});

onMounted(() => {
  init();
});
</script>

<template>
  <div v-if="!state.ready" class="min-h-screen flex items-center justify-center bg-slate-50 text-slate-400 text-sm">
    正在加载系统...
  </div>

  <LoginView v-else-if="!isLoggedIn" />

  <div v-else class="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
    <!-- Desktop Left Sidebar -->
    <aside class="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/80 z-30">
      <div class="h-16 px-5 flex items-center gap-3 border-b border-slate-100">
        <div class="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-xs">
          <Package class="w-5 h-5 text-white" />
        </div>
        <div>
          <div class="text-sm font-bold text-slate-900 leading-tight">仓库库存管理</div>
          <div class="text-[11px] text-slate-400">单仓 · 按件核算</div>
        </div>
      </div>

      <nav class="flex-1 p-3 space-y-1">
        <button
          v-for="nav in navItems"
          :key="nav.id"
          type="button"
          class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer"
          :class="
            activeTab === nav.id
              ? 'bg-blue-50 text-blue-700 font-semibold'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          "
          @click="switchTab(nav.id)"
        >
          <component :is="nav.icon" class="w-5 h-5" />
          <span>{{ nav.label }}</span>
        </button>
      </nav>

      <div class="p-3 border-t border-slate-100">
        <div class="px-3 py-2.5 rounded-xl bg-slate-50 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-semibold text-slate-900 truncate">{{ state.user?.name }}</div>
            <div class="text-xs text-slate-500">{{ roleLabel }}</div>
          </div>
          <button
            type="button"
            class="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            title="退出登录"
            @click="logout"
          >
            <LogOut class="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>

    <!-- Mobile Top Header -->
    <header class="lg:hidden sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-slate-200/70 px-4 h-14 flex items-center justify-between">
      <div class="flex items-center gap-2.5">
        <div class="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center">
          <Package class="w-4 h-4 text-white" />
        </div>
        <span class="font-bold text-slate-900 text-base">仓库库存</span>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-medium">
          {{ state.user?.name }} · {{ roleLabel }}
        </span>
      </div>
    </header>

    <!-- Main Content -->
    <main class="flex-1 lg:pl-60 pb-20 lg:pb-8">
      <div class="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-6">
        <InventoryView v-if="activeTab === 'inventory'" />
        <StockOpView v-else-if="activeTab === 'operate'" />
        <StatsView v-else-if="activeTab === 'stats'" @view-logs="openLogsForItem" />
        <LogsView v-else-if="activeTab === 'logs'" :initial-query="logInitialQuery" />
        <ManageView v-else-if="activeTab === 'manage'" />
      </div>
    </main>

    <!-- Mobile Bottom Navigation -->
    <nav class="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/80 safe-pb">
      <div
        class="grid h-14"
        :class="navItems.length === 5 ? 'grid-cols-5' : 'grid-cols-4'"
      >
        <button
          v-for="nav in navItems"
          :key="nav.id"
          type="button"
          class="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition cursor-pointer"
          :class="activeTab === nav.id ? 'text-blue-600' : 'text-slate-500'"
          @click="switchTab(nav.id)"
        >
          <component :is="nav.icon" class="w-5 h-5" :stroke-width="activeTab === nav.id ? 2.3 : 1.8" />
          <span>{{ nav.label }}</span>
        </button>
      </div>
    </nav>
  </div>
</template>
