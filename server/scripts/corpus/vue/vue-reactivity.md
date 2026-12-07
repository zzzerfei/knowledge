---
title: Vue 3 响应式原理：Proxy 与依赖收集
category: vue
tags: 响应式, 代理, 依赖收集, 源码原理
summary: 从 Proxy 拦截到依赖收集的完整链路
---

# Vue 3 响应式原理：Proxy 与依赖收集

## 一、它解决什么问题

Vue 2 用 `Object.defineProperty` 逐个属性定义 getter/setter，这带来三个硬伤：新增或删除属性不会被追踪，数组下标赋值和 `length` 修改需要额外打补丁，`Map`、`Set` 这类集合类型完全无法代理。同时，组件初始化时会递归遍历整个 data 对象，深层大对象即使从没被渲染访问过，也要先付出遍历成本。

Vue 3 改用 `Proxy` 代理整个对象，把递归推迟到真正读取的那一刻：只有 `get` 被触发时，才判断返回值是不是对象，是就继续包一层 `reactive`。这样既覆盖了属性增删、数组索引和集合类型，又把初始化开销摊薄到访问路径上。

这套机制的核心其实不是 `Proxy` 本身，而是围绕它建立的依赖图：哪个 effect 读过哪个对象的哪个 key，必须精确记录，才能在写入时只通知真正关心它的人。

## 二、机制拆解

`reactive` 返回 `Proxy`，`get` 拦截器里调用 `track(target, key)` 把当前 `activeEffect` 塞进依赖集合，`set` 拦截器里调用 `trigger(target, key)` 取出集合并执行。依赖用三层结构保存：`WeakMap` 以原始对象为键，值是该对象各 key 的 `Map`，`Map` 的值是 effect 的 `Set`。使用 `WeakMap` 是为了对象被回收时依赖图能一起释放，避免内存泄漏。

嵌套 effect 靠 `effectStack` 维护：执行前 push 当前 effect，执行完 pop 并恢复外层。这也是组件渲染 effect 内部再调用 `watch` 时依赖不会串味的原因。

```ts
// mini-reactive.ts，可直接在 Vue 3 项目里运行
type Effect = () => void;
const targetMap = new WeakMap<object, Map<PropertyKey, Set<Effect>>>();
const effectStack: Effect[] = [];
let activeEffect: Effect | null = null;

export function effect(fn: Effect) {
  const runner = () => {
    effectStack.push(runner);
    activeEffect = runner;
    try {
      fn();
    } finally {
      effectStack.pop();
      activeEffect = effectStack.at(-1) ?? null;
    }
  };
  runner();
  return runner;
}

function track(target: object, key: PropertyKey) {
  if (!activeEffect) return;
  let depsMap = targetMap.get(target);
  if (!depsMap) targetMap.set(target, (depsMap = new Map()));
  let dep = depsMap.get(key);
  if (!dep) depsMap.set(key, (dep = new Set()));
  dep.add(activeEffect);
}

function trigger(target: object, key: PropertyKey) {
  targetMap
    .get(target)
    ?.get(key)
    ?.forEach((run) => run());
}

export function reactive<T extends object>(obj: T): T {
  return new Proxy(obj, {
    get(target, key, receiver) {
      track(target, key);
      return Reflect.get(target, key, receiver);
    },
    set(target, key, value, receiver) {
      const ok = Reflect.set(target, key, value, receiver);
      trigger(target, key);
      return ok;
    },
  });
}
```

真实实现还要处理 `readonly` 与 `shallow` 变体、数组方法的特殊分支、ref 自动解包、每次执行前清理旧依赖，以及调度器 scheduler。`effectScope` 则把一组 effect 收拢起来，便于整体停止。

## 三、工程取舍

| 用法              | 拦截粒度         | 开销               | 适用场景                   |
| ----------------- | ---------------- | ------------------ | -------------------------- |
| `reactive`        | 深层             | 首次访问逐层建代理 | 表单、配置等结构稳定的对象 |
| `shallowReactive` | 仅第一层         | 低                 | 大列表、第三方实例容器     |
| `ref`             | 单值 `.value`    | 极低               | 基本类型、需要整体替换     |
| `shallowRef`      | 仅 `.value` 替换 | 低                 | 不可变数据、图表实例       |
| `markRaw`         | 完全不代理       | 零                 | 地图、编辑器、SDK 对象     |

选择哪种形式，先看数据是否需要深层追踪，再看是否需要整体替换；两者都不确定时优先 `ref`，它的行为最可预测，也最容易在类型层面暴露问题。

## 四、常见坑与验证

- 解构 `reactive` 对象后视图不更新。现象是 `const { count } = state` 之后自增无效，因为拿到的是数值快照。定位时在模板打印 `state.count` 对比，或改用 `toRefs`。
- 整体替换代理变量。`let state = reactive({})` 之后 `state = reactive(next)` 会让模板仍指向旧代理。搜索赋值语句，确认没有对 reactive 变量重新赋值。
- 原始对象与代理混用。把 `toRaw(state)` 传给第三方库后，库内修改不会触发更新；排查时确认传出去的是代理还是原始对象。
- 深层对象放进 `shallowRef` 后修改内部字段不触发渲染，需要整体替换 `.value` 或调用 `triggerRef`。
- 开启 `app.config.performance = true`，配合 Vue Devtools 的组件渲染耗时，能快速判断更新是响应式触发还是父组件重渲染导致。
