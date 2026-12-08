---
title: 插槽与作用域插槽
category: vue
tags: 插槽, 组件设计, 作用域, 渲染
summary: 用插槽把结构控制权交还给调用方
---

# 插槽与作用域插槽

## 一、它解决什么问题

当组件既要封装行为、又要允许调用方决定结构时，纯 props 就不够了。典型例子是列表、弹窗、表格：组件负责数据、滚动、键盘交互，但每一行长什么样、弹窗头部放什么按钮，只有调用方知道。把所有可能性做成 props 会让组件迅速膨胀。

插槽把"结构"作为参数传进来。作用域插槽更进一步：子组件把自己的内部数据（如 `item`、`index`、`loading`）作为参数回传给插槽内容，调用方既能控制结构，又能拿到渲染所需的数据。

## 二、机制拆解

模板中的 `<slot>` 在编译后变成对 `this.$slots.default?.()` 的调用，插槽本质是返回 VNode 的函数。具名插槽对应 `$slots.header`，作用域插槽则是带参数的函数。正因为插槽内容在父组件的作用域中编译，它默认访问不到子组件的内部变量，必须通过 `v-slot="slotProps"` 接收子组件显式抛出的数据。

`useSlots()` 在 `script setup` 中获取插槽对象，适合需要判断"调用方是否提供了某个插槽"的场景。`renderSlot` 是底层渲染函数，一般在手写 render 时使用。

```vue
<!-- DataList.vue -->
<script setup lang="ts" generic="T">
import { useSlots } from "vue";

defineProps<{ items: T[]; loading?: boolean }>();
const slots = useSlots();
</script>

<template>
  <ul>
    <li v-for="(item, index) in items" :key="index">
      <slot name="item" :item="item" :index="index">
        <!-- 默认内容：调用方不传时展示 -->
        {{ item }}
      </slot>
    </li>
  </ul>
  <slot v-if="loading" name="loading">加载中...</slot>
  <p v-if="!items.length && !slots.empty">暂无数据</p>
  <slot v-else-if="!items.length" name="empty" />
</template>
```

```vue
<!-- 调用方 -->
<DataList :items="users" loading>
  <template #item="{ item, index }">
    <span>{{ index + 1 }}. {{ item.name }}</span>
  </template>
  <template #empty>还没有用户</template>
</DataList>
```

注意 `#item` 的解构参数来自子组件的 `slot` 标签，命名必须一致。

## 三、工程取舍

| 方案             | 结构控制权 | 数据来源   | 额外开销         |
| ---------------- | ---------- | ---------- | ---------------- |
| props 传配置     | 子组件固定 | 父级       | 组件复杂度高     |
| 普通插槽         | 父级       | 父级作用域 | 低               |
| 作用域插槽       | 父级       | 子组件回传 | 每次渲染创建函数 |
| 手写 render 函数 | 完全自由   | 任意       | 可读性差         |

作用域插槽的函数会在父组件更新时重新创建，列表很大时可能带来额外开销。若每行结构简单、数据固定，直接用 props 渲染反而更快；插槽更适合结构差异大、需要调用方定制的场景。

插槽的编译产物是函数，父组件每次渲染都会重新创建这些函数，传给插槽的对象字面量也会产生新引用。若在插槽里再包一层 `v-for`，要确保 key 稳定，否则复用会失效，表现为输入框内容跟着行错位。

## 四、常见坑与验证

- 解构到 `undefined`：`#item="{ user }"` 但子组件抛的是 `item`，控制台报 `Cannot read properties of undefined`。对照子组件 `<slot>` 上的属性名检查。
- 认为插槽内容能访问子组件变量：不能，除非通过 slot props 传递。现象是模板里 `item` 未定义，检查编译作用域即可确认。
- 用 `$slots.header` 判断插槽存在，但父级用 `v-if` 动态控制：插槽函数存在但内容为空。改用 `useSlots()` 并配合渲染结果或显式 props 控制。
- 具名插槽简写冲突：`#default` 与默认插槽混用、或在同一组件上重复使用 `v-slot` 会编译报错。每个 `<template>` 只绑定一个插槽名。
- 插槽内容更新导致父组件整体重渲染：把插槽内容抽成独立组件，或用 `v-memo` 限制更新范围，再对比渲染耗时验证。
