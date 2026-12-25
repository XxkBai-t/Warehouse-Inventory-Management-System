<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import {
  Search,
  Plus,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Archive,
  RotateCcw,
  Trash2,
  ChevronDown,
  ChevronUp,
  Package,
} from 'lucide-vue-next';
import { api } from '../api/index.js';
import { useAuth } from '../stores/auth.js';
import QuickStockModal from '../components/QuickStockModal.vue';
import ItemFormModal from '../components/ItemFormModal.vue';
import ConfirmModal from '../components/ConfirmModal.vue';

const { isAdmin, canOperate } = useAuth();

const items = ref([]);
const disabledItems = ref([]);
const showDisabledList = ref(true);
const summary = ref({ total_items: 0, total_stock: 0, low_stock_count: 0 });
const loading = ref(false);
const error = ref('');

// Filters
const q = ref('');
const appliedQuery = ref('');

// Modals
const quickModal = ref({ open: false, item: null, mode: 'in' });
const itemForm = ref({ open: false, item: null });
const actionModal = ref({ open: false, type: '', item: null, loading: false, error: '' });
const previewImage = ref('');

let searchTimer = null;
let fetchSeq = 0;

const filteredSummary = computed(() => {
  let totalStock = 0;
  let lowCount = 0;
  for (const it of items.value) {
    totalStock += it.stock;
    if (!it.is_archived && it.stock < it.min_stock) lowCount += 1;
  }
  return {
    count: items.value.length,
    totalStock,
    lowCount,
  };
});

function clearFilters() {
  q.value = '';
}

async function fetchItems(queryOverride) {
  const reqQuery = (typeof queryOverride === 'string' ? queryOverride : q.value).trim();
  const seq = ++fetchSeq;
  loading.value = true;
  error.value = '';
  try {
    const reqs = [
      api.getItems({
        q: reqQuery,
        archived: '0',
      }),
    ];
    if (canOperate.value) {
      reqs.push(api.getItems({ q: reqQuery, archived: '1' }));
    }
    const [activeRes, disabledRes] = await Promise.all(reqs);
    // Ignore stale responses from earlier keystrokes
    if (seq !== fetchSeq) return;
    items.value = activeRes.items || [];
    summary.value = activeRes.summary || { total_items: 0, total_stock: 0, low_stock_count: 0 };
    disabledItems.value = disabledRes?.items || [];
    appliedQuery.value = reqQuery;
  } catch (err) {
    if (seq !== fetchSeq) return;
    error.value = err.message || '加载库存失败';
  } finally {
    if (seq === fetchSeq) {
      loading.value = false;
    }
  }
}

watch(q, (val) => {
  clearTimeout(searchTimer);
  if (!val.trim()) {
    fetchItems('');
    return;
  }
  searchTimer = setTimeout(() => fetchItems(), 220);
});

onMounted(() => {
  fetchItems();
});

function openQuick(item, mode) {
  quickModal.value = { open: true, item, mode };
}

function openCreate() {
  itemForm.value = { open: true, item: null };
}

function openEdit(item) {
  itemForm.value = { open: true, item };
}

function formatItemLabel(item) {
  if (!item) return '';
  return item.spec ? `${item.name}（${item.spec}）` : item.name;
}

function disableItem(item) {
  actionModal.value = { open: true, type: 'disable', item, loading: false, error: '' };
}

function restoreItem(item) {
  actionModal.value = { open: true, type: 'restore', item, loading: false, error: '' };
}

function deleteItem(item) {
  actionModal.value = { open: true, type: 'delete', item, loading: false, error: '' };
}

const actionModalMeta = computed(() => {
  const { type } = actionModal.value;
  if (type === 'disable') {
    return {
      title: '确认停用货品',
      confirmText: '确认停用',
      confirmClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    };
  }
  if (type === 'restore') {
    return {
      title: '确认恢复启用',
      confirmText: '恢复启用',
      confirmClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    };
  }
  return {
    title: '确认彻底删除货品',
    confirmText: '彻底删除',
    confirmClass: 'bg-rose-600 hover:bg-rose-700 text-white',
  };
});

async function confirmItemAction() {
  const { type, item } = actionModal.value;
  if (!item) return;
  actionModal.value.loading = true;
  actionModal.value.error = '';
  try {
    if (type === 'disable') {
      await api.archiveItem(item.id, true);
    } else if (type === 'restore') {
      await api.archiveItem(item.id, false);
    } else if (type === 'delete') {
      await api.deleteItem(item.id);
    }
    actionModal.value.open = false;
    await fetchItems();
  } catch (err) {
    actionModal.value.error = err.message || '操作失败';
  } finally {
    actionModal.value.loading = false;
  }
}
</script>

