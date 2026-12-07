---
title: Vue 3 + TypeScript 类型技巧
category: vue
tags: 类型推导, 泛型组件, 类型安全, 组合式
summary: 让 props、emits、插槽都拿到正确类型
---

# Vue 3 + TypeScript 类型技巧

## 一、它解决什么问题

Vue 的模板和 `<script setup>` 宏在编译期会被展开，类型系统如果接不住，`props` 就会退化成 `any`，事件参数、插槽作用域、模板 ref 全部失去提示。结果不是编译报错，而是运行时才发现字段拼错、事件参数顺序反了。

Vue 3 的类型工具围绕宏设计：`defineProps`、`defineEmits`、`defineModel`、`defineSlots` 都支持纯类型声明，配合 `generic` 还能写出类型安全的泛型组件。目标不是"到处写类型"，而是让调用方在 IDE 里就能看到约束。

## 二、机制拆解

`defineProps<Props>()` 是编译宏，类型参数在编译时被提取成运行时 props 声明，因此它只能引用当前文件可静态分析的类型，不能使用本地变量。默认值用 `withDefaults`，对象和数组必须用工厂函数，避免实例间共享引用。

`defineEmits<{ select: [item: T] }>()` 使用“事件名 → 参数元组”的写法，比联合类型字符串更精确。`defineSlots<{ item(props: { item: T }): any }>()` 让父级插槽参数也有提示。泛型组件用 `<script setup lang="ts" generic="T">`，`T` 会贯穿 props、emits 和 slots。

`defineModel<T>()` 的泛型同时约束父级 `v-model` 的类型和子组件可写 ref 的类型；需要修饰符时用 `defineModel<T>({ set })` 自行转换。跨组件注入用 `InjectionKey<T>` 把 `Symbol` 与类型绑定，`inject` 才能推断出 `Ref<T> | undefined`，否则只能拿到 `unknown`。

```vue
<!-- GenericList.vue -->
<script setup lang="ts" generic="T extends { id: string | number }">
const props = withDefaults(defineProps<{ items: T[]; selected?: T | null }>(), {
  selected: null,
});
const emit = defineEmits<{
  select: [item: T];
  "update:selected": [item: T | null];
}>();
defineSlots<{ item(props: { item: T; index: number }): unknown }>();
</script>

<template>
  <ul>
    <li
      v-for="(item, index) in props.items"
      :key="item.id"
      @click="emit('select', item)"
    >
      <slot name="item" :item="item" :index="index" />
    </li>
  </ul>
</template>
```

```ts
// 组合函数与模板 ref 的类型
import { ref, useTemplateRef, type InjectionKey, type Ref } from "vue";
const input = useTemplateRef<HTMLInputElement>("input");
const loading = ref(false);

export interface Session {
  userId: string;
  role: "admin" | "user";
}
export const sessionKey: InjectionKey<Readonly<Ref<Session | null>>> =
  Symbol("session");
```

组件实例类型用 `InstanceType<typeof Child>`，配合 `useTemplateRef` 能拿到暴露的方法；`ComponentPublicInstance` 适合写通用工具函数。

## 三、工程取舍

| 写法                         | 运行时产物 | 类型精度 | 注意                  |
| ---------------------------- | ---------- | -------- | --------------------- |
| 运行时 `defineProps({})`     | 有声明     | 中       | 复杂类型需 `PropType` |
| 类型-only `defineProps<T>()` | 编译生成   | 高       | 不能引用本地变量      |
| `withDefaults`               | 生成默认值 | 高       | 对象/数组用工厂       |
| `generic="T"`                | 无额外产物 | 最高     | 需 Vue 3.3+           |
| `any` 兜底                   | 无         | 无       | 调用方失去提示        |

并非所有地方都值得上泛型。组件只服务两三种固定数据结构时，直接定义具体类型更易读；泛型适合表格、选择器、树这类真正通用的基础组件。

## 四、常见坑与验证

- `defineProps` 引用了本地定义的 interface 之外的值：编译报 "Unresolvable type reference"。把类型移到 `types.ts` 并 `import type` 引入。
- 对象默认值写成字面量：多个组件实例共享同一个数组引用，出现互相污染。用 `withDefaults(..., { list: () => [] })`，并在 Devtools 检查引用是否相同。
- 模板 ref 类型写成 `ref<HTMLElement>()` 但初始值为 `null`：严格模式下报错。用 `ref<HTMLElement | null>(null)` 或 `useTemplateRef`。
- emits 用字符串联合声明：事件参数退化为 `any[]`。改用元组语法，调用处会立刻暴露参数数量错误。
- 泛型组件在模板中传值推断失败：显式写 `<GenericList<User> :items="users" />`，或在 IDE 中悬停确认 `T` 是否被推断为 `unknown`。
- 忽略 `vue-tsc`：`vite build` 默认不做模板类型检查。把 `vue-tsc --noEmit` 加进 CI，才能发现模板里的字段拼写错误。
- `defineExpose` 暴露的方法在父级拿不到类型：模板 ref 只推断到组件公共实例。给子组件加 `defineExpose`，父级用 `InstanceType<typeof Child>` 就能看到方法签名。
