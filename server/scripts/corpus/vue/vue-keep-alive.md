---
title: KeepAlive 缓存与组件激活
category: vue
tags: 缓存, 组件, 生命周期, 路由
summary: 缓存实例、控制淘汰与激活时机的实践
---

# KeepAlive 缓存与组件激活

## 一、它解决什么问题

在标签页、路由页之间切换时，组件默认会被销毁再重建：表单内容丢失、列表滚动位置回到顶部、已加载的数据重新请求。`KeepAlive` 把组件实例留在内存里，切走时只做失活，切回时复用原实例和 DOM。

它解决的是"状态与 DOM 都要保留"的场景。如果只是数据需要保留，把状态提升到 Pinia 更轻；如果只是避免重复请求，加一层缓存也可以。`KeepAlive` 的代价是内存和"旧状态"风险，必须配合淘汰策略与激活时刷新。

还有一类隐性问题：缓存组件内部的 `watch`、定时器和 WebSocket 在失活后仍然存活。它们不会因为 DOM 被移除而自动停止，需要在 `onDeactivated` 里主动暂停，否则切走的页面仍在后台消耗资源。

## 二、机制拆解

`KeepAlive` 是抽象组件，本身不渲染 DOM。它缓存第一个子节点的 VNode，键优先取子组件的 `key`，否则取组件类型。命中缓存时直接复用实例，不重新执行 `setup` 和 `onMounted`，只触发 `onActivated`；离开时触发 `onDeactivated`。

`include` / `exclude` 按组件 `name` 匹配，`max` 控制缓存上限并按 LRU 淘汰最久未使用的实例。使用 `<script setup>` 时必须通过 `defineOptions({ name: 'UserList' })` 显式声明名字，否则 `include` 匹配不到。

缓存的键不只看组件名：同一组件在不同路由下会被视为同一类型，若没有额外 `key`，后进入的页面会复用前一个实例的数据。`max` 触发淘汰时，被淘汰的组件才真正卸载并执行 `onUnmounted`，所以不能假设每次 `onDeactivated` 都会对应一次销毁。

```vue
<!-- App.vue -->
<script setup lang="ts">
import { KeepAlive } from "vue";
</script>

<template>
  <router-view v-slot="{ Component, route }">
    <KeepAlive :include="['UserList', 'OrderList']" :max="4">
      <component :is="Component" :key="route.name" />
    </KeepAlive>
  </router-view>
</template>
```

```vue
<!-- UserList.vue -->
<script setup lang="ts">
import { ref, onActivated, onDeactivated, onMounted } from "vue";

defineOptions({ name: "UserList" });
const list = ref<string[]>([]);

async function load() {
  list.value = await fetch("/api/users").then((r) => r.json());
}

onMounted(load); // 只在首次创建时执行
onActivated(() => {
  console.log("activated"); // 每次切回都执行，可在这里刷新
});
onDeactivated(() => {
  console.log("deactivated"); // 切走时暂停轮询等
});
</script>

<template>
  <ul>
    <li v-for="u in list" :key="u">{{ u }}</li>
  </ul>
</template>
```

`onActivated` 在首次挂载时也会执行一次（在 `onMounted` 之后），不要把"仅首次"的逻辑放进去。

## 三、工程取舍

| 方案                | 保留 DOM | 保留状态 | 内存成本 | 适用           |
| ------------------- | -------- | -------- | -------- | -------------- |
| `KeepAlive`         | 是       | 是       | 高       | 表单页、长列表 |
| 状态提升到 Pinia    | 否       | 是       | 低       | 只需保留数据   |
| 路由参数 + 重新请求 | 否       | 否       | 低       | 可接受重建     |
| 手动缓存 VNode      | 是       | 是       | 高       | 高度定制场景   |

| 配置      | 作用             | 注意                   |
| --------- | ---------------- | ---------------------- |
| `include` | 只缓存匹配组件   | 依赖组件 `name`        |
| `exclude` | 排除匹配组件     | 优先级高于 include     |
| `max`     | LRU 上限         | 超出后销毁最久未用实例 |
| `:key`    | 区分同组件多实例 | 不同路由复用组件时必加 |

## 四、常见坑与验证

- `include` 不生效：`<script setup>` 没有显式 `name`。用 Devtools 查看组件名是否为匿名，补上 `defineOptions({ name })`。
- 多个详情页共用缓存：同一个组件类型只缓存一份，后打开的页面显示上一个的数据。给 `component` 绑定 `:key="route.fullPath"`。
- 缓存无限增长：未设置 `max`，长期使用内存上涨。观察 Performance 内存曲线，按业务设置上限。
- 切回页面数据不刷新：`onMounted` 不再执行。把刷新逻辑移到 `onActivated`，并避免每次激活都全量请求。
- 失活后定时器仍在跑：`onDeactivated` 忘记清理，控制台持续输出。在 `onDeactivated` 中暂停轮询，`onActivated` 中恢复。
