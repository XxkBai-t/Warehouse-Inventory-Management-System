<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { Calendar, ChevronDown, ChevronUp, Download, RotateCcw, Search, X } from 'lucide-vue-next';
import { api } from '../api/index.js';
import { useAuth } from '../stores/auth.js';
import ConfirmModal from '../components/ConfirmModal.vue';

const props = defineProps({
  initialQuery: { type: String, default: '' },
});

const { isAdmin } = useAuth();

const PAGE_SIZE = 50;

const logs = ref([]);
const logsTotal = ref(0);
const logsLoading = ref(false);
const loadingMore = ref(false);
const userOptions = ref([]);

const logFilter = ref({ q: props.initialQuery || '', actionType: '', userId: '', startDate: '', endDate: '' });
const appliedFilter = ref({ q: '', actionType: '', userId: '', startDate: '', endDate: '' });
const filterSummary = ref({ effective_count: 0, total_in: 0, total_out: 0, net_change: 0 });
const itemBreakdown = ref([]);
const showBreakdown = ref(true);

const revertTarget = ref(null);
const revertNote = ref('');
const revertError = ref('');
const reverting = ref(false);

let searchTimer = null;
let fetchSeq = 0;

function isFilterNonEmpty(f) {
  return Boolean(
    (f.q && f.q.trim()) ||
      f.actionType ||
      f.userId ||
      f.startDate ||
      f.endDate
  );
}

const hasActiveFilter = computed(() => isFilterNonEmpty(logFilter.value));
const hasAppliedFilter = computed(() => isFilterNonEmpty(appliedFilter.value));
const hasMore = computed(() => logs.value.length < logsTotal.value);

function resetFilters() {
  clearTimeout(searchTimer);
  logFilter.value = { q: '', actionType: '', userId: '', startDate: '', endDate: '' };
  fetchLogs(false);
}

