---
title: Composition API 与逻辑复用
category: vue
tags: 组合式, 逻辑复用, 组合函数, 作用域
summary: 用组合式函数替代 mixin 的复用方式
---

# Composition API 与逻辑复用

## 一、它解决什么问题

Options API 时代，跨组件复用逻辑主要靠 mixin。mixin 的问题很具体：所有字段被摊平合并进组件，命名冲突时后者静默覆盖；数据、方法、生命周期来自哪个 mixin 看不出来；mixin 之间还会隐式依赖彼此的属性。项目一大，"这个 `loading` 到底是谁定义的"就成了日常问题。

Composition API 把复用单元变成普通函数：输入是参数，输出是显式的响应式引用和操作函数，来源一目了然。逻辑可以按功能而不是按选项类型组织，一个 `useXxx` 函数内部可以自由组合 `ref`、`computed`、生命周期钩子和依赖注入。

## 二、机制拆解

`setup` 在 `beforeCreate` 之前执行，此时组件实例已创建但尚未挂载。在 `setup` 同步执行期间，Vue 会设置全局的当前实例，`onMounted`、`provide`、`inject` 等 API 正是依赖这个上下文把逻辑挂到当前组件上。因此组合函数必须在 `setup` 或另一个组合函数中同步调用，异步回调里再调用生命周期注册会失效。

`effectScope` 用于把一组 effect 打包，典型场景是全局 store 或手动创建的长生命周期逻辑：组件卸载后仍要运行，但需要能整体停止。`onScopeDispose` 注册清理函数，scope 停止时统一执行。

```ts
// composables/useMouse.ts
import { ref, onMounted, onScopeDispose, getCurrentScope } from "vue";

export function useMouse() {
  const x = ref(0);
  const y = ref(0);
  const onMove = (e: MouseEvent) => {
    x.value = e.clientX;
    y.value = e.clientY;
  };

  onMounted(() => window.addEventListener("mousemove", onMove));
  onScopeDispose(() => window.removeEventListener("mousemove", onMove));

  return { x, y };
}

// 脱离组件树、可整体停止的逻辑
export function createTicker(interval = 1000) {
  const scope = effectScope();
  const ticks = ref(0);
  scope.run(() => {
    const timer = setInterval(() => ticks.value++, interval);
    onScopeDispose(() => clearInterval(timer));
  });
  return { ticks, stop: () => scope.stop() };
}
```

`getCurrentScope()` 可以用来判断当前是否处在可清理的作用域内，必要时给出开发期警告。

## 三、工程取舍

| 方案       | 来源是否清晰 | 命名冲突   | 类型推导 | 额外层级       |
| ---------- | ------------ | ---------- | -------- | -------------- |
| mixin      | 差           | 会静默覆盖 | 弱       | 无             |
| 无渲染组件 | 中           | 不会       | 中       | 多一层组件     |
| 组合函数   | 好           | 不会       | 强       | 无             |
| 全局 store | 好           | 不会       | 强       | 状态被全局共享 |

组合函数适合"有状态但不需要全局共享"的逻辑，例如鼠标位置、表单校验、请求封装。真正跨页面共享的数据应放 Pinia，否则每次调用都会创建一份独立状态，容易误以为改了全局。

判断是否该抽成组合函数，可以看这段逻辑是否同时包含状态、副作用和清理；只有纯计算就写成普通工具函数，不需要 `ref`。组合函数也不宜嵌套过深，超过三层的返回值解构会让依赖关系重新变得模糊。

## 四、常见坑与验证

- 在 `setTimeout` 或 `then` 里调用 `onMounted`：控制台出现 "no active component instance" 警告。确保生命周期注册发生在 `setup` 同步阶段。
- 组合函数返回值被解构后丢响应性：`const { x } = useMouse()` 拿到的是普通值。检查调用处是否解构，改为 `const { x } = toRefs(...)` 或直接保留对象。
- 事件监听未清理：多次进出页面后回调叠加。用 `onScopeDispose` 或 `onBeforeUnmount` 移除，并在 Devtools 的 Performance 面板观察监听器数量。
- `effectScope` 只创建不 `stop`：定时器持续运行，组件卸载后仍在打日志。确认 `stop` 在路由离开或卸载时被调用。
- 组合函数内部使用 `inject` 却在外层未提供：报 "injection not found"。给 `inject` 传默认值或明确的 `InjectionKey`，并在应用入口检查 `app.provide`。
