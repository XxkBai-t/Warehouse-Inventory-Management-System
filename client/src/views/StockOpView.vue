<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  Search,
  Check,
  Package,
  Trash2,
} from 'lucide-vue-next';
import { api } from '../api/index.js';
import { useAuth } from '../stores/auth.js';
import ConfirmModal from '../components/ConfirmModal.vue';

const { isAdmin, canOperate } = useAuth();

const IN_REASONS = ['采购入库', '退货入库', '其他入库'];
const OUT_REASONS = ['销售出库', '内部领用', '报损出库', '其他出库'];

const mode = ref('in'); // 'in' | 'out' | 'adjust'
const reason = ref(IN_REASONS[0]);
const note = ref('');
const noteSuggestions = ref([]);
const q = ref('');

const items = ref([]);
const loading = ref(false);
const error = ref('');
const successMsg = ref('');

// Selected map: { [itemId]: number } -> quantity for in/out, or actual_stock for adjust
const selected = ref({});
const showConfirm = ref(false);
const submitting = ref(false);

const reasons = computed(() => (mode.value === 'in' ? IN_REASONS : OUT_REASONS));

const visibleSuggestions = computed(() => {
  if (mode.value === 'adjust') return [];
  const kw = note.value.trim().toLowerCase();
  const list = noteSuggestions.value || [];
  if (!kw) return list.slice(0, 10);
  return list.filter((s) => s.toLowerCase().includes(kw) && s !== note.value.trim()).slice(0, 10);
});

async function fetchNoteSuggestions() {
  if (mode.value === 'adjust') return;
  try {
    const res = await api.getNoteSuggestions(mode.value);
    noteSuggestions.value = res.suggestions || [];
  } catch {
    // ignore
  }
}

watch(mode, (val) => {
  selected.value = {};
  error.value = '';
  successMsg.value = '';
  if (val === 'in') reason.value = IN_REASONS[0];
  if (val === 'out') reason.value = OUT_REASONS[0];
  fetchNoteSuggestions();
});

async function fetchItems() {
  loading.value = true;
  try {
    const res = await api.getItems({ archived: '0' });
    items.value = res.items || [];
  } catch (err) {
    error.value = err.message || '加载货品失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  fetchItems();
  fetchNoteSuggestions();
});

const filteredItems = computed(() => {
  const kw = q.value.trim().toLowerCase();
  const list = !kw
    ? items.value
    : items.value.filter(
        (it) =>
          it.name.toLowerCase().includes(kw) ||
          (it.spec && it.spec.toLowerCase().includes(kw))
      );

  // Keep items with the same name adjacent, preserving first-seen group order
  const byName = new Map();
  for (const it of list) {
    let bucket = byName.get(it.name);
    if (!bucket) {
      bucket = [];
      byName.set(it.name, bucket);
    }
    bucket.push(it);
  }
  const result = [];
  for (const bucket of byName.values()) {
    bucket.sort(
      (a, b) =>
        (a.spec || '').localeCompare(b.spec || '', 'zh-CN', { numeric: true }) || a.id - b.id
    );
    result.push(...bucket);
  }
  return result;
});

const selectedList = computed(() => {
  return Object.entries(selected.value)
    .map(([id, val]) => {
      const item = items.value.find((i) => i.id === Number(id));
      if (!item) return null;
      return { item, value: Math.floor(Number(val) || 0) };
    })
    .filter(Boolean);
});

function toggleSelect(item) {
  if (selected.value[item.id] !== undefined) {
    const copy = { ...selected.value };
    delete copy[item.id];
    selected.value = copy;
  } else {
    selected.value = {
      ...selected.value,
      [item.id]: mode.value === 'adjust' ? item.stock : 1,
    };
  }
}

function updateValue(itemId, val) {
  selected.value = {
    ...selected.value,
    [itemId]: Math.max(mode.value === 'adjust' ? 0 : 1, Math.floor(Number(val) || 0)),
  };
}

function formatItemLabel(item) {
  return item.spec ? `${item.name}（${item.spec}）` : item.name;
}

