<script setup>
import { ref, computed, onMounted, watch, nextTick } from 'vue';
import {
  Download,
  TrendingUp,
  ArrowDownToLine,
  ArrowUpFromLine,
  Package,
  Search,
  X,
} from 'lucide-vue-next';
import { api } from '../api/index.js';

const period = ref('week'); // 'day' | 'week' | 'month'
const startDate = ref('');
const endDate = ref('');
const isCustomDate = ref(false);
const q = ref('');
const appliedQuery = ref('');
const loading = ref(false);
const error = ref('');
const chartScrollRef = ref(null);

let searchTimer = null;
let fetchSeq = 0;

const data = ref({
  startDate: '',
  endDate: '',
  q: '',
  totals: { total_in: 0, total_out: 0, net_change: 0, operation_count: 0 },
  daily: [],
  ranking: [],
  inventoryOverview: { active_items: 0, total_stock: 0, low_stock_count: 0 },
});

// Day drill-down modal state
const dayModal = ref({
  open: false,
  day: '',
  summary: null,
  logs: [],
  loading: false,
  error: '',
  filter: 'all', // 'all' | 'in' | 'out'
});

const TYPE_BADGES = {
  in: { label: '入库', cls: 'bg-emerald-100 text-emerald-700' },
  out: { label: '出库', cls: 'bg-amber-100 text-amber-800' },
  adjust: { label: '盘点', cls: 'bg-blue-100 text-blue-700' },
  revert: { label: '冲销', cls: 'bg-rose-100 text-rose-700' },
};

function scrollChartToLatest() {
  const applyScroll = () => {
    const el = chartScrollRef.value;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  };
  applyScroll();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(applyScroll);
  }
}

async function fetchStats(useCustomDates = isCustomDate.value, queryOverride) {
  const reqQuery = (typeof queryOverride === 'string' ? queryOverride : q.value).trim();
  const seq = ++fetchSeq;
  isCustomDate.value = Boolean(useCustomDates);
  loading.value = true;
  error.value = '';
  let loaded = false;
  try {
    const params = { period: period.value };
    if (useCustomDates && startDate.value && endDate.value) {
      params.startDate = startDate.value;
      params.endDate = endDate.value;
    }
    if (reqQuery) {
      params.q = reqQuery;
    }
    const res = await api.getStats(params);
    if (seq !== fetchSeq) return;
    data.value = res;
    startDate.value = res.startDate;
    endDate.value = res.endDate;
    appliedQuery.value = reqQuery;
    loaded = true;
  } catch (err) {
    if (seq !== fetchSeq) return;
    error.value = err.message || '加载统计数据失败';
  } finally {
    if (seq === fetchSeq) {
      loading.value = false;
    }
  }
  if (loaded && seq === fetchSeq) {
    // Wait until loading=false renders the chart container before scrolling to the rightmost (latest) day
    await nextTick();
    scrollChartToLatest();
  }
}

function submitSearchNow() {
  clearTimeout(searchTimer);
  fetchStats(isCustomDate.value);
}

function clearSearch() {
  q.value = '';
}

watch(period, () => {
  fetchStats(false);
});

watch(q, (val) => {
  clearTimeout(searchTimer);
  if (!val.trim()) {
    fetchStats(isCustomDate.value, '');
    return;
  }
  searchTimer = setTimeout(() => fetchStats(isCustomDate.value), 220);
});

onMounted(() => fetchStats(false));

const maxDailyVal = computed(() => {
  let m = 1;
  for (const d of data.value.daily || []) {
    if (d.in_qty > m) m = d.in_qty;
    if (d.out_qty > m) m = d.out_qty;
  }
  return m;
});

const orderedRanking = computed(() => {
  const list = data.value.ranking || [];
  const byName = new Map();
  for (const r of list) {
    let g = byName.get(r.item_name);
    if (!g) {
      g = { name: r.item_name, totalMoved: 0, rows: [] };
      byName.set(r.item_name, g);
    }
    g.totalMoved += Number(r.total_moved || 0);
    g.rows.push(r);
  }
  return Array.from(byName.values())
    .sort((a, b) => b.totalMoved - a.totalMoved || a.name.localeCompare(b.name, 'zh-CN'))
    .flatMap((g) =>
      g.rows.sort(
        (a, b) =>
          (a.item_spec || '').localeCompare(b.item_spec || '', 'zh-CN', { numeric: true }) ||
          a.item_id - b.item_id
      )
    );
});

