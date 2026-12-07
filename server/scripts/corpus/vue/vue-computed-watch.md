---
title: computed 与 watch 的差异与选择
category: vue
tags: 计算属性, 侦听器, 副作用, 缓存机制
summary: 缓存派生值与执行副作用的边界选择
---

# computed 与 watch 的差异与选择

## 一、它解决什么问题

`computed` 和 `watch` 都依赖响应式数据，但职责相反。`computed` 回答"由现有状态能推导出什么"，是一个有缓存的值；`watch` 回答"状态变化后要额外做什么"，是一段副作用。把请求、埋点、本地存储写进 `computed`，或者用 `watch` 去同步一个可以推导的值，都会让数据流变得难以追踪。

判断方法很简单：结果需要被模板或其他计算读取，就用 `computed`；结果是对外部的动作，就用 `watch`。如果既想读又想写，应该拆成"派生值 + 显式操作函数"，而不是用 `watch` 回写源数据。

## 二、机制拆解

`computed` 内部也是一个 effect，但带有 `dirty` 标记：依赖变化时调度器只把标记置脏，不立刻重算；真正读取 `.value` 时才重新求值，因此多次读取只算一次。`watch` 的 effect 配有调度器，依赖变化后按 `flush` 策略排队执行，并能拿到 `oldValue` 与 `newValue`。`watchEffect` 自动收集依赖，但没有旧值，适合"依赖哪些就执行哪些"的场景。

```vue
<script setup lang="ts">
import { ref, computed, watch } from "vue";

const keyword = ref("");
const list = ref<{ id: number; title: string }[]>([]);
const filtered = computed(() =>
  list.value.filter((item) => item.title.includes(keyword.value)),
);

watch(
  keyword,
  async (value, _old, onCleanup) => {
    const controller = new AbortController();
    onCleanup(() => controller.abort()); // 取消上一次请求，避免竞态
    const res = await fetch(`/api/search?q=${encodeURIComponent(value)}`, {
      signal: controller.signal,
    });
    list.value = await res.json();
  },
  { flush: "post" },
); // DOM 更新后再执行
</script>
```

`flush` 有三个取值：`pre`（默认，组件更新前）、`post`（更新后，能读新 DOM）、`sync`（同步，通常只用于调试）。异步回调里旧结果覆盖新结果，是搜索框最典型的 bug，`onCleanup` 就是官方给出的解法。

## 三、工程取舍

| 维度             | `computed` | `watch`               | `watchEffect`         |
| ---------------- | ---------- | --------------------- | --------------------- |
| 返回值           | 有，且缓存 | 无                    | 无                    |
| 是否自动收集依赖 | 是         | 否，需显式源          | 是                    |
| 能否拿到旧值     | 不涉及     | 能                    | 不能                  |
| 适合放请求/存储  | 不适合     | 适合                  | 适合                  |
| 执行时机控制     | 读取时     | `flush` + `immediate` | `flush` + `immediate` |
| 常见误用         | 内部改状态 | 回写被监听值          | 条件分支导致依赖丢失  |

`watch` 监听 `reactive` 对象时默认是深层侦听，监听大型对象要显式改成 getter，例如 `() => state.list`，否则任何字段变化都会触发回调。监听多个源时用数组写法 `watch([a, b], ([newA, newB], [oldA, oldB]) => ...)`，回调参数会按源顺序组成元组。`immediate: true` 会在创建时立即执行一次，此时 `oldValue` 是 `undefined`，不要拿它参与数值计算。

## 四、常见坑与验证

- 在 `computed` 里发请求或写 `localStorage`：页面刷新时缓存失效、重复请求，且 SSR 下会直接在服务端执行。检查 `computed` 函数体里有没有赋值或异步调用即可定位。
- `computed` 内修改自身依赖，造成无限循环或 "Maximum recursive updates" 警告。把写操作移到事件处理函数中。
- 监听整个 `reactive` 对象导致性能下降：现象是任意字段变化都触发回调。用 getter 精确到字段，或在回调里打印触发次数验证。
- `flush` 时机不对：默认 `pre` 阶段读不到更新后的 DOM。需要测量高度时改 `flush: 'post'` 或 `await nextTick()`。
- 异步竞态：快速输入时旧请求后返回覆盖新结果。用 `onCleanup` 中止请求，或在回调里比对当前 `keyword.value` 与本次参数。
