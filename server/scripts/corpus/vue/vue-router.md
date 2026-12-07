---
title: Vue Router：路由守卫与懒加载
category: vue
tags: 路由, 导航守卫, 懒加载, 代码分割
summary: 导航生命周期中的守卫编排与按需加载
---

# Vue Router：路由守卫与懒加载

## 一、它解决什么问题

单页应用没有真正的页面跳转，权限校验、登录跳转、加载状态、离开确认都必须在路由层完成。路由守卫提供了在导航不同阶段插入逻辑的钩子；懒加载则把路由组件拆成独立 chunk，避免首屏加载整个后台的所有页面。

两者经常一起出现：未登录用户访问受限页面时，守卫要在组件加载前就拦住，而不是先下载几 MB 的代码再跳登录页。理解导航解析顺序，才能决定逻辑写在哪一层。

## 二、机制拆解

一次导航的解析顺序大致是：失活组件的 `beforeRouteLeave` → 全局 `beforeEach` → 复用组件的 `beforeRouteUpdate` → 路由配置的 `beforeEnter` → 解析异步组件 → 激活组件的 `beforeRouteEnter` → 全局 `beforeResolve` → 确认导航 → 全局 `afterEach` → DOM 更新。

守卫的返回值决定走向：`false` 取消导航，返回路由地址则重定向，返回 `undefined` 或 `true` 则放行。Vue Router 4 同时支持 `next` 回调，但混用 `return` 与 `next` 是常见的挂起原因。

```ts
// router/index.ts
import { createRouter, createWebHistory } from "vue-router";
import type { RouteRecordRaw } from "vue-router";
import { useUserStore } from "@/stores/user";

declare module "vue-router" {
  interface RouteMeta {
    requiresAuth?: boolean;
    title?: string;
  }
}

const routes: RouteRecordRaw[] = [
  { path: "/", component: () => import("@/views/Home.vue") },
  {
    path: "/admin",
    component: () => import("@/views/Admin.vue"),
    meta: { requiresAuth: true, title: "管理台" },
    children: [
      { path: "users", component: () => import("@/views/admin/Users.vue") },
    ],
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  const user = useUserStore();
  if (to.meta.requiresAuth && !user.isLogin) {
    return { name: "login", query: { redirect: to.fullPath } };
  }
  if (!user.loaded) await user.fetchProfile(); // 只拉一次
  document.title = to.meta.title ?? "App";
});
```

`() => import(...)` 会被构建工具切成独立 chunk。若某个页面依赖很重，还可以配合 `defineAsyncComponent` 做加载态与错误态。

懒加载的粒度要按页面而不是按组件，切得太碎会产生大量小请求。对高频二级页可以加 `/* webpackPrefetch: true */` 或 Vite 的 `modulepreload`，让浏览器空闲时预取。`meta` 字段通过 `declare module 'vue-router'` 扩展后，守卫里访问 `to.meta.title` 才有类型提示。

## 三、工程取舍

| 守卫位置                    | 执行时机     | 适合做什么         | 风险                   |
| --------------------------- | ------------ | ------------------ | ---------------------- |
| 全局 `beforeEach`           | 每次导航最早 | 登录校验、埋点     | 逻辑过重会拖慢所有跳转 |
| 路由 `beforeEnter`          | 进入该路由前 | 单页权限、参数校验 | 不会在复用组件时触发   |
| 组件内 `onBeforeRouteLeave` | 离开前       | 未保存提示         | 只能访问组件状态       |
| `afterEach`                 | 导航确认后   | 关闭进度条、上报   | 不能阻止导航           |

| 加载方式                 | 首屏体积 | 切换体验       | 适用         |
| ------------------------ | -------- | -------------- | ------------ |
| 静态 import              | 大       | 无等待         | 首页、登录页 |
| 动态 import              | 小       | 首次有网络等待 | 大部分业务页 |
| 预加载 `webpackPrefetch` | 小       | 命中缓存后很快 | 高频二级页   |

## 四、常见坑与验证

- 守卫里既 `return` 又调用 `next`：导航既不报错也不跳转。删掉 `next`，统一用返回值，并在守卫首行打印 `to.fullPath` 确认是否进入。
- 重定向成环：`/login` 也命中 `requiresAuth`，导致无限重定向。在守卫里放行白名单，观察浏览器地址栏是否快速抖动。
- 部署后懒加载 chunk 404：旧页面引用旧 hash 文件。监听 `router.onError`，识别 `Failed to fetch dynamically imported module` 后整页刷新。
- `beforeEach` 里每次都拉用户信息：切换路由频繁请求。用 store 的 `loaded` 标记缓存，并在 Network 面板确认只请求一次。
- 组件内守卫写在 `setup` 外：`onBeforeRouteLeave` 依赖组件上下文，必须同步调用，否则不生效或无警告。
