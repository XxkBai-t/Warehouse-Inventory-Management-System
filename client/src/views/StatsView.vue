<script setup>
import { ref, computed, onMounted, watch, nextTick } from 'vue';
import {
  Download,
  TrendingUp,
  ArrowDownToLine,
  ArrowUpFromLine,
  Package,
  X,
  ChevronDown,
  ChevronRight,
  Layers,
  List,
  History,
} from 'lucide-vue-next';
import { api } from '../api/index.js';

const emit = defineEmits(['view-logs']);

const period = ref('week'); // 'day' | 'week' | 'month'
const startDate = ref('');
const endDate = ref('');
const loading = ref(false);
const error = ref('');
const chartScrollRef = ref(null);
const rankingMode = ref('grouped'); // 'grouped' | 'detail'
const expandedRankingGroups = ref({});

const data = ref({
  startDate: '',
  endDate: '',
  totals: { total_in: 0, total_out: 0, net_change: 0, operation_count: 0 },
  daily: [],
  ranking: [],
  groupedRanking: [],
  inventoryOverview: { active_items: 0, total_stock: 0, low_stock_count: 0 },
});

function toggleRankingGroup(name) {
  expandedRankingGroups.value = {
    ...expandedRankingGroups.value,
    [name]: !expandedRankingGroups.value[name],
  };
}

// Day drill-down modal state
const dayModal = ref({
  open: false,
  day: '',
  summary: null,
  logs: [],
  loading: false,
  filter: 'all', // 'all' | 'in' | 'out'
});

const TYPE_BADGES = {
  in: { label: '入库', cls: 'bg-emerald-100 text-emerald-700' },
  out: { label: '出库', cls: 'bg-amber-100 text-amber-800' },
  adjust: { label: '盘点', cls: 'bg-blue-100 text-blue-700' },
  revert: { label: '冲销', cls: 'bg-rose-100 text-rose-700' },
};

async function fetchStats(useCustomDates = false) {
  loading.value = true;
  error.value = '';
  try {
    const params = { period: period.value };
    if (useCustomDates && startDate.value && endDate.value) {
      params.startDate = startDate.value;
      params.endDate = endDate.value;
    }
    const res = await api.getStats(params);
    const groupedList = res.groupedRanking || [];
    data.value = {
      ...res,
      groupedRanking: groupedList,
    };
    const nextExpanded = {};
    for (const g of groupedList) {
      if (g.spec_count > 1) {
        nextExpanded[g.item_name] = true;
      }
    }
    expandedRankingGroups.value = nextExpanded;
    startDate.value = res.startDate;
    endDate.value = res.endDate;
    await nextTick();
    if (chartScrollRef.value) {
      chartScrollRef.value.scrollLeft = chartScrollRef.value.scrollWidth;
    }
  } catch (err) {
    error.value = err.message || '加载统计数据失败';
  } finally {
    loading.value = false;
  }
}

watch(period, () => {
  fetchStats(false);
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
    filter: 'all',
  };
  try {
    const res = await api.getLogs({ startDate: row.day, endDate: row.day, limit: 200, excludeReverted: '1' });
    dayModal.value.logs = res.logs || [];
  } catch (err) {
    alert(err.message || '获取当日明细失败');
  } finally {
    dayModal.value.loading = false;
  }
}

function exportInventory() {
  window.open(api.exportExcelUrl('inventory'), '_blank');
}

function exportLogs(from = startDate.value, to = endDate.value) {
  window.open(api.exportExcelUrl('logs', { startDate: from, endDate: to, excludeReverted: '1' }), '_blank');
}