function filterByNote(noteText) {
  const clean = String(noteText || '').trim();
  if (!clean) return;
  clearTimeout(searchTimer);
  logFilter.value.q = clean;
  fetchLogs(false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

watch(
  () => props.initialQuery,
  (val) => {
    clearTimeout(searchTimer);
    logFilter.value.q = val || '';
    fetchLogs(false);
  }
);

watch(
  () => logFilter.value.q,
  (val) => {
    clearTimeout(searchTimer);
    if (!val.trim() && appliedFilter.value.q) {
      fetchLogs(false);
      return;
    }
    searchTimer = setTimeout(() => fetchLogs(false), 260);
  }
);

const TYPE_BADGES = {
  in: { label: '入库', cls: 'bg-emerald-100 text-emerald-700' },
  out: { label: '出库', cls: 'bg-amber-100 text-amber-800' },
  adjust: { label: '盘点', cls: 'bg-blue-100 text-blue-700' },
  revert: { label: '冲销', cls: 'bg-rose-100 text-rose-700' },
};

async function fetchLogs(append = false) {
  clearTimeout(searchTimer);
  const snapshot = {
    q: logFilter.value.q.trim(),
    actionType: logFilter.value.actionType,
    userId: logFilter.value.userId,
    startDate: logFilter.value.startDate,
    endDate: logFilter.value.endDate,
  };
  const seq = ++fetchSeq;
  const offset = append ? logs.value.length : 0;
  const needSummary = !append && isFilterNonEmpty(snapshot);

  if (append) {
    loadingMore.value = true;
  } else {
    logsLoading.value = true;
  }

  try {
    const res = await api.getLogs({
      ...snapshot,
      limit: PAGE_SIZE,
      offset,
      withSummary: needSummary ? '1' : '',
    });
    if (seq !== fetchSeq) return;

    if (append) {
      logs.value = [...logs.value, ...(res.logs || [])];
    } else {
      logs.value = res.logs || [];
      appliedFilter.value = snapshot;
      if (needSummary) {
        filterSummary.value = res.summary || { effective_count: 0, total_in: 0, total_out: 0, net_change: 0 };
        itemBreakdown.value = res.itemBreakdown || [];
        showBreakdown.value = (res.itemBreakdown || []).length <= 6;
      } else {
        filterSummary.value = { effective_count: 0, total_in: 0, total_out: 0, net_change: 0 };
        itemBreakdown.value = [];
      }
    }
    logsTotal.value = res.total || 0;
  } finally {
    if (seq === fetchSeq) {
      logsLoading.value = false;
      loadingMore.value = false;
    }
  }
}

function loadMoreLogs() {
  if (loadingMore.value || !hasMore.value) return;
  fetchLogs(true);
}

function exportFilteredLogs() {
  const f = appliedFilter.value;
  window.open(
    api.exportExcelUrl('logs', {
      q: f.q,
      actionType: f.actionType,
      userId: f.userId,
      startDate: f.startDate,
      endDate: f.endDate,
      excludeReverted: '1',
      withSummary: '1',
    }),
    '_blank'
  );
}

async function fetchUserOptions() {
  try {
    const res = await api.getUserOptions();
    userOptions.value = res.users || [];
  } catch {
    // ignore
  }
}

onMounted(async () => {
  await Promise.all([fetchUserOptions(), fetchLogs(false)]);
});

function openRevert(log) {
  revertTarget.value = log;
  revertNote.value = '';
  revertError.value = '';
}

async function confirmRevert() {
  if (!revertTarget.value) return;
  reverting.value = true;
  revertError.value = '';
  try {
    await api.revertLog(revertTarget.value.id, revertNote.value);
    revertTarget.value = null;
    await fetchLogs(false);
  } catch (err) {
    revertError.value = err.message || '冲销失败';
  } finally {
    reverting.value = false;
  }
}
</script>

<template>
  <div class="space-y-4">
    <div>
      <h2 class="text-lg sm:text-xl font-bold text-slate-900">操作日志</h2>
      <p class="text-xs text-slate-500 mt-0.5">完整记录每一笔入库、出库、盘点与冲销流水，支持按客户备注筛选与导出对账单</p>
    </div>

    <!-- Filters -->
    <div class="bg-white rounded-2xl border border-slate-200/80 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
      <div class="relative lg:col-span-3">
        <Search class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          v-model="logFilter.q"
          type="text"
          placeholder="搜客户备注 / 货品 / 规格 / 批次"
          class="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 outline-none"
          @keyup.enter="fetchLogs(false)"
        />
        <button
          v-if="logFilter.q"
          type="button"
          class="p-0.5 rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
          title="清除关键词"
          @click="logFilter.q = ''; fetchLogs(false)"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
      <select
        v-model="logFilter.actionType"
        class="px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-slate-50 outline-none lg:col-span-2"
        @change="fetchLogs(false)"
      >
        <option value="">全部操作类型</option>
        <option value="in">入库</option>
        <option value="out">出库</option>
        <option value="adjust">盘点</option>
        <option value="revert">冲销</option>
      </select>
      <select
        v-model="logFilter.userId"
        class="px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-slate-50 outline-none lg:col-span-2"
        @change="fetchLogs(false)"
      >
        <option value="">全部操作人</option>
        <option v-for="u in userOptions" :key="u.id" :value="u.id">{{ u.name }}</option>
      </select>
      <label class="relative flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus-within:bg-white focus-within:border-blue-500 cursor-pointer lg:col-span-2">
        <Calendar class="w-4 h-4 text-slate-400 shrink-0" />
        <span class="text-xs text-slate-500 shrink-0">开始<span class="lg:hidden">日期</span></span>
        <div class="relative flex-1 min-w-0">
          <span
            v-if="!logFilter.startDate"
            class="pointer-events-none absolute inset-0 flex items-center text-xs sm:text-sm text-slate-400"
          >
            请选择
          </span>
          <input
            v-model="logFilter.startDate"
            type="date"
            class="w-full text-xs sm:text-sm bg-transparent outline-none cursor-pointer"
            :class="logFilter.startDate ? 'text-slate-800' : 'text-transparent'"
            @change="fetchLogs(false)"
          />
        </div>
        <button
          v-if="logFilter.startDate"
          type="button"
          class="p-0.5 rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-600 shrink-0 cursor-pointer"
          title="清除开始日期"
          @click.prevent="logFilter.startDate = ''; fetchLogs(false)"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </label>
      <div class="flex gap-2 sm:col-span-2 lg:col-span-3">
        <label class="relative flex-1 min-w-0 flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus-within:bg-white focus-within:border-blue-500 cursor-pointer">
          <Calendar class="w-4 h-4 text-slate-400 shrink-0" />
          <span class="text-xs text-slate-500 shrink-0">结束<span class="lg:hidden">日期</span></span>
          <div class="relative flex-1 min-w-0">
            <span
              v-if="!logFilter.endDate"
              class="pointer-events-none absolute inset-0 flex items-center text-xs sm:text-sm text-slate-400"
            >
              请选择
            </span>
            <input
              v-model="logFilter.endDate"
              type="date"
              class="w-full text-xs sm:text-sm bg-transparent outline-none cursor-pointer"
              :class="logFilter.endDate ? 'text-slate-800' : 'text-transparent'"
              @change="fetchLogs(false)"
            />
          </div>
          <button
            v-if="logFilter.endDate"
            type="button"
            class="p-0.5 rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-600 shrink-0 cursor-pointer"
            title="清除结束日期"
            @click.prevent="logFilter.endDate = ''; fetchLogs(false)"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </label>
        <button
          type="button"
          class="px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-medium hover:bg-slate-700 cursor-pointer shrink-0"
          @click="fetchLogs(false)"
        >
          筛选
        </button>
      </div>
    </div>

    <!-- Filtered Customer / Reconciliation Summary Card -->
    <div
      v-if="hasAppliedFilter && !logsLoading"
      class="bg-white rounded-2xl border border-blue-200/90 shadow-2xs overflow-hidden"
    >
      <div class="px-4 py-3 bg-blue-50/70 border-b border-blue-100 flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="text-xs sm:text-sm font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
            <span v-if="appliedFilter.q">「<span class="text-blue-700">{{ appliedFilter.q }}</span>」筛选汇总</span>
            <span v-else>当前筛选汇总</span>
            <span class="text-xs font-normal text-slate-500">（有效 {{ filterSummary.effective_count }} 笔，不含已冲销）</span>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button
            v-if="filterSummary.effective_count > 0"
            type="button"
            class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition cursor-pointer"
            @click="exportFilteredLogs"
          >
            <Download class="w-3.5 h-3.5" />
            导出对账单
          </button>
          <button
            type="button"
            class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            @click="resetFilters"
          >
            重置
          </button>
        </div>
      </div>

      <!-- 3-Column KPI Strip -->
      <div class="grid grid-cols-3 divide-x divide-slate-100 text-center py-2.5 px-2">
        <div>
          <div class="text-[11px] text-slate-400">出库 / 发货</div>
          <div class="text-sm sm:text-base font-bold text-amber-600 mt-0.5 tabular-nums">
            -{{ filterSummary.total_out }} <span class="text-[11px] font-normal text-slate-400">件</span>
          </div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">入库 / 退货</div>
          <div class="text-sm sm:text-base font-bold text-emerald-600 mt-0.5 tabular-nums">
            +{{ filterSummary.total_in }} <span class="text-[11px] font-normal text-slate-400">件</span>
          </div>
        </div>
        <div>
          <div class="text-[11px] text-slate-400">净变动</div>
          <div
            class="text-sm sm:text-base font-bold mt-0.5 tabular-nums"
            :class="filterSummary.net_change >= 0 ? 'text-blue-600' : 'text-slate-800'"
          >
            {{ filterSummary.net_change > 0 ? '+' : '' }}{{ filterSummary.net_change }}
            <span class="text-[11px] font-normal text-slate-400">件</span>
          </div>
        </div>
      </div>

      <!-- Collapsible Per-Item Breakdown -->
      <div v-if="itemBreakdown.length > 0" class="border-t border-slate-100">
        <button
          type="button"
          class="w-full px-4 py-2 bg-slate-50/70 hover:bg-slate-100/70 flex items-center justify-between text-xs text-slate-600 transition cursor-pointer"
          @click="showBreakdown = !showBreakdown"
        >
          <span class="font-medium">按货品规格分类小计（共 {{ itemBreakdown.length }} 项）</span>
          <span class="inline-flex items-center gap-0.5 text-blue-600">
            {{ showBreakdown ? '收起' : '展开明细' }}
            <ChevronUp v-if="showBreakdown" class="w-3.5 h-3.5" />
            <ChevronDown v-else class="w-3.5 h-3.5" />
          </span>
        </button>

        <div v-if="showBreakdown" class="divide-y divide-slate-100 max-h-56 overflow-y-auto px-4">
          <div
            v-for="item in itemBreakdown"
            :key="item.item_id"
            class="py-2 flex items-center justify-between gap-2 text-xs"
          >
            <div class="min-w-0">
              <span class="font-semibold text-slate-800">{{ item.item_name }}</span>
              <span v-if="item.item_spec" class="text-slate-400 ml-1.5">{{ item.item_spec }}</span>
            </div>
            <div class="flex items-center gap-2.5 shrink-0 tabular-nums">
              <span v-if="item.out_qty > 0" class="text-amber-600 font-semibold">出 -{{ item.out_qty }} 件</span>
              <span v-if="item.in_qty > 0" class="text-emerald-600 font-semibold">入 +{{ item.in_qty }} 件</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="flex items-center justify-between gap-2 px-1">
      <div class="text-xs text-slate-400">
        共 {{ logsTotal }} 条操作记录（已显示 {{ logs.length }} 条）
      </div>
      <button
        v-if="hasActiveFilter && !hasAppliedFilter"
        type="button"
        class="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
        @click="resetFilters"
      >
        重置筛选
      </button>
    </div>

    <div v-if="logsLoading" class="py-10 text-center text-sm text-slate-400">正在加载日志...</div>
    <div
      v-else-if="logs.length === 0"
      class="py-12 text-center bg-white rounded-2xl border border-slate-200/80 text-sm text-slate-400"
    >
      暂无符合条件的操作日志
    </div>
    <div v-else class="space-y-2.5">
      <div
        v-for="log in logs"
        :key="log.id"
        class="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4"
        :class="log.reverted_by_id ? 'opacity-65' : ''"
      >
        <div class="flex items-start justify-between gap-3">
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
              <span
                v-if="log.reverted_by_id"
                class="text-[11px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600"
              >
                已冲销
              </span>
            </div>
            <div class="text-xs text-slate-500 mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              <span>操作人：<strong>{{ log.operator_name }}</strong></span>
              <span>原因：{{ log.reason || '-' }}</span>
              <span>时间：{{ log.created_at }}</span>
              <span v-if="log.batch_no" class="text-slate-400">批次：{{ log.batch_no }}</span>
            </div>
            <button
              v-if="log.note"
              type="button"
              class="text-xs text-slate-600 mt-1.5 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200/60 hover:border-blue-200 px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition cursor-pointer text-left max-w-full"
              title="点击查看该备注/客户的全部往来记录"
              @click="filterByNote(log.note)"
            >
              <span class="truncate">备注：{{ log.note }}</span>
            </button>
          </div>

          <div class="text-right shrink-0">
            <div
              class="text-base font-bold tabular-nums"
              :class="log.delta > 0 ? 'text-emerald-600' : 'text-amber-600'"
            >
              {{ log.delta > 0 ? '+' : '' }}{{ log.delta }} 件
            </div>
            <div class="text-xs text-slate-500 mt-0.5 tabular-nums">
              {{ log.before_stock }} → <strong>{{ log.after_stock }}</strong> 件
            </div>
            <button
              v-if="isAdmin && log.action_type !== 'revert' && !log.reverted_by_id"
              type="button"
              class="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-rose-600 bg-rose-50 hover:bg-rose-100 cursor-pointer"
              @click="openRevert(log)"
            >
              <RotateCcw class="w-3 h-3" />
              撤销冲销
            </button>
          </div>
        </div>
      </div>

      <!-- Pagination: Load More -->
      <div v-if="hasMore" class="pt-1">
        <button
          type="button"
          :disabled="loadingMore"
          class="w-full py-3 rounded-2xl bg-white border border-slate-200/90 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 active:scale-[0.99] disabled:opacity-50 transition cursor-pointer shadow-2xs"
          @click="loadMoreLogs"
        >
          {{ loadingMore ? '正在加载更多...' : `加载更多记录（已显示 ${logs.length} / 共 ${logsTotal} 条）` }}
        </button>
      </div>
    </div>

    <!-- Revert Confirm Modal -->
    <ConfirmModal
      :open="!!revertTarget"
      title="确认撤销/冲销该条记录"
      confirm-text="确认冲销"
      confirm-class="bg-rose-600 hover:bg-rose-700 text-white"
      :loading="reverting"
      @cancel="revertTarget = null"
      @confirm="confirmRevert"
    >
      <div v-if="revertTarget" class="space-y-3">
        <div v-if="revertError" class="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs border border-rose-200">
          {{ revertError }}
        </div>
        <p class="text-slate-600">
          系统不会删除原历史流水，而是自动生成一条反向红冲记录，并将库存恢复对应件数：
        </p>
        <div class="bg-slate-50 rounded-xl p-3 text-xs space-y-1">
          <div>
            货品：<strong>{{ revertTarget.item_name }}</strong>
            <span v-if="revertTarget.item_spec" class="text-slate-500 ml-1">（{{ revertTarget.item_spec }}）</span>
          </div>
          <div>原变动：<strong>{{ revertTarget.delta > 0 ? '+' : '' }}{{ revertTarget.delta }} 件</strong></div>
          <div>冲销后预计变动：<strong class="text-rose-600">{{ -revertTarget.delta > 0 ? '+' : '' }}{{ -revertTarget.delta }} 件</strong></div>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">冲销原因（选填）</label>
          <input
            v-model="revertNote"
            type="text"
            placeholder="例如：数量录错、重复入库"
            class="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 outline-none focus:border-blue-500"
          />
        </div>
      </div>
    </ConfirmModal>
  </div>
</template>
