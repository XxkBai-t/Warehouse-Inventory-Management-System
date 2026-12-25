<script setup>
import { ref, watch, computed } from 'vue';
import { X, Plus, Minus } from 'lucide-vue-next';
import { api } from '../api/index.js';
import ConfirmModal from './ConfirmModal.vue';

const props = defineProps({
  open: Boolean,
  item: Object,
  mode: { type: String, default: 'in' }, // 'in' | 'out'
});

const emit = defineEmits(['close', 'done']);

const IN_REASONS = ['采购入库', '退货入库', '其他入库'];
const OUT_REASONS = ['销售出库', '内部领用', '报损出库', '其他出库'];

const quantity = ref(1);
const reason = ref('采购入库');
const note = ref('');
const noteSuggestions = ref([]);
const error = ref('');
const showConfirm = ref(false);
const submitting = ref(false);

const reasons = computed(() => (props.mode === 'in' ? IN_REASONS : OUT_REASONS));
const isIn = computed(() => props.mode === 'in');

const visibleSuggestions = computed(() => {
  const kw = note.value.trim().toLowerCase();
  const list = noteSuggestions.value || [];
  if (!kw) return list.slice(0, 8);
  return list.filter((s) => s.toLowerCase().includes(kw) && s !== note.value.trim()).slice(0, 8);
});

async function loadSuggestions() {
  try {
    const res = await api.getNoteSuggestions(props.mode);
    noteSuggestions.value = res.suggestions || [];
  } catch {
    // ignore suggestion errors
  }
}

const afterStock = computed(() => {
  if (!props.item) return 0;
  const q = Math.floor(Number(quantity.value) || 0);
  return isIn.value ? props.item.stock + q : props.item.stock - q;
});

watch(
  () => [props.open, props.mode, props.item],
  () => {
    if (props.open) {
      quantity.value = 1;
      reason.value = props.mode === 'in' ? IN_REASONS[0] : OUT_REASONS[0];
      note.value = '';
      error.value = '';
      showConfirm.value = false;
      loadSuggestions();
    }
  }
);

function adjustQty(delta) {
  const next = (Math.floor(Number(quantity.value) || 0)) + delta;
  quantity.value = Math.max(1, next);
}

function handleNext() {
  error.value = '';
  const q = Math.floor(Number(quantity.value) || 0);
  if (q <= 0) {
    error.value = '请输入大于 0 的整数件数';
    return;
  }
  if (!isIn.value && props.item && q > props.item.stock) {
    error.value = `库存不足：当前仅剩 ${props.item.stock} 件，无法出库 ${q} 件`;
    return;
  }
  showConfirm.value = true;
}

