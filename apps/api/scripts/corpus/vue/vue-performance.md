---
title: 渲染性能：v-memo、shallowRef 与虚拟列表
category: vue
tags: 性能优化, 渲染, 大列表, 响应式开销
summary: 减少无效渲染与响应式开销的三板斧
---

# 渲染性能：v-memo、shallowRef 与虚拟列表

## 一、它解决什么问题

页面卡顿通常来自两处：一是响应式系统把大量不需要观察的数据也包成了深层代理，二是数据变化导致整棵子树重新 patch。前者表现为内存占用高、初始化慢，后者表现为输入延迟、滚动掉帧。两类问题要分开处理。

Vue 提供了几个成本较低的杠杆：`shallowRef` 只观察 `.value` 替换，`markRaw` 完全跳过代理，`v-memo` 让编译器在依赖未变时复用整段 VNode，虚拟列表则把渲染节点数量从"数据总量"降到"可视区域"。它们不是银弹，需要先确认瓶颈在哪一层。

## 二、机制拆解

`shallowRef` 的依赖只挂在 `.value` 上，内部对象的字段变化不会触发更新，适合"整体替换"的不可变数据。`markRaw` 给对象打上跳过标记，之后即使被放进 `reactive` 也不会转成代理，常用于图表实例、地图对象、第三方 SDK。

`v-memo` 接收依赖数组，编译后会在 patch 前比较数组，全部相等就跳过该子树。它必须与 `v-for` 的 `key` 配合，否则复用会串行。虚拟列表则根据滚动容器高度和行高计算可见区间，只渲染区间内的行。

`v-memo` 的比较是浅比较，依赖数组里放对象引用时，只要引用不变就不会重渲染，这与 `computed` 的响应式缓存逻辑不同。虚拟列表的滚动事件建议用 `requestAnimationFrame` 节流，避免每一帧都触发区间重算和大量节点更新。

```vue
<!-- 错误：深层响应式 + 每行都重渲染 -->
<script setup lang="ts">
import { reactive } from "vue";
const rows = reactive(
  Array.from({ length: 5000 }, (_, i) => ({ id: i, text: `row-${i}` })),
);
</script>

<template>
  <div v-for="row in rows" :key="row.id">{{ row.text }}</div>
</template>
```

```vue
<!-- 正确：浅层引用 + 记忆化 + 可视区裁剪 -->
<script setup lang="ts">
import { shallowRef, computed, ref, markRaw } from "vue";

type Row = { id: number; text: string };
const rows = shallowRef<Row[]>(
  Array.from({ length: 5000 }, (_, i) => ({ id: i, text: `row-${i}` })),
);
const scrollTop = ref(0);
const rowHeight = 32;
const visibleCount = 20;
const visible = computed(() => {
  const start = Math.floor(scrollTop.value / rowHeight);
  return rows.value.slice(start, start + visibleCount);
});
const chart = markRaw({ destroy() {} }); // 第三方实例不参与代理
function replaceRows(next: Row[]) {
  rows.value = next; // 整体替换才触发
}
</script>

<template>
  <div
    class="viewport"
    :style="{ height: `${rowHeight * visibleCount}px` }"
    @scroll="scrollTop = $event.target.scrollTop"
  >
    <div :style="{ transform: `translateY(${scrollTop}px)` }">
      <div v-for="row in visible" :key="row.id" v-memo="[row.text]">
        {{ row.text }}
      </div>
    </div>
  </div>
</template>
```

## 三、工程取舍

| 手段         | 降低什么       | 代价                   | 适用                 |
| ------------ | -------------- | ---------------------- | -------------------- |
| `shallowRef` | 代理与依赖开销 | 内部修改不更新         | 大数组、整体替换     |
| `markRaw`    | 深层代理       | 失去响应性             | 图表、编辑器实例     |
| `v-memo`     | 子树 patch     | 依赖漏写会不更新       | 纯展示的长列表行     |
| 虚拟列表     | DOM 数量       | 高度测量与滚动逻辑复杂 | 上千行、等高或可测量 |
| `v-once`     | 一次性静态内容 | 永久不更新             | 完全静态区块         |

`v-memo` 的收益只在子树足够重时明显；如果一行只有两个文本节点，直接渲染往往更快。虚拟列表也不是越多越好，行高不固定时需要测量缓存，复杂度会明显上升。

## 四、常见坑与验证

- `v-memo` 依赖数组漏字段：数据变了但某行不更新。临时把依赖改成 `[row]` 或去掉 `v-memo` 对比，即可确认是否漏项。
- `v-memo` 与 `v-for` 写在同一元素上却缺 `key`：出现复用错位。确保 `:key` 唯一且稳定。
- `shallowRef` 存数组后 `push` 不更新：现象是列表不增行。改为整体赋值或调用 `triggerRef`。
- 虚拟列表滚动白屏：容器高度、`translateY` 偏移与 `scrollTop` 计算不一致。打印 `start`、`end` 与渲染节点数，检查是否越界。
- 没测量就优化：用 Performance 面板录制一次交互，确认耗时在 patch 还是 JS 计算；Vue Devtools 的组件渲染耗时能指出具体组件。
