---
title: SSR 与 Hydration 常见问题
category: vue
tags: 服务端渲染, 同构, 激活, 首屏
summary: 服务端渲染到客户端激活的不一致排查
---

# SSR 与 Hydration 常见问题

## 一、它解决什么问题

纯客户端渲染的首屏是一段空 HTML，用户要等 JS 下载、执行、请求数据后才看到内容，SEO 也不友好。SSR 在服务端把组件渲染成 HTML 字符串，浏览器先展示完整页面，再下载 JS 并"接管"这份已有的 DOM，这个过程叫 hydration。

hydration 的前提是服务端与客户端渲染结果完全一致。只要有一处依赖了当前时间、随机数、浏览器尺寸或本地存储，两端生成的 DOM 结构就会不同，Vue 会给出 hydration mismatch 警告，并丢弃服务端节点重新渲染，首屏优势随之消失。开发环境会打印具体的不一致节点，生产环境则静默重建，表现为首屏闪烁和事件延迟绑定。

## 二、机制拆解

服务端用 `createSSRApp(App)` 创建应用，`renderToString(app)` 输出 HTML，同时把数据序列化进页面。客户端不能再用 `createApp().mount()` 清空重建，而要 `createSSRApp(App).mount('#app')`，让运行时走 `hydrate` 分支：逐个节点比对类型与文本，复用已有 DOM 并挂上事件。

因此所有在渲染阶段执行的代码都必须"两端可复现"：不能用 `Date.now()`、`Math.random()`、`window`、`localStorage` 直接参与模板输出。浏览器相关逻辑应放进 `onMounted`，或在客户端挂载后再渲染。

```ts
// entry-server.ts
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import App from "./App.vue";

export async function render(url: string) {
  const app = createSSRApp(App);
  const html = await renderToString(app);
  return { html };
}
```

```vue
<!-- 错误：服务端与客户端结果不一致 -->
<script setup lang="ts">
const now = Date.now();
const isMobile = window.innerWidth < 768;
</script>

<template>
  <p>{{ now }} / {{ isMobile }}</p>
</template>
```

```vue
<!-- 正确：浏览器信息延迟到挂载后 -->
<script setup lang="ts">
import { ref, onMounted } from "vue";
const now = ref(0);
const isMobile = ref(false);
onMounted(() => {
  now.value = Date.now();
  isMobile.value = window.innerWidth < 768;
});
</script>

<template>
  <ClientOnly>
    <p>{{ now }} / {{ isMobile }}</p>
  </ClientOnly>
</template>
```

`ClientOnly` 在 Nuxt 或 VueUse 中提供；自建 SSR 时可以写一个 `mounted` 后才渲染默认插槽的组件。关键是让服务端输出稳定的占位结构。

## 三、工程取舍

| 模式 | 首屏内容        | 服务器成本 | 数据新鲜度   | 适用         |
| ---- | --------------- | ---------- | ------------ | ------------ |
| CSR  | 空壳            | 低         | 客户端请求   | 后台系统     |
| SSR  | 完整 HTML       | 高         | 每次请求渲染 | 电商、内容站 |
| SSG  | 构建时 HTML     | 极低       | 构建时       | 博客、文档   |
| ISR  | 静态 + 定时重建 | 低         | 定期         | 大流量内容页 |

SSR 不等于更快：服务端渲染本身要跑一遍组件树，接口慢时首字节时间反而更长。是否采用要看首屏内容和 SEO 是否真的重要。若页面大部分内容依赖登录态或强交互，CSR 加骨架屏往往更划算。

## 四、常见坑与验证

- 模板里直接用 `Date.now()` 或随机数：出现 "Hydration node mismatch" 警告，页面闪一下。搜索渲染函数中的非纯调用，改为 `onMounted` 赋值。
- `setup` 中访问 `window` / `localStorage`：服务端报 `window is not defined`。用 `typeof window !== 'undefined'` 判断，或统一放到 `onMounted`。
- 登录态从 `localStorage` 读取后参与首屏渲染：服务端拿不到，结构不一致。改为 Cookie 传给服务端，或客户端挂载后再决定渲染分支。
- 第三方组件不支持 SSR：报错或输出空节点。用 `defineAsyncComponent` + 客户端加载，或在外层包 `<ClientOnly>`。
- 异步数据没有序列化到页面：客户端 hydration 时重新请求，内容闪变。检查服务端是否把 state 注入 `window.__INITIAL_STATE__`，客户端是否在挂载前复用。
- 服务端与客户端使用了两套构建产物：模板编译模式不同会生成不同节点结构。确认两端引用同一版本 Vue 与相同的编译配置。
