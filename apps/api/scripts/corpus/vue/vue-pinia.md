---
title: Pinia 状态管理与持久化
category: vue
tags: 状态管理, 持久化, 组合式, 存储
summary: 用 setup store 组织状态并安全落盘
---

# Pinia 状态管理与持久化

## 一、它解决什么问题

跨页面共享的状态不适合放在组件里：登录用户、购物车、全局配置需要被任意路由读取，也需要在刷新后保留。Vuex 的 mutation / action 分离和嵌套 module 带来了不少样板代码，TypeScript 推导也不够顺滑。Pinia 去掉了 mutation，store 就是一个组合式函数，`ref`、`computed`、普通函数分别对应 state、getter、action。

持久化是另一个现实需求：刷新页面后 token、主题、草稿不能丢。但"把所有 state 一股脑写进 `localStorage`"会带来版本迁移、敏感信息泄漏和 SSR 污染问题，需要明确边界。

## 二、机制拆解

`defineStore(id, setupFn)` 的 setup 形式返回一个对象，Pinia 会把它包成响应式 store，并把 `$id`、`$patch`、`$subscribe`、`$reset` 等内置能力挂上去。store 实例由 `createPinia()` 创建并挂到 app 上，组件里调用 `useUserStore()` 时从当前应用上下文取实例，因此同一个 id 全局只有一份。

`storeToRefs` 把 state 和 getter 转成 ref，保留响应性；action 是普通函数，直接解构即可。`$subscribe` 监听 state 变化，适合做持久化插件；`$patch` 支持对象或函数式批量修改，减少多次触发。

`$subscribe` 默认在组件卸载后仍保持订阅，在组件内调用时需要传 `{ detached: true }` 或手动取消；挂在 pinia 插件里的订阅则跟随应用生命周期。若只是想保存草稿，也可以直接在 store 内 `watch` 某个字段，但多个 store 需要共用同一套序列化逻辑时，插件更合适。

```ts
// stores/user.ts
import { defineStore } from "pinia";
import { ref, computed } from "vue";

export const useUserStore = defineStore("user", () => {
  const token = ref("");
  const name = ref("");
  const isLogin = computed(() => Boolean(token.value));

  async function login(account: string, password: string) {
    const res = await fetch("/api/login", {
      method: "POST",
      body: JSON.stringify({ account, password }),
    }).then((r) => r.json());
    token.value = res.token;
    name.value = res.name;
  }
  function logout() {
    token.value = "";
    name.value = "";
  }

  return { token, name, isLogin, login, logout };
});
```

```ts
// main.ts 持久化插件：白名单 + 版本号
import { createPinia } from "pinia";
const pinia = createPinia();
pinia.use(({ store }) => {
  const key = `pinia:${store.$id}:v1`;
  const saved = localStorage.getItem(key);
  if (saved) store.$patch(JSON.parse(saved));
  store.$subscribe((_mutation, state) => {
    const { token, name } = state as { token: string; name: string };
    localStorage.setItem(key, JSON.stringify({ token, name }));
  });
});
```

只落盘白名单字段，避免把临时 UI 状态和敏感数据一起写进去。

选择 setup store 的另一个理由是它能自然复用已有的组合函数：把 `usePagination` 直接放进 store，返回的 ref 就是 state。代价是必须显式 `return` 所有对外字段，漏掉一个就会在调用方得到 `undefined`，而且没有编译期提示。

## 三、工程取舍

| 方案             | 样板代码 | 类型推导 | 持久化控制 | 适用       |
| ---------------- | -------- | -------- | ---------- | ---------- |
| setup store      | 少       | 强       | 手动或插件 | 新项目首选 |
| options store    | 中       | 中       | 插件       | 迁移旧代码 |
| 组件内 `ref`     | 无       | 强       | 无         | 局部状态   |
| provide / inject | 少       | 强       | 需自己实现 | 子树上下文 |

| 持久化方式           | 优点            | 代价                 |
| -------------------- | --------------- | -------------------- |
| 手写 `$subscribe`    | 可控、无依赖    | 需处理版本与序列化   |
| 持久化插件           | 配置简单        | 默认全量存储，易泄漏 |
| 只存 token 到 Cookie | 可配合 HttpOnly | 需要后端协作         |

## 四、常见坑与验证

- 直接解构 store：`const { name } = useUserStore()` 后失去响应性。改用 `storeToRefs(store)`，现象是登录后页面用户名不更新。
- 在组件外调用 `useUserStore()`：报 "getActivePinia was called with no active Pinia"。把 `pinia` 实例在入口安装好，或在测试里 `setActivePinia(createPinia())`。
- SSR 下 store 单例串数据：服务端每个请求必须创建新的 Pinia 与 store 实例，检查是否在模块顶层调用了 `useUserStore()`。
- setup store 没有 `$reset`：调用会报错。需要重置时自己写 `reset()` action，或改用 `$patch` 恢复初始值。
- 持久化把异常状态也写回：刷新后一直停留在错误分支。给存储加版本号，读取时校验结构与版本，必要时清空并重新登录。
