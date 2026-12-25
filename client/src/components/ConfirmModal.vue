<script setup>
defineProps({
  open: Boolean,
  title: { type: String, default: '请再次确认' },
  confirmText: { type: String, default: '确认提交' },
  confirmClass: { type: String, default: 'bg-blue-600 hover:bg-blue-700 text-white' },
  loading: Boolean,
});

defineEmits(['cancel', 'confirm']);
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4 backdrop-blur-[1px]"
      @click.self="$emit('cancel')"
    >
      <div class="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-xl overflow-hidden animate-in fade-in">
        <div class="px-5 pt-5 pb-3 border-b border-slate-100">
          <h3 class="text-base font-semibold text-slate-900">{{ title }}</h3>
        </div>
        <div class="px-5 py-4 max-h-[65vh] overflow-y-auto text-sm text-slate-700">
          <slot />
        </div>
        <div class="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex gap-3 justify-end safe-pb">
          <button
            type="button"
            class="flex-1 sm:flex-none px-4 py-2.5 rounded-xl text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 active:scale-[0.99] cursor-pointer"
            :disabled="loading"
            @click="$emit('cancel')"
          >
            取消
          </button>
          <button
            type="button"
            class="flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-sm font-medium active:scale-[0.99] disabled:opacity-50 cursor-pointer"
            :class="confirmClass"
            :disabled="loading"
            @click="$emit('confirm')"
          >
            {{ loading ? '提交中...' : confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
