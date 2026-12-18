<script setup>
import { ref, watch } from 'vue';
import { X, Upload, Image as ImageIcon, Trash2 } from 'lucide-vue-next';
import { api } from '../api/index.js';

const props = defineProps({
  open: Boolean,
  item: Object, // null for create, object for edit
});

const emit = defineEmits(['close', 'saved']);

const form = ref({
  name: '',
  spec: '',
  image_url: '',
  stock: 0,
  min_stock: 5,
});

const uploading = ref(false);
const saving = ref(false);
const error = ref('');

watch(
  () => [props.open, props.item],
  () => {
    if (props.open) {
      error.value = '';
      if (props.item) {
        form.value = {
          name: props.item.name || '',
          spec: props.item.spec || '',
          image_url: props.item.image_url || '',
          stock: props.item.stock ?? 0,
          min_stock: props.item.min_stock ?? 5,
        };
      } else {
        form.value = {
          name: '',
          spec: '',
          image_url: '',
          stock: 0,
          min_stock: 5,
        };
      }
    }
  }
);

async function onFileChange(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  uploading.value = true;
  error.value = '';
  try {
    const { url } = await api.uploadImage(file);
    form.value.image_url = url;
  } catch (err) {
    error.value = err.message || '图片上传失败';
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

async function handleSubmit() {
  if (!form.value.name.trim()) {
    error.value = '请填写货品名称';
    return;
  }
  saving.value = true;
  error.value = '';
  try {
    if (props.item) {
      await api.updateItem(props.item.id, {
        name: form.value.name.trim(),
        spec: form.value.spec.trim(),
        image_url: form.value.image_url,
        min_stock: Math.max(0, Math.floor(Number(form.value.min_stock) || 0)),
      });
    } else {
      await api.createItem({
        name: form.value.name.trim(),
        spec: form.value.spec.trim(),
        image_url: form.value.image_url,
        stock: Math.max(0, Math.floor(Number(form.value.stock) || 0)),
        min_stock: Math.max(0, Math.floor(Number(form.value.min_stock) || 0)),
      });
    }
    emit('saved');
    emit('close');
  } catch (err) {
    error.value = err.message || '保存失败';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      @click.self="$emit('close')"
    >
      <div class="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="text-base font-semibold text-slate-900">
            {{ item ? '编辑货品信息' : '新增货品' }}
          </h3>
          <button
            type="button"
            class="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 cursor-pointer"
            @click="$emit('close')"
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        <form class="p-5 space-y-4 overflow-y-auto" @submit.prevent="handleSubmit">
          <div v-if="error" class="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm border border-rose-200">
            {{ error }}
          </div>

          <!-- Image Upload -->
          <div>
            <label class="block text-sm font-medium text-slate-700 mb-2">货品图片（选填，便于直观辨认）</label>
            <div class="flex items-center gap-4">
              <div class="w-20 h-20 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                <img
                  v-if="form.image_url"
                  :src="form.image_url"
                  alt="货品图"
                  class="w-full h-full object-cover"
                />
                <ImageIcon v-else class="w-7 h-7 text-slate-300" />
              </div>
              <div class="flex flex-wrap gap-2">
                <label class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer">
                  <Upload class="w-4 h-4" />
                  <span>{{ uploading ? '上传压缩中...' : '选择/拍照上传' }}</span>
                  <input
                    type="file"
                    accept="image/*"
                    class="hidden"
                    :disabled="uploading"
                    @change="onFileChange"
                  />
                </label>
                <button
                  v-if="form.image_url"
                  type="button"
                  class="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-sm text-rose-600 hover:bg-rose-50 cursor-pointer"
                  @click="form.image_url = ''"
                >
                  <Trash2 class="w-4 h-4" />
                  移除
                </button>
              </div>
            </div>
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1.5">
              货品名称 <span class="text-rose-500">*</span>
            </label>
            <input
              v-model="form.name"
              type="text"
              required
              placeholder="例如：304不锈钢合页"
              class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
            />
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1.5">规格 / 型号（选填）</label>
            <input
              v-model="form.spec"
              type="text"
              placeholder="例如：4寸加厚 / 50×40cm"
              class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
            />
          </div>

          <div class="grid grid-cols-2 gap-4">
            <div v-if="!item">
              <label class="block text-sm font-medium text-slate-700 mb-1.5">期初库存（件）</label>
              <input
                v-model.number="form.stock"
                type="number"
                min="0"
                step="1"
                class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
              />
            </div>
            <div :class="item ? 'col-span-2' : ''">
              <label class="block text-sm font-medium text-slate-700 mb-1.5">低库存预警阈值（件）</label>
              <input
                v-model.number="form.min_stock"
                type="number"
                min="0"
                step="1"
                class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
              />
              <p class="text-xs text-slate-400 mt-1">库存低于该数值时自动标红置顶预警（计量单位固定为：件）</p>
            </div>
          </div>

          <div class="pt-2 flex gap-3 justify-end">
            <button
              type="button"
              class="px-4 py-2.5 rounded-xl text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              @click="$emit('close')"
            >
              取消
            </button>
            <button
              type="submit"
              :disabled="saving || uploading"
              class="px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {{ saving ? '保存中...' : '保存货品' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