const filteredDayLogs = computed(() => {
  if (dayModal.value.filter === 'in') {
    return dayModal.value.logs.filter((l) => l.delta > 0);
  }
  if (dayModal.value.filter === 'out') {
    return dayModal.value.logs.filter((l) => l.delta < 0);
  }
  return dayModal.value.logs;
});

async function openDayDetail(row) {
  dayModal.value = {
    open: true,
    day: row.day,
    summary: row,
    logs: [],
    loading: true,
    error: '',
    filter: 'all',
  };
  try {
    const res = await api.getLogs({
      startDate: row.day,
      endDate: row.day,
      itemQ: appliedQuery.value,
      limit: 200,
      excludeReverted: '1',
    });
    dayModal.value.logs = res.logs || [];
  } catch (err) {
    dayModal.value.error = err.message || '获取当日明细失败';
  } finally {
    dayModal.value.loading = false;
  }
}

function exportInventory() {
  window.open(api.exportExcelUrl('inventory', { q: appliedQuery.value }), '_blank');
}

function exportLogs(from = startDate.value, to = endDate.value) {
  window.open(
    api.exportExcelUrl('logs', { startDate: from, endDate: to, itemQ: appliedQuery.value, excludeReverted: '1' }),
    '_blank'
  );
}

function exportRanking() {
  window.open(
    api.exportExcelUrl('ranking', { startDate: startDate.value, endDate: endDate.value, q: appliedQuery.value }),
    '_blank'
  );
}
</script>