function validateAndOpenConfirm() {
  error.value = '';
  successMsg.value = '';
  if (selectedList.value.length === 0) {
    error.value = '请先勾选至少一个货品';
    return;
  }

  if (mode.value === 'out') {
    for (const row of selectedList.value) {
      if (row.value <= 0) {
        error.value = `货品「${formatItemLabel(row.item)}」的出库数量必须大于 0`;
        return;
      }
      if (row.value > row.item.stock) {
        error.value = `货品「${formatItemLabel(row.item)}」库存不足：当前仅剩 ${row.item.stock} 件`;
        return;
      }
    }
  } else if (mode.value === 'in') {
    for (const row of selectedList.value) {
      if (row.value <= 0) {
        error.value = `货品「${formatItemLabel(row.item)}」的入库数量必须大于 0`;
        return;
      }
    }
  } else if (mode.value === 'adjust') {
    const hasDiff = selectedList.value.some((row) => row.value !== row.item.stock);
    if (!hasDiff) {
      error.value = '所选货品实盘数均与当前库存一致，无需提交盘点校准';
      return;
    }
  }

  showConfirm.value = true;
}

async function handleSubmit() {
  submitting.value = true;
  error.value = '';
  try {
    if (mode.value === 'adjust') {
      const res = await api.adjustStock({
        note: note.value,
        entries: selectedList.value.map((r) => ({ item_id: r.item.id, actual_stock: r.value })),
      });
      successMsg.value = `盘点校准成功（批次 ${res.batch_no}，共更新 ${res.logs.length} 种货品）`;
    } else {
      const res = await api.operateStock({
        action_type: mode.value,
        reason: reason.value,
        note: note.value,
        entries: selectedList.value.map((r) => ({ item_id: r.item.id, quantity: r.value })),
      });
      successMsg.value = `${mode.value === 'in' ? '批量入库' : '批量出库'}成功（批次 ${res.batch_no}，共 ${res.logs.length} 种货品）`;
    }
    selected.value = {};
    note.value = '';
    showConfirm.value = false;
    await Promise.all([fetchItems(), fetchNoteSuggestions()]);
  } catch (err) {
    error.value = err.message || '提交失败';
    showConfirm.value = false;
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="space-y-4">
    <div>
      <h2 class="text-lg sm:text-xl font-bold text-slate-900">出入库与盘点工作台</h2>
      <p class="text-xs text-slate-500 mt-0.5">支持勾选多个货品一次性批量操作，提交前提供二次确认</p>
    </div>

    <div
      v-if="!canOperate"
      class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 text-sm"
    >
      当前账号为<strong>只读人员</strong>，仅支持查看库存、报表和日志，不可执行出入库或盘点操作。
    </div>

    <template v-else>
      <!-- Mode Switcher -->
      <div class="grid gap-2" :class="isAdmin ? 'grid-cols-3' : 'grid-cols-2'">
        <button
          type="button"
          class="flex items-center justify-center gap-1.5 py-3 rounded-xl text-sm font-semibold border transition cursor-pointer"
          :class="
            mode === 'in'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          "
          @click="mode = 'in'"
        >
          <ArrowDownToLine class="w-4 h-4" />
          批量入库
        </button>
        <button
          type="button"
          class="flex items-center justify-center gap-1.5 py-3 rounded-xl text-sm font-semibold border transition cursor-pointer"
          :class="
            mode === 'out'
              ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          "
          @click="mode = 'out'"
        >
          <ArrowUpFromLine class="w-4 h-4" />
          批量出库
        </button>
        <button
          v-if="isAdmin"
          type="button"
          class="flex items-center justify-center gap-1.5 py-3 rounded-xl text-sm font-semibold border transition cursor-pointer"
          :class="
            mode === 'adjust'
              ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          "
          @click="mode = 'adjust'"
        >
          <ClipboardCheck class="w-4 h-4" />
          库存盘点
        </button>
      </div>

      <div v-if="successMsg" class="p-3.5 rounded-xl bg-emerald-50 text-emerald-800 text-sm border border-emerald-200">
        {{ successMsg }}
      </div>
      <div v-if="error" class="p-3.5 rounded-xl bg-rose-50 text-rose-700 text-sm border border-rose-200">
        {{ error }}
      </div>

      <!-- Reason & Note Card -->
      <div class="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
        <div v-if="mode !== 'adjust'">
          <label class="block text-xs font-medium text-slate-500 mb-2">
            {{ mode === 'in' ? '入库原因' : '出库原因' }}
          </label>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="r in reasons"
              :key="r"
              type="button"
              class="px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium border transition cursor-pointer"
              :class="
                reason === r
                  ? mode === 'in'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-500'
                    : 'bg-amber-50 text-amber-800 border-amber-500'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              "
              @click="reason = r"
            >
              {{ r }}
            </button>
          </div>
        </div>
        <div v-else class="text-xs text-blue-700 bg-blue-50 px-3 py-2 rounded-xl">
          盘点说明：勾选需要盘点的货品并填写<strong>实际盘点数量（件）</strong>，系统会自动计算差额并记录盘盈/盘亏日志。
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-500 mb-1.5">
            {{ mode === 'out' ? '客户 / 备注说明（选填）' : mode === 'in' ? '供应商 / 备注说明（选填）' : '备注说明（选填）' }}
          </label>
          <input
            v-model="note"
            type="text"
            :placeholder="
              mode === 'adjust'
                ? '例如：月底例行盘点'
                : mode === 'out'
                  ? '例如：客户名称（如：兰田烟花）、领用部门'
                  : '例如：供应商名称、采购单号'
            "
            class="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
          />
          <div
            v-if="visibleSuggestions.length > 0"
            class="mt-2 flex items-center gap-1.5 flex-wrap max-h-16 overflow-y-auto"
          >
            <span class="text-[11px] text-slate-400 shrink-0">快捷带入：</span>
            <button
              v-for="s in visibleSuggestions"
              :key="s"
              type="button"
              class="px-2 py-0.5 rounded-lg text-xs bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700 active:scale-[0.98] transition cursor-pointer max-w-[160px] truncate"
              @click="note = s"
            >
              {{ s }}
            </button>
          </div>
        </div>
      </div>

      <!-- Item Picker -->
      <div class="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div class="p-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <div class="relative flex-1">
            <Search class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              v-model="q"
              type="search"
              placeholder="搜索并勾选货品..."
              class="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 outline-none"
            />
          </div>
          <button
            v-if="selectedList.length > 0"
            type="button"
            class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
            @click="selected = {}"
          >
            <Trash2 class="w-3.5 h-3.5" />
            清空({{ selectedList.length }})
          </button>
        </div>

        <div v-if="loading" class="py-10 text-center text-sm text-slate-400">加载中...</div>
        <div v-else-if="filteredItems.length === 0" class="py-10 text-center text-sm text-slate-400">
          未找到匹配的货品
        </div>
        <div v-else class="divide-y divide-slate-100 max-h-[54vh] overflow-y-auto">
          <div
            v-for="item in filteredItems"
            :key="item.id"
            class="px-3.5 py-3 flex items-center gap-3 transition"
            :class="selected[item.id] !== undefined ? 'bg-blue-50/40' : 'hover:bg-slate-50'"
          >
            <button
              type="button"
              class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition cursor-pointer"
              :class="
                selected[item.id] !== undefined
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-300 bg-white'
              "
              @click="toggleSelect(item)"
            >
              <Check v-if="selected[item.id] !== undefined" class="w-3.5 h-3.5" />
            </button>

            <div
              class="w-10 h-10 rounded-lg bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer"
              @click="toggleSelect(item)"
            >
              <img v-if="item.image_url" :src="item.image_url" :alt="item.name" class="w-full h-full object-cover" />
              <Package v-else class="w-4 h-4 text-slate-300" />
            </div>

            <div class="flex-1 min-w-0 cursor-pointer" @click="toggleSelect(item)">
              <div class="text-sm font-medium text-slate-900 truncate">{{ item.name }}</div>
              <div class="text-xs text-slate-500">
                <span v-if="item.spec">{{ item.spec }} · </span>当前 <strong>{{ item.stock }} 件</strong>
              </div>
            </div>

            <!-- Quantity / Actual Stock Input when selected -->
            <div v-if="selected[item.id] !== undefined" class="flex items-center gap-1.5 shrink-0">
              <span class="text-xs text-slate-400">{{ mode === 'adjust' ? '实盘' : '数量' }}</span>
              <input
                :value="selected[item.id]"
                type="number"
                :min="mode === 'adjust' ? 0 : 1"
                step="1"
                class="w-20 px-2 py-1.5 text-center text-sm font-semibold rounded-lg border border-blue-300 bg-white focus:border-blue-500 outline-none"
                @input="updateValue(item.id, $event.target.value)"
              />
              <span class="text-xs text-slate-500">件</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Sticky Submit Bar -->
      <div class="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between gap-3">
        <div class="text-sm text-slate-600">
          已选 <strong class="text-slate-900">{{ selectedList.length }}</strong> 种货品
        </div>
        <button
          type="button"
          :disabled="selectedList.length === 0"
          class="px-6 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-40 cursor-pointer"
          :class="
            mode === 'in'
              ? 'bg-emerald-600 hover:bg-emerald-700'
              : mode === 'out'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-blue-600 hover:bg-blue-700'
          "
          @click="validateAndOpenConfirm"
        >
          {{ mode === 'in' ? '核对并入库' : mode === 'out' ? '核对并出库' : '核对并提交盘点' }}
        </button>
      </div>
    </template>

    <!-- Second Confirmation Modal -->
    <ConfirmModal
      :open="showConfirm"
      :title="mode === 'in' ? '确认批量入库' : mode === 'out' ? '确认批量出库' : '确认库存盘点'"
      :confirm-text="mode === 'in' ? '确认入库' : mode === 'out' ? '确认出库' : '确认校准'"
      :confirm-class="
        mode === 'in'
          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
          : mode === 'out'
            ? 'bg-amber-600 hover:bg-amber-700 text-white'
            : 'bg-blue-600 hover:bg-blue-700 text-white'
      "
      :loading="submitting"
      @cancel="showConfirm = false"
      @confirm="handleSubmit"
    >
      <div class="space-y-3">
        <div class="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
          <span v-if="mode !== 'adjust'">原因：<strong>{{ reason }}</strong></span>
          <span v-if="note">备注：<strong>{{ note }}</strong></span>
        </div>
        <div class="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
          <div
            v-for="row in selectedList"
            :key="row.item.id"
            class="px-3 py-2.5 flex items-center justify-between text-sm bg-slate-50/50"
          >
            <div>
              <div class="font-medium text-slate-900">
                {{ row.item.name }}
                <span v-if="row.item.spec" class="text-xs font-normal text-slate-400 ml-1">{{ row.item.spec }}</span>
              </div>
              <div class="text-xs text-slate-500">
                当前 {{ row.item.stock }} 件 →
                <template v-if="mode === 'in'">{{ row.item.stock + row.value }} 件</template>
                <template v-else-if="mode === 'out'">{{ row.item.stock - row.value }} 件</template>
                <template v-else>{{ row.value }} 件</template>
              </div>
            </div>
            <div
              class="font-bold"
              :class="
                mode === 'in'
                  ? 'text-emerald-600'
                  : mode === 'out'
                    ? 'text-amber-600'
                    : row.value - row.item.stock >= 0
                      ? 'text-emerald-600'
                      : 'text-rose-600'
              "
            >
              <template v-if="mode === 'in'">+{{ row.value }} 件</template>
              <template v-else-if="mode === 'out'">-{{ row.value }} 件</template>
              <template v-else>
                {{ row.value - row.item.stock > 0 ? '+' : '' }}{{ row.value - row.item.stock }} 件
              </template>
            </div>
          </div>
        </div>
      </div>
    </ConfirmModal>
  </div>
</template>
