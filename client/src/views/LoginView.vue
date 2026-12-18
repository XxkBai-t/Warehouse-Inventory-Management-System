<script setup>
import { ref } from 'vue';
import { Package, Lock, User, Eye, EyeOff } from 'lucide-vue-next';
import { useAuth } from '../stores/auth.js';

const { login } = useAuth();

const username = ref('');
const password = ref('');
const rememberDays = ref(90);
const showPass = ref(false);
const loading = ref(false);
const error = ref('');

async function handleSubmit() {
  if (!username.value.trim() || !password.value) {
    error.value = '请输入账号和密码';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    await login(username.value.trim(), password.value, rememberDays.value);
  } catch (err) {
    error.value = err.message || '登录失败';
  } finally {
    loading.value = false;
  }
}

function quickFill(u, p) {
  username.value = u;
  password.value = p;
}
</script>

<template>
  <div class="min-h-screen bg-gradient-to-b from-blue-50 via-slate-50 to-slate-100 flex flex-col items-center justify-center px-4 py-10">
    <div class="w-full max-w-sm">
      <div class="text-center mb-7">
        <div class="w-16 h-16 rounded-2xl bg-blue-600 shadow-lg shadow-blue-600/25 flex items-center justify-center mx-auto mb-4">
          <Package class="w-9 h-9 text-white" />
        </div>
        <h1 class="text-2xl font-bold text-slate-900 tracking-tight">仓库库存管理系统</h1>
        <p class="text-sm text-slate-500 mt-1">内部专用 · 请使用管理员分配的账号登录</p>
      </div>

      <div class="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6">
        <form class="space-y-4" @submit.prevent="handleSubmit">
          <div v-if="error" class="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm border border-rose-200">
            {{ error }}
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1.5">登录账号</label>
            <div class="relative">
              <User class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                v-model="username"
                type="text"
                autocomplete="username"
                placeholder="请输入账号"
                class="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
              />
            </div>
          </div>

          <div>
            <label class="block text-sm font-medium text-slate-700 mb-1.5">登录密码</label>
            <div class="relative">
              <Lock class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                v-model="password"
                :type="showPass ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="请输入密码"
                class="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
              />
              <button
                type="button"
                class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                @click="showPass = !showPass"
              >
                <EyeOff v-if="showPass" class="w-4 h-4" />
                <Eye v-else class="w-4 h-4" />
              </button>
            </div>
          </div>

          <div class="flex items-center justify-between text-xs text-slate-600 pt-1">
            <span>免密登录有效期</span>
            <div class="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button
                v-for="d in [30, 90]"
                :key="d"
                type="button"
                class="px-2.5 py-1 rounded-md font-medium transition cursor-pointer"
                :class="rememberDays === d ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500'"
                @click="rememberDays = d"
              >
                {{ d }} 天
              </button>
            </div>
          </div>

          <button
            type="submit"
            :disabled="loading"
            class="w-full py-3 rounded-xl text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.99] transition disabled:opacity-50 shadow-sm shadow-blue-600/20 cursor-pointer"
          >
            {{ loading ? '登录中...' : '立即登录' }}
          </button>
        </form>

        <!-- Demo quick-fill helper -->
        <div class="mt-5 pt-4 border-t border-slate-100">
          <p class="text-xs text-slate-400 mb-2">演示测试账号（点击快速填充）：</p>
          <div class="grid grid-cols-3 gap-2">
            <button
              type="button"
              class="py-1.5 px-2 rounded-lg text-xs bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200/80 cursor-pointer"
              @click="quickFill('admin', 'admin123')"
            >
              管理员
            </button>
            <button
              type="button"
              class="py-1.5 px-2 rounded-lg text-xs bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200/80 cursor-pointer"
              @click="quickFill('operator', '123456')"
            >
              操作员
            </button>
            <button
              type="button"
              class="py-1.5 px-2 rounded-lg text-xs bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200/80 cursor-pointer"
              @click="quickFill('viewer', '123456')"
            >
              只读人员
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