<template>
  <div class="space-y-4">
    <!-- Header & Export -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h2 class="text-lg sm:text-xl font-bold text-slate-900">统计报表</h2>
        <p class="text-xs text-slate-500 mt-0.5">
          统计周期：{{ data.startDate || '-' }} 至 {{ data.endDate || '-' }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          @click="exportInventory"
        >
          <Download class="w-4 h-4 text-blue-600" />
          导出库存表
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
          @click="exportLogs()"
        >
          <Download class="w-4 h-4" />
          导出流水明细
        </button>
      </div>
    </div>

    <!-- Period Switcher + Custom Date + Item Search -->
    <div class="bg-white rounded-2xl border border-slate-200/80 p-3.5 space-y-3">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="inline-flex rounded-xl bg-slate-100 p-1 w-full sm:w-auto">
          <button
            v-for="p in [
              { id: 'day', label: '今日' },
              { id: 'week', label: '近7天' },
              { id: 'month', label: '近30天' },
            ]"
            :key="p.id"
            type="button"
            class="flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-sm font-medium transition cursor-pointer"
            :class="!isCustomDate && period === p.id ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'"
            @click="period === p.id ? fetchStats(false) : (period = p.id)"
          >
            {{ p.label }}
          </button>
        </div>

        <div class="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm min-w-0">
          <input
            v-model="startDate"
            type="date"
            class="flex-1 sm:flex-none min-w-0 px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 outline-none focus:border-blue-500"
          />
          <span class="text-slate-400 shrink-0">至</span>
          <input
            v-model="endDate"
            type="date"
            class="flex-1 sm:flex-none min-w-0 px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 outline-none focus:border-blue-500"
          />
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-medium hover:bg-slate-700 cursor-pointer shrink-0"
            @click="fetchStats(true)"
          >
            查询
          </button>
        </div>
      </div>

      <!-- Item Search Bar -->
      <div class="relative">
        <Search class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          v-model="q"
          type="text"
          placeholder="搜索货品名称或规格（如：钛合金）查看专属统计..."
          class="w-full pl-10 pr-9 py-2 text-sm rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
          @keyup.enter="submitSearchNow"
        />
        <button
          v-if="q"
          type="button"
          class="p-1 rounded-full text-slate-400 hover:bg-slate-200/80 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
          title="清空搜索"
          @click="clearSearch"
        >
          <X class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Active Search Scope Banner -->
    <div
      v-if="appliedQuery && appliedQuery === q.trim() && !loading"
      class="px-4 py-2.5 rounded-xl bg-blue-50/90 border border-blue-200/80 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
    >
      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-700">
        <span>
          当前统计筛选：「<strong class="text-blue-700">{{ appliedQuery }}</strong>」
        </span>
        <span class="text-slate-500">
          匹配在库 <strong class="text-slate-800">{{ data.inventoryOverview.active_items }}</strong> 项规格
        </span>
      </div>
      <button
        type="button"
        class="text-xs font-medium text-blue-600 hover:text-blue-800 underline underline-offset-2 cursor-pointer shrink-0"
        @click="clearSearch"
      >
        查看全部货品
      </button>
    </div>

    <div v-if="error" class="p-3.5 rounded-xl bg-rose-50 text-rose-700 text-sm border border-rose-200">
      {{ error }}
    </div>

    <!-- KPI Cards -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="bg-white rounded-2xl border border-slate-200/80 p-4">
        <div class="flex items-center justify-between text-xs text-slate-500">
          <span>期间总入库</span>
          <ArrowDownToLine class="w-4 h-4 text-emerald-500" />
        </div>
        <div class="text-2xl font-bold text-emerald-600 mt-2">
          +{{ data.totals.total_in }}
          <span class="text-xs font-normal text-slate-400">件</span>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 p-4">
        <div class="flex items-center justify-between text-xs text-slate-500">
          <span>期间总出库</span>
          <ArrowUpFromLine class="w-4 h-4 text-amber-500" />
        </div>
        <div class="text-2xl font-bold text-amber-600 mt-2">
          -{{ data.totals.total_out }}
          <span class="text-xs font-normal text-slate-400">件</span>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 p-4">
        <div class="flex items-center justify-between text-xs text-slate-500">
          <span>期间净变动</span>
          <TrendingUp class="w-4 h-4 text-blue-500" />
        </div>
        <div
          class="text-2xl font-bold mt-2"
          :class="data.totals.net_change >= 0 ? 'text-blue-600' : 'text-rose-600'"
        >
          {{ data.totals.net_change > 0 ? '+' : '' }}{{ data.totals.net_change }}
          <span class="text-xs font-normal text-slate-400">件</span>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 p-4">
        <div class="flex items-center justify-between text-xs text-slate-500">
          <span>当前总库存</span>
          <Package class="w-4 h-4 text-slate-400" />
        </div>
        <div class="text-2xl font-bold text-slate-900 mt-2">
          {{ data.inventoryOverview.total_stock }}
          <span class="text-xs font-normal text-slate-400">件</span>
        </div>
      </div>
    </div>

    <!-- Daily Trend Vertical Bar Chart (Chronological left-to-right, clickable) -->
    <div class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <div class="flex items-center justify-between mb-4 gap-2">
        <div>
          <h3 class="text-sm font-semibold text-slate-900">每日出入库趋势</h3>
          <p class="text-xs text-slate-400 mt-0.5">默认定位最新日期，可左右滑动查看更早记录，点击柱子查看当日明细</p>
        </div>
        <div class="flex items-center gap-3 text-xs text-slate-500 shrink-0">
          <span class="inline-flex items-center gap-1">
            <span class="w-2.5 h-2.5 rounded-xs bg-emerald-500"></span>入库
          </span>
          <span class="inline-flex items-center gap-1">
            <span class="w-2.5 h-2.5 rounded-xs bg-amber-500"></span>出库
          </span>
        </div>
      </div>

      <div v-if="loading" class="py-10 text-center text-sm text-slate-400">加载中...</div>
      <div v-else-if="!data.daily || data.daily.length === 0" class="py-10 text-center text-sm text-slate-400">
        该时间段暂无出入库变动记录
      </div>
      <div v-else ref="chartScrollRef" class="overflow-x-auto pb-1">
        <div class="inline-flex items-end gap-2 sm:gap-3 min-w-full pt-2">
          <button
            v-for="row in data.daily"
            :key="row.day"
            type="button"
            class="flex-1 min-w-[64px] max-w-[96px] flex flex-col items-center p-2 rounded-xl hover:bg-blue-50/70 active:bg-blue-100/70 border border-transparent hover:border-blue-200/80 transition cursor-pointer group"
            :title="`${row.day}：入库 +${row.in_qty} 件，出库 -${row.out_qty} 件（点击查看明细）`"
            @click="openDayDetail(row)"
          >
            <!-- Bars Area -->
            <div class="w-full h-36 flex items-end justify-center gap-1.5 border-b border-slate-200/80 pb-1">
              <!-- In bar -->
              <div class="flex flex-col items-center justify-end h-full w-5 sm:w-6">
                <span
                  v-if="row.in_qty > 0"
                  class="text-[10px] font-semibold text-emerald-600 leading-none mb-1 tabular-nums"
                >
                  {{ row.in_qty }}
                </span>
                <div
                  class="w-full rounded-t-md bg-emerald-500 group-hover:bg-emerald-600 transition-all"
                  :style="{ height: row.in_qty > 0 ? `${Math.max(8, (row.in_qty / maxDailyVal) * 100)}%` : '2px', opacity: row.in_qty > 0 ? 1 : 0.2 }"
                ></div>
              </div>
              <!-- Out bar -->
              <div class="flex flex-col items-center justify-end h-full w-5 sm:w-6">
                <span
                  v-if="row.out_qty > 0"
                  class="text-[10px] font-semibold text-amber-600 leading-none mb-1 tabular-nums"
                >
                  {{ row.out_qty }}
                </span>
                <div
                  class="w-full rounded-t-md bg-amber-500 group-hover:bg-amber-600 transition-all"
                  :style="{ height: row.out_qty > 0 ? `${Math.max(8, (row.out_qty / maxDailyVal) * 100)}%` : '2px', opacity: row.out_qty > 0 ? 1 : 0.2 }"
                ></div>
              </div>
            </div>

            <!-- Date Label -->
            <span class="mt-2 text-xs font-medium text-slate-700 group-hover:text-blue-600 tabular-nums">
              {{ row.day.slice(5) }}
            </span>
          </button>
        </div>
      </div>
    </div>

    <!-- Item Movement Ranking -->
    <div class="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
      <div class="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-semibold text-slate-900">
            货品流转统计
            <span v-if="orderedRanking.length" class="text-xs font-normal text-slate-400 ml-1">
              （共 {{ orderedRanking.length }} 项）
            </span>
          </h3>
          <p class="text-xs text-slate-400 mt-0.5">按货品流转总量排序，同货品规格按升序排列</p>
        </div>
        <button
          v-if="orderedRanking.length"
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 transition cursor-pointer shrink-0"
          @click="exportRanking"
        >
          <Download class="w-3.5 h-3.5" />
          导出流转表
        </button>
      </div>

      <div v-if="orderedRanking.length === 0" class="py-10 text-center text-sm text-slate-400">
        暂无货品变动数据
      </div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-50 text-xs text-slate-500 border-b border-slate-100">
            <tr>
              <th class="py-2.5 px-3 sm:px-4 font-medium whitespace-nowrap">#</th>
              <th class="py-2.5 px-3 sm:px-4 font-medium min-w-[110px]">货品名称</th>
              <th class="py-2.5 px-3 sm:px-4 font-medium text-right whitespace-nowrap">入库</th>
              <th class="py-2.5 px-3 sm:px-4 font-medium text-right whitespace-nowrap">出库</th>
              <th class="py-2.5 px-3 sm:px-4 font-medium text-right whitespace-nowrap">当前库存</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="(r, idx) in orderedRanking" :key="r.item_id" class="hover:bg-slate-50/70">
              <td class="py-2.5 px-3 sm:px-4 font-semibold text-slate-400 whitespace-nowrap">{{ idx + 1 }}</td>
              <td class="py-2.5 px-3 sm:px-4">
                <div class="font-medium text-slate-900">{{ r.item_name }}</div>
                <div v-if="r.item_spec" class="text-xs text-slate-400">{{ r.item_spec }}</div>
              </td>
              <td class="py-2.5 px-3 sm:px-4 text-right font-medium text-emerald-600 whitespace-nowrap">+{{ r.in_qty }} 件</td>
              <td class="py-2.5 px-3 sm:px-4 text-right font-medium text-amber-600 whitespace-nowrap">-{{ r.out_qty }} 件</td>
              <td class="py-2.5 px-3 sm:px-4 text-right font-semibold text-slate-800 whitespace-nowrap">{{ r.current_stock }} 件</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Single Day Detail Modal -->
    <Teleport to="body">
      <div
        v-if="dayModal.open"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 backdrop-blur-[1px]"
        @click.self="dayModal.open = false"
      >
        <div class="w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-white shadow-xl overflow-hidden max-h-[88vh] flex flex-col">
          <!-- Modal Header -->
          <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h3 class="text-base font-bold text-slate-900">
                {{ dayModal.day }} 出入库明细
                <span v-if="appliedQuery" class="text-xs font-medium text-blue-600 ml-1">（{{ appliedQuery }}）</span>
              </h3>
              <div v-if="dayModal.summary" class="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                <span>入库 <strong class="text-emerald-600">+{{ dayModal.summary.in_qty }} 件</strong></span>
                <span>出库 <strong class="text-amber-600">-{{ dayModal.summary.out_qty }} 件</strong></span>
                <span>
                  净变动
                  <strong :class="dayModal.summary.net_qty >= 0 ? 'text-blue-600' : 'text-rose-600'">
                    {{ dayModal.summary.net_qty > 0 ? '+' : '' }}{{ dayModal.summary.net_qty }} 件
                  </strong>
                </span>
              </div>
            </div>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                @click="exportLogs(dayModal.day, dayModal.day)"
              >
                <Download class="w-3.5 h-3.5" />
                导出当日
              </button>
              <button
                type="button"
                class="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 cursor-pointer"
                @click="dayModal.open = false"
              >
                <X class="w-5 h-5" />
              </button>
            </div>
          </div>

          <!-- Filter pills -->
          <div class="px-5 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
            <div class="inline-flex rounded-lg bg-white border border-slate-200 p-0.5 text-xs">
              <button
                v-for="tab in [
                  { id: 'all', label: `全部 (${dayModal.logs.length})` },
                  { id: 'in', label: '仅看入库' },
                  { id: 'out', label: '仅看出库' },
                ]"
                :key="tab.id"
                type="button"
                class="px-3 py-1 rounded-md font-medium transition cursor-pointer"
                :class="dayModal.filter === tab.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'"
                @click="dayModal.filter = tab.id"
              >
                {{ tab.label }}
              </button>
            </div>
          </div>

          <!-- Logs Body -->
          <div class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-2.5">
            <div v-if="dayModal.error" class="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs border border-rose-200">
              {{ dayModal.error }}
            </div>
            <div v-if="dayModal.loading" class="py-10 text-center text-sm text-slate-400">
              正在加载当日明细...
            </div>
            <div v-else-if="filteredDayLogs.length === 0" class="py-10 text-center text-sm text-slate-400">
              当日无符合条件的记录
            </div>
            <div
              v-else
              v-for="log in filteredDayLogs"
              :key="log.id"
              class="rounded-xl border border-slate-200/80 p-3.5 flex items-start justify-between gap-3 bg-white"
            >
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span
                    class="px-2 py-0.5 rounded-md text-xs font-semibold"
                    :class="TYPE_BADGES[log.action_type]?.cls || 'bg-slate-100 text-slate-600'"
                  >
                    {{ TYPE_BADGES[log.action_type]?.label || log.action_type }}
                  </span>
                  <span class="text-sm font-semibold text-slate-900">{{ log.item_name }}</span>
                  <span v-if="log.item_spec" class="text-xs text-slate-400">{{ log.item_spec }}</span>
                </div>
                <div class="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>时间：{{ log.created_at.slice(11, 19) }}</span>
                  <span>操作人：<strong>{{ log.operator_name }}</strong></span>
                  <span>原因：{{ log.reason || '-' }}</span>
                </div>
                <div v-if="log.note" class="text-xs text-slate-600 mt-1 bg-slate-50 px-2 py-1 rounded inline-block">
                  备注：{{ log.note }}
                </div>
              </div>
              <div class="text-right shrink-0">
                <div
                  class="text-base font-bold"
                  :class="log.delta > 0 ? 'text-emerald-600' : 'text-amber-600'"
                >
                  {{ log.delta > 0 ? '+' : '' }}{{ log.delta }} 件
                </div>
                <div class="text-xs text-slate-500 mt-0.5">
                  {{ log.before_stock }} → <strong>{{ log.after_stock }}</strong> 件
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