function exportRanking() {
  window.open(api.exportExcelUrl('ranking', { startDate: startDate.value, endDate: endDate.value }), '_blank');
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

    <!-- Period Switcher + Custom Date -->
    <div class="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
          :class="period === p.id ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'"
          @click="period = p.id"
        >
          {{ p.label }}
        </button>
      </div>

      <div class="flex items-center gap-2 text-xs sm:text-sm">
        <input
          v-model="startDate"
          type="date"
          class="flex-1 sm:flex-none px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 outline-none focus:border-blue-500"
        />
        <span class="text-slate-400">至</span>
        <input
          v-model="endDate"
          type="date"
          class="flex-1 sm:flex-none px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 outline-none focus:border-blue-500"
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
          <p class="text-xs text-slate-400 mt-0.5">按日期从早到晚递增排列，点击任意日期柱子可查看当日明细</p>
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
      <div class="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h3 class="text-sm font-semibold text-slate-900">
            货品流转统计
            <span
              v-if="rankingMode === 'grouped' && data.groupedRanking && data.groupedRanking.length"
              class="text-xs font-normal text-slate-400 ml-1"
            >
              （共 {{ data.groupedRanking.length }} 类货品）
            </span>
            <span
              v-else-if="rankingMode === 'detail' && data.ranking && data.ranking.length"
              class="text-xs font-normal text-slate-400 ml-1"
            >
              （共 {{ data.ranking.length }} 项规格）
            </span>
          </h3>
          <p class="text-xs text-slate-400 mt-0.5">
            {{ rankingMode === 'grouped' ? '同名多规格自动合并统计，点击多规格货品可展开明细' : '按期间出入库总量排序（逐规格展示）' }}
          </p>
        </div>

        <div class="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          <div class="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition cursor-pointer"
              :class="rankingMode === 'grouped' ? 'bg-white text-blue-600 shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
              @click="rankingMode = 'grouped'"
            >
              <Layers class="w-3.5 h-3.5" />
              按货品汇总
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition cursor-pointer"
              :class="rankingMode === 'detail' ? 'bg-white text-blue-600 shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
              @click="rankingMode = 'detail'"
            >
              <List class="w-3.5 h-3.5" />
              按规格明细
            </button>
          </div>

          <button
            v-if="data.ranking && data.ranking.length"
            type="button"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 transition cursor-pointer shrink-0"
            title="导出包含「按货品汇总」和「按规格明细」两张工作表的 Excel"
            @click="exportRanking"
          >
            <Download class="w-3.5 h-3.5" />
            导出流转表
          </button>
        </div>
      </div>

      <div v-if="!data.ranking || data.ranking.length === 0" class="py-10 text-center text-sm text-slate-400">
        暂无货品变动数据
      </div>

      <!-- Grouped Mode -->
      <div v-else-if="rankingMode === 'grouped'" class="overflow-x-auto">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-50 text-xs text-slate-500 border-b border-slate-100">
            <tr>
              <th class="py-2.5 px-4 font-medium">#</th>
              <th class="py-2.5 px-4 font-medium">货品名称</th>
              <th class="py-2.5 px-4 font-medium text-right">期间入库</th>
              <th class="py-2.5 px-4 font-medium text-right">期间出库</th>
              <th class="py-2.5 px-4 font-medium text-right">当前总库存</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <template v-for="(g, idx) in data.groupedRanking" :key="g.item_name">
              <tr
                class="transition"
                :class="g.spec_count > 1 ? 'hover:bg-blue-50/40 cursor-pointer' : 'hover:bg-slate-50/70'"
                @click="g.spec_count > 1 && toggleRankingGroup(g.item_name)"
              >
                <td class="py-2.5 px-4 font-semibold text-slate-400 whitespace-nowrap">
                  <div class="inline-flex items-center gap-1">
                    <template v-if="g.spec_count > 1">
                      <ChevronDown v-if="expandedRankingGroups[g.item_name]" class="w-4 h-4 text-blue-600" />
                      <ChevronRight v-else class="w-4 h-4 text-slate-400" />
                    </template>
                    <span>{{ idx + 1 }}</span>
                  </div>
                </td>
                <td class="py-2.5 px-4">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="font-semibold text-slate-900">{{ g.item_name }}</span>
                    <span
                      v-if="g.spec_count > 1"
                      class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700"
                    >
                      共 {{ g.spec_count }} 个规格
                    </span>
                    <button
                      type="button"
                      class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] text-slate-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                      title="查看该货品全部操作日志"
                      @click.stop="emit('view-logs', g.item_name)"
                    >
                      <History class="w-3 h-3" />
                      <span>日志</span>
                    </button>
                  </div>
                  <div v-if="g.spec_count === 1 && g.specs[0]?.item_spec" class="text-xs text-slate-400 mt-0.5">
                    {{ g.specs[0].item_spec }}
                  </div>
                  <div v-else-if="g.spec_count > 1" class="text-[11px] text-slate-400 mt-0.5">
                    本期 {{ g.moved_spec_count }} 个规格发生变动 · 点击{{ expandedRankingGroups[g.item_name] ? '收起' : '展开' }}明细
                  </div>
                </td>
                <td class="py-2.5 px-4 text-right font-medium text-emerald-600 whitespace-nowrap">+{{ g.in_qty }} 件</td>
                <td class="py-2.5 px-4 text-right font-medium text-amber-600 whitespace-nowrap">-{{ g.out_qty }} 件</td>
                <td class="py-2.5 px-4 text-right font-semibold text-slate-800 whitespace-nowrap">{{ g.current_stock }} 件</td>
              </tr>

              <!-- Expanded Spec Rows -->
              <template v-if="g.spec_count > 1 && expandedRankingGroups[g.item_name]">
                <tr
                  v-for="sp in g.specs"
                  :key="sp.item_id"
                  class="bg-slate-50/70 hover:bg-slate-100/60 text-xs"
                >
                  <td class="py-2 px-4"></td>
                  <td class="py-2 pl-6 pr-4">
                    <div class="border-l-2 border-blue-200 pl-2.5 font-medium text-slate-700">
                      {{ sp.item_spec || '默认规格' }}
                    </div>
                  </td>
                  <td class="py-2 px-4 text-right text-emerald-600 whitespace-nowrap">+{{ sp.in_qty }} 件</td>
                  <td class="py-2 px-4 text-right text-amber-600 whitespace-nowrap">-{{ sp.out_qty }} 件</td>
                  <td class="py-2 px-4 text-right text-slate-700 font-medium whitespace-nowrap">{{ sp.current_stock }} 件</td>
                </tr>
              </template>
            </template>
          </tbody>
        </table>
      </div>

      <!-- Detail Mode -->
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-50 text-xs text-slate-500 border-b border-slate-100">
            <tr>
              <th class="py-2.5 px-4 font-medium">#</th>
              <th class="py-2.5 px-4 font-medium">货品名称</th>
              <th class="py-2.5 px-4 font-medium text-right">入库</th>
              <th class="py-2.5 px-4 font-medium text-right">出库</th>
              <th class="py-2.5 px-4 font-medium text-right">当前库存</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="(r, idx) in data.ranking" :key="r.item_id" class="hover:bg-slate-50/70">
              <td class="py-2.5 px-4 font-semibold text-slate-400">{{ idx + 1 }}</td>
              <td class="py-2.5 px-4">
                <div class="font-medium text-slate-900">{{ r.item_name }}</div>
                <div v-if="r.item_spec" class="text-xs text-slate-400">{{ r.item_spec }}</div>
              </td>
              <td class="py-2.5 px-4 text-right font-medium text-emerald-600 whitespace-nowrap">+{{ r.in_qty }} 件</td>
              <td class="py-2.5 px-4 text-right font-medium text-amber-600 whitespace-nowrap">-{{ r.out_qty }} 件</td>
              <td class="py-2.5 px-4 text-right font-semibold text-slate-800 whitespace-nowrap">{{ r.current_stock }} 件</td>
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
              <h3 class="text-base font-bold text-slate-900">{{ dayModal.day }} 出入库明细</h3>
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
