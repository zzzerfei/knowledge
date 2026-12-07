---
title: provide / inject 依赖注入
category: vue
tags: 依赖注入, 跨层级, 组件通信, 类型安全
summary: 跨层级传递依赖而不引入全局状态
---

# provide / inject 依赖注入

## 一、它解决什么问题

当祖孙组件之间需要共享东西时，逐层传 props 会产生大量"只是转发"的中间层。事件也要一层层往上 emit，任何一层改名都会牵连整条链路。`provide` / `inject` 允许祖先组件直接向任意深度的后代暴露依赖，中间组件完全不需要知情。

它适合"某个子树共享的上下文"：主题、国际化、表单上下文、当前路由的布局配置。它不适合替代全局状态管理——provide 的值仍然属于组件树，跨路由、跨应用实例的数据应该交给 Pinia。组件库也常用它把表单实例注入到表单项，避免层层传 props。

## 二、机制拆解

`provide(key, value)` 在 `setup` 期间把键值写进当前组件实例的 `provides` 对象。`inject(key)` 从当前实例开始，沿 `parent` 链逐层向上查找，找到即返回；找不到时使用默认值。查找发生在 `setup` 同步阶段，因此不能事后动态 provide 给已创建的组件。

键建议用 `Symbol` 配合 `InjectionKey<T>`，既避免字符串冲突，又能获得类型推导。传入 `ref` 可以保持响应性，配合 `readonly` 防止后代随意修改。

```ts
// keys.ts
import type { InjectionKey, Ref } from "vue";
export const themeKey: InjectionKey<Readonly<Ref<"light" | "dark">>> =
  Symbol("theme");
```

```vue
<!-- Provider.vue -->
<script setup lang="ts">
import { ref, provide, readonly } from "vue";
import { themeKey } from "./keys";

const theme = ref<"light" | "dark">("light");
provide(themeKey, readonly(theme));
function toggle() {
  theme.value = theme.value === "light" ? "dark" : "light";
}
</script>

<template>
  <button @click="toggle">切换主题</button>
  <slot />
</template>
```

```vue
<!-- DeepChild.vue -->
<script setup lang="ts">
import { inject } from "vue";
import { themeKey } from "./keys";
const theme = inject(themeKey, ref("light"));
</script>

<template>
  <p :class="theme">当前主题：{{ theme }}</p>
</template>
```

应用级依赖可以用 `app.provide(themeKey, value)`，在任意组件中 `inject` 都能拿到，常用于注入配置或 SDK 实例。

`app.provide` 的值在应用创建时确定，适合放配置对象和 SDK 实例，不适合频繁变化的组件状态。若确实需要响应式，传入 `ref` 或 `shallowRef`，并在应用销毁时停止相关 effect，避免全局依赖长期持有组件引用。

## 三、工程取舍

| 方案             | 跨层级 | 响应性       | 可追踪性 | 适用场景         |
| ---------------- | ------ | ------------ | -------- | ---------------- |
| props 逐层传递   | 差     | 有           | 强       | 两三层、结构简单 |
| provide / inject | 强     | 取决于传入值 | 中       | 子树上下文、插件 |
| Pinia            | 强     | 有           | 强       | 全局共享、跨路由 |
| 事件总线         | 强     | 无           | 差       | 已不推荐         |

provide 的值如果是普通对象，后代拿到的是同一引用，修改会互相影响却不会触发更新；传 `reactive` 或 `ref` 才有响应性。需要"只读上下文"时用 `readonly` 包裹，避免调试时找不到谁改了值。

## 四、常见坑与验证

- provide 了 `reactive` 对象却在后代解构：`const { theme } = inject(...)` 后失去响应性。改为保留对象或使用 `toRefs`，现象是主题切换后视图不变。
- 字符串 key 冲突：两个插件都 provide `'config'`，后者覆盖前者。统一改用 `Symbol` + `InjectionKey`，并在 Devtools 中检查组件 `provides`。
- 在异步回调里 `inject`：报 "inject() can only be used inside setup()"。把注入提前到 `setup` 顶层，回调里只使用已拿到的引用。
- 默认值写成对象字面量：所有未提供依赖的组件共享同一份可变对象。用工厂函数作为第三个参数，或明确传 `ref`。
- 后代修改注入值导致状态来源不明：用 `readonly` 包裹并在开发环境打印修改栈，或改为 provide 操作函数而不是原始 ref。