async function handleSubmit() {
  submitting.value = true;
  error.value = '';
  try {
    await api.operateStock({
      action_type: props.mode,
      reason: reason.value,
      note: note.value,
      entries: [{ item_id: props.item.id, quantity: Math.floor(Number(quantity.value)) }],
    });
    showConfirm.value = false;
    emit('done');
    emit('close');
  } catch (err) {
    error.value = err.message || '操作失败';
    showConfirm.value = false;
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && item"
      class="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      @click.self="$emit('close')"
    >
      <div class="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div
          class="px-5 py-4 flex items-center justify-between border-b"
          :class="isIn ? 'bg-emerald-50/70 border-emerald-100' : 'bg-amber-50/70 border-amber-100'"
        >
          <div>
            <span
              class="inline-block text-xs font-semibold px-2 py-0.5 rounded-full mb-1"
              :class="isIn ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'"
            >
              {{ isIn ? '快捷入库' : '快捷出库' }}
            </span>
            <h3 class="text-base font-semibold text-slate-900 leading-tight">{{ item.name }}</h3>
            <p class="text-xs text-slate-500 mt-0.5">
              {{ item.spec || '无规格' }} · 当前库存 <strong class="text-slate-800">{{ item.stock }} 件</strong>
            </p>
          </div>
          <button
            type="button"
            class="p-2 rounded-full text-slate-500 hover:bg-white/80 cursor-pointer"
            @click="$emit('close')"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <div class="p-5 space-y-4 overflow-y-auto flex-1">
          <div v-if="error" class="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm border border-rose-200">
            {{ error }}
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-2">
              {{ isIn ? '入库数量（件）' : '出库数量（件）' }}
            </label>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="w-11 h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                @click="adjustQty(-1)"
              >
                <Minus class="w-5 h-5 text-slate-700" />
              </button>
              <input
                v-model.number="quantity"
                type="number"
                min="1"
                step="1"
                class="flex-1 h-11 text-center text-lg font-semibold rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
              />
              <button
                type="button"
                class="w-11 h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                @click="adjustQty(1)"
              >
                <Plus class="w-5 h-5 text-slate-700" />
              </button>
            </div>
            <div class="flex gap-2 mt-2">
              <button
                v-for="step in [1, 5, 10, 20, 50]"
                :key="step"
                type="button"
                class="flex-1 py-1.5 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                @click="adjustQty(step)"
              >
                +{{ step }}
              </button>
            </div>
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-2">原因类型</label>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="r in reasons"
                :key="r"
                type="button"
                class="px-3 py-1.5 rounded-xl text-sm border transition cursor-pointer"
                :class="
                  reason === r
                    ? isIn
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-amber-600 text-white border-amber-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                "
                @click="reason = r"
              >
                {{ r }}
              </button>
            </div>
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1.5">
              {{ isIn ? '供应商 / 备注（选填）' : '客户 / 备注（选填）' }}
            </label>
            <input
              v-model="note"
              type="text"
              :placeholder="isIn ? '例如：供应商名称、送货单号等' : '例如：客户名称（如：兰田烟花）、领用部门等'"
              class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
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

          <div class="rounded-xl bg-slate-50 px-4 py-3 flex items-center justify-between text-sm">
            <span class="text-slate-500">操作后预计库存</span>
            <span
              class="font-semibold text-base"
              :class="afterStock < 0 ? 'text-rose-600' : afterStock < item.min_stock ? 'text-amber-600' : 'text-slate-900'"
            >
              {{ item.stock }} → {{ afterStock }} 件
            </span>
          </div>
        </div>

        <div class="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex gap-3">
          <button
            type="button"
            class="flex-1 py-2.5 rounded-xl text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
            @click="$emit('close')"
          >
            取消
          </button>
          <button
            type="button"
            class="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer"
            :class="isIn ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'"
            @click="handleNext"
          >
            下一步确认
          </button>
        </div>
      </div>
    </div>

    <ConfirmModal
      :open="showConfirm"
      :title="isIn ? '确认入库' : '确认出库'"
      :confirm-text="isIn ? '确认入库' : '确认出库'"
      :confirm-class="isIn ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-amber-600 hover:bg-amber-700 text-white'"
      :loading="submitting"
      @cancel="showConfirm = false"
      @confirm="handleSubmit"
    >
      <div v-if="item" class="space-y-2.5">
        <div class="flex justify-between py-1 border-b border-slate-100">
          <span class="text-slate-500">货品名称</span>
          <span class="font-semibold text-slate-900">{{ item.name }}</span>
        </div>
        <div v-if="item.spec" class="flex justify-between py-1 border-b border-slate-100">
          <span class="text-slate-500">规格 / 型号</span>
          <span class="font-medium text-slate-800">{{ item.spec }}</span>
        </div>
        <div class="flex justify-between py-1 border-b border-slate-100">
          <span class="text-slate-500">操作类型</span>
          <span class="font-medium" :class="isIn ? 'text-emerald-600' : 'text-amber-600'">
            {{ isIn ? '入库' : '出库' }}（{{ reason }}）
          </span>
        </div>
        <div class="flex justify-between py-1 border-b border-slate-100">
          <span class="text-slate-500">变动数量</span>
          <span class="font-bold text-base" :class="isIn ? 'text-emerald-600' : 'text-amber-600'">
            {{ isIn ? '+' : '-' }}{{ Math.floor(Number(quantity) || 0) }} 件
          </span>
        </div>
        <div class="flex justify-between py-1 border-b border-slate-100">
          <span class="text-slate-500">库存变化</span>
          <span class="font-medium text-slate-900">{{ item.stock }} 件 → {{ afterStock }} 件</span>
        </div>
        <div v-if="note" class="flex justify-between py-1">
          <span class="text-slate-500">备注</span>
          <span class="text-slate-800">{{ note }}</span>
        </div>
      </div>
    </ConfirmModal>
  </Teleport>
</template>