<template>
  <div class="space-y-4">
    <!-- Top Header & Summary -->
    <div class="flex items-center justify-between gap-3">
      <div>
        <h2 class="text-lg sm:text-xl font-bold text-slate-900">实时库存</h2>
        <p class="text-xs text-slate-500 mt-0.5">
          共 {{ summary.total_items }} 种货品 · 总库存 {{ summary.total_stock }} 件
        </p>
      </div>
      <button
        v-if="canOperate"
        type="button"
        class="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm shadow-blue-600/20 active:scale-[0.98] cursor-pointer shrink-0"
        @click="openCreate"
      >
        <Plus class="w-4 h-4" />
        <span>新增货品</span>
      </button>
    </div>

    <!-- Search -->
    <div class="relative">
      <Search class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
      <input
        v-model="q"
        type="search"
        placeholder="搜索货品名称或规格..."
        class="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
      />
    </div>

    <!-- Live Search Summary Banner (synced strictly with appliedQuery) -->
    <div
      v-if="appliedQuery && appliedQuery === q.trim() && !loading"
      class="px-4 py-2.5 rounded-xl bg-blue-50/90 border border-blue-200/80 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
    >
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
        <span>
          搜索「<strong class="text-blue-700">{{ appliedQuery }}</strong>」
        </span>
        <span>
          匹配 <strong class="text-slate-900">{{ filteredSummary.count }}</strong> 项
        </span>
        <span>
          合计库存 <strong class="text-blue-700 text-sm sm:text-base">{{ filteredSummary.totalStock }}</strong> 件
        </span>
        <span v-if="filteredSummary.lowCount > 0" class="text-rose-600 font-medium">
          （含 {{ filteredSummary.lowCount }} 项低库存）
        </span>
      </div>
      <button
        type="button"
        class="text-xs font-medium text-blue-600 hover:text-blue-800 underline underline-offset-2 cursor-pointer shrink-0"
        @click="clearFilters"
      >
        清空搜索
      </button>
    </div>

    <div v-if="error" class="p-3.5 rounded-xl bg-rose-50 text-rose-700 text-sm border border-rose-200">
      {{ error }}
    </div>

    <!-- Empty / Loading -->
    <div v-if="loading && items.length === 0 && disabledItems.length === 0" class="py-12 text-center text-sm text-slate-400">
      正在加载库存数据...
    </div>
    <div
      v-else-if="items.length === 0 && (!canOperate || disabledItems.length === 0)"
      class="py-14 text-center bg-white rounded-2xl border border-slate-200/80 text-slate-400"
    >
      <Package class="w-10 h-10 mx-auto mb-2 text-slate-300" />
      <p class="text-sm">没有找到符合条件的货品</p>
    </div>

    <!-- Mobile Card List (default < lg) -->
    <div v-if="items.length > 0" class="grid grid-cols-1 md:grid-cols-2 lg:hidden gap-3">
      <div
        v-for="item in items"
        :key="item.id"
        class="bg-white rounded-2xl p-3.5 border transition shadow-2xs"
        :class="
          !item.is_archived && item.stock < item.min_stock
            ? 'border-rose-300 ring-1 ring-rose-100'
            : 'border-slate-200/80'
        "
      >
        <div class="flex gap-3">
          <!-- Thumbnail -->
          <div
            class="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200/60 overflow-hidden shrink-0 flex items-center justify-center"
            :class="item.image_url ? 'cursor-pointer' : ''"
            @click="item.image_url && (previewImage = item.image_url)"
          >
            <img v-if="item.image_url" :src="item.image_url" :alt="item.name" class="w-full h-full object-cover" />
            <Package v-else class="w-7 h-7 text-slate-300" />
          </div>

          <div class="flex-1 min-w-0">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <h3 class="text-sm font-semibold text-slate-900 truncate">{{ item.name }}</h3>
                <div v-if="item.spec" class="text-xs text-slate-400 truncate mt-0.5">{{ item.spec }}</div>
              </div>
              <div class="text-right shrink-0">
                <div
                  class="text-lg font-bold leading-none"
                  :class="!item.is_archived && item.stock < item.min_stock ? 'text-rose-600' : 'text-slate-900'"
                >
                  {{ item.stock }}
                  <span class="text-xs font-normal text-slate-500">件</span>
                </div>
                <span
                  v-if="!item.is_archived && item.stock < item.min_stock"
                  class="inline-block mt-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700"
                >
                  低于预警({{ item.min_stock }})
                </span>
                <span v-else class="inline-block mt-1 text-[11px] text-slate-400">
                  预警 {{ item.min_stock }} 件
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Card Actions -->
        <div
          v-if="canOperate"
          class="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2"
        >
          <div v-if="!item.is_archived" class="flex gap-2 flex-1">
            <button
              type="button"
              class="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 active:scale-[0.98] cursor-pointer"
              @click="openQuick(item, 'in')"
            >
              <ArrowDownToLine class="w-3.5 h-3.5" />
              入库
            </button>
            <button
              type="button"
              class="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl text-xs font-semibold bg-amber-50 text-amber-800 hover:bg-amber-100 active:scale-[0.98] cursor-pointer"
              @click="openQuick(item, 'out')"
            >
              <ArrowUpFromLine class="w-3.5 h-3.5" />
              出库
            </button>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              v-if="!item.is_archived"
              type="button"
              class="px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200/80 active:scale-[0.98] cursor-pointer"
              @click="openEdit(item)"
            >
              编辑
            </button>
            <button
              v-if="canOperate"
              type="button"
              class="px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600 active:scale-[0.98] cursor-pointer"
              @click="disableItem(item)"
            >
              停用
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Desktop Wide Table (lg+) -->
    <div
      v-if="items.length > 0"
      class="hidden lg:block bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs"
    >
      <table class="w-full text-sm text-left">
        <thead class="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200/80">
          <tr>
            <th class="py-3 px-4 font-medium">货品</th>
            <th class="py-3 px-4 font-medium">规格 / 型号</th>
            <th class="py-3 px-4 font-medium text-right">当前库存</th>
            <th class="py-3 px-4 font-medium text-right">预警阈值</th>
            <th class="py-3 px-4 font-medium">状态</th>
            <th v-if="canOperate" class="py-3 px-4 font-medium text-right">操作</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr
            v-for="item in items"
            :key="item.id"
            class="hover:bg-slate-50/80 transition"
            :class="!item.is_archived && item.stock < item.min_stock ? 'bg-rose-50/40' : ''"
          >
            <td class="py-3 px-4">
              <div class="flex items-center gap-3">
                <div
                  class="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200/60 overflow-hidden shrink-0 flex items-center justify-center"
                  :class="item.image_url ? 'cursor-pointer' : ''"
                  @click="item.image_url && (previewImage = item.image_url)"
                >
                  <img v-if="item.image_url" :src="item.image_url" :alt="item.name" class="w-full h-full object-cover" />
                  <Package v-else class="w-5 h-5 text-slate-300" />
                </div>
                <span class="font-semibold text-slate-900">{{ item.name }}</span>
              </div>
            </td>
            <td class="py-3 px-4 text-slate-500">{{ item.spec || '-' }}</td>
            <td class="py-3 px-4 text-right font-bold" :class="!item.is_archived && item.stock < item.min_stock ? 'text-rose-600' : 'text-slate-900'">
              {{ item.stock }} 件
            </td>
            <td class="py-3 px-4 text-right text-slate-500">{{ item.min_stock }} 件</td>
            <td class="py-3 px-4">
              <span
                v-if="item.is_archived"
                class="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-slate-200 text-slate-600"
              >
                已归档
              </span>
              <span
                v-else-if="item.stock < item.min_stock"
                class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700"
              >
                <AlertTriangle class="w-3 h-3" />
                低库存
              </span>
              <span
                v-else
                class="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700"
              >
                正常
              </span>
            </td>
            <td v-if="canOperate" class="py-3 px-4 text-right">
              <div class="inline-flex items-center gap-1.5">
                <template v-if="!item.is_archived">
                  <button
                    type="button"
                    class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    @click="openQuick(item, 'in')"
                  >
                    入库
                  </button>
                  <button
                    type="button"
                    class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer"
                    @click="openQuick(item, 'out')"
                  >
                    出库
                  </button>
                  <button
                    type="button"
                    class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200/80 cursor-pointer"
                    @click="openEdit(item)"
                  >
                    编辑
                  </button>
                </template>
                <button
                  v-if="canOperate"
                  type="button"
                  class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                  @click="disableItem(item)"
                >
                  停用
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Disabled Items Section (Admin & Operator, directly below active inventory) -->
    <div v-if="canOperate && disabledItems.length > 0" class="pt-4 space-y-3">
      <button
        type="button"
        class="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-100/90 hover:bg-slate-200/70 text-slate-600 transition cursor-pointer"
        @click="showDisabledList = !showDisabledList"
      >
        <div class="flex items-center gap-2 text-sm font-semibold">
          <Archive class="w-4 h-4 text-slate-500" />
          <span>停用货品</span>
          <span class="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
            {{ disabledItems.length }}
          </span>
        </div>
        <div class="flex items-center gap-1 text-xs text-slate-500">
          <span>{{ showDisabledList ? '收起' : '展开' }}</span>
          <ChevronUp v-if="showDisabledList" class="w-4 h-4" />
          <ChevronDown v-else class="w-4 h-4" />
        </div>
      </button>

      <div
        v-if="showDisabledList"
        class="bg-white/80 rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden"
      >
        <div
          v-for="item in disabledItems"
          :key="item.id"
          class="p-3.5 sm:px-4 flex items-center justify-between gap-3"
        >
          <div class="flex items-center gap-3 min-w-0 opacity-75">
            <div
              class="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200/60 overflow-hidden shrink-0 flex items-center justify-center"
              :class="item.image_url ? 'cursor-pointer' : ''"
              @click="item.image_url && (previewImage = item.image_url)"
            >
              <img v-if="item.image_url" :src="item.image_url" :alt="item.name" class="w-full h-full object-cover grayscale-[40%]" />
              <Package v-else class="w-5 h-5 text-slate-300" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="text-sm font-semibold text-slate-700 truncate">{{ item.name }}</span>
                <span class="text-[11px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 shrink-0">已停用</span>
              </div>
              <div class="text-xs text-slate-500 mt-0.5">
                <span v-if="item.spec">{{ item.spec }} · </span>
                剩余库存 <strong>{{ item.stock }} 件</strong>
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
              @click="restoreItem(item)"
            >
              <RotateCcw class="w-3.5 h-3.5" />
              恢复启用
            </button>
            <button
              v-if="isAdmin"
              type="button"
              class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
              @click="deleteItem(item)"
            >
              <Trash2 class="w-3.5 h-3.5" />
              彻底删除
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Image Preview Lightbox -->
    <Teleport to="body">
      <div
        v-if="previewImage"
        class="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        @click="previewImage = ''"
      >
        <img :src="previewImage" alt="货品大图" class="max-w-full max-h-[85vh] rounded-xl shadow-2xl" />
      </div>
    </Teleport>

    <QuickStockModal
      :open="quickModal.open"
      :item="quickModal.item"
      :mode="quickModal.mode"
      @close="quickModal.open = false"
      @done="fetchItems"
    />

    <ItemFormModal
      :open="itemForm.open"
      :item="itemForm.item"
      @close="itemForm.open = false"
      @saved="fetchItems"
    />

    <!-- Item Disable / Restore / Delete Confirm Modal -->
    <ConfirmModal
      :open="actionModal.open"
      :title="actionModalMeta.title"
      :confirm-text="actionModalMeta.confirmText"
      :confirm-class="actionModalMeta.confirmClass"
      :loading="actionModal.loading"
      @cancel="actionModal.open = false"
      @confirm="confirmItemAction"
    >
      <div v-if="actionModal.item" class="space-y-3">
        <div
          v-if="actionModal.error"
          class="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs border border-rose-200"
        >
          {{ actionModal.error }}
        </div>

        <template v-if="actionModal.type === 'disable'">
          <p class="text-slate-700">
            确定停用货品 <strong>「{{ formatItemLabel(actionModal.item) }}」</strong> 吗？
          </p>
          <p class="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl leading-relaxed">
            停用后将移至本页下方的「停用货品」区域，不再参与日常出入库，所有历史日志与统计数据均完整保留，随时可恢复启用。
          </p>
        </template>

        <template v-else-if="actionModal.type === 'restore'">
          <p class="text-slate-700">
            确定恢复启用 <strong>「{{ formatItemLabel(actionModal.item) }}」</strong> 吗？
          </p>
          <p class="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl">
            恢复后将重新出现在上方正常实时库存列表中（当前剩余库存：{{ actionModal.item.stock }} 件）。
          </p>
        </template>

        <template v-else-if="actionModal.type === 'delete'">
          <p class="text-slate-800">
            确定要彻底删除 <strong>「{{ formatItemLabel(actionModal.item) }}」</strong> 吗？
          </p>
          <div class="text-xs text-rose-700 bg-rose-50 border border-rose-200/80 p-3 rounded-xl space-y-1.5 leading-relaxed">
            <div class="font-semibold">警告：此操作不可恢复！</div>
            <div>彻底删除将同时清除该货品的全部历史出入库、盘点与冲销记录，并同步影响对应日期的统计报表数据。</div>
            <div class="text-slate-600">如仅需暂停使用并保留历史账目，请点击取消并保持「停用」状态。</div>
          </div>
        </template>
      </div>
    </ConfirmModal>
  </div>
</template>
