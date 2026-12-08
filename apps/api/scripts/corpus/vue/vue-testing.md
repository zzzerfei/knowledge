---
title: 组件测试：Vitest 与 Testing Library
category: vue
tags: 单元测试, 组件测试, 测试策略, 异步
summary: 以用户行为为中心测试交互与异步
---

# 组件测试：Vitest 与 Testing Library

## 一、它解决什么问题

组件测试要回答两个问题：渲染结果是否符合预期，交互后状态是否按预期变化。基于实现细节的测试（直接读组件内部 `data`、断言私有方法调用）会在重构时大量失效，却又抓不到真实回归。以用户视角断言可见文本和可访问角色，测试更稳定，也更能说明需求。

Vitest 提供与 Vite 一致的转换、mock 和断言能力；`@testing-library/vue` 负责渲染组件并按角色、文本查询 DOM。两者组合可以覆盖大部分交互逻辑，真正的浏览器行为再交给 Playwright 这类端到端测试。

## 二、机制拆解

`render(Component, { props, global })` 会在 jsdom 或 happy-dom 中挂载组件，返回查询工具。查询优先用 `getByRole`、`getByLabelText`，它们贴近无障碍语义，不依赖 class 或 DOM 层级。交互用 `userEvent` 模拟真实点击与输入，它返回 Promise，必须 `await`，否则断言会跑在更新之前。

异步逻辑分两类：组件内部的 Promise 用 `findByText` 等待元素出现；需要手动推进的用 `flushPromises`。模块依赖用 `vi.mock` 替换，注意它会被提升到文件顶部。

测试环境还要在 `vitest.config.ts` 里指定 `environment: 'happy-dom'` 或 `jsdom`，并引入 `@testing-library/jest-dom` 注册 `toBeInTheDocument` 等断言。组件用到的全局指令、路由和状态库需要在 `global` 配置中补齐，否则挂载阶段就会失败。

```vue
<!-- Counter.vue -->
<script setup lang="ts">
import { ref } from "vue";
const props = withDefaults(defineProps<{ step?: number }>(), { step: 1 });
const count = ref(0);
</script>

<template>
  <button @click="count += props.step">计数：{{ count }}</button>
</template>
```

```ts
// Counter.test.ts
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/vue";
import userEvent from "@testing-library/user-event";
import Counter from "./Counter.vue";
import UserCard from "./UserCard.vue";

vi.mock("@/api/user", () => ({
  fetchUser: vi.fn().mockResolvedValue({ name: "Ada" }),
}));

describe("Counter", () => {
  it("按步长累加", async () => {
    render(Counter, { props: { step: 2 } });
    const btn = screen.getByRole("button", { name: /计数/ });
    await userEvent.click(btn);
    expect(btn).toHaveTextContent("计数：2");
  });
});

it("异步加载用户名", async () => {
  render(UserCard);
  expect(await screen.findByText("Ada")).toBeInTheDocument();
});
```

`getBy*` 找不到会立即抛错，适合同步内容；`findBy*` 会轮询等待，适合请求返回后的渲染。

## 三、工程取舍

| 方案              | 依赖 DOM 结构 | 可读性          | 速度 | 适用                 |
| ----------------- | ------------- | --------------- | ---- | -------------------- |
| `@vue/test-utils` | 中，可访问 vm | 熟悉 Vue 的团队 | 快   | 需要操作组件实例     |
| Testing Library   | 低            | 接近用户行为    | 快   | 交互与可访问性       |
| 快照测试          | 高            | 差，diff 噪音大 | 快   | 稳定的纯展示组件     |
| Playwright        | 无            | 好              | 慢   | 跨页流程、真实浏览器 |

不必追求覆盖率数字。优先覆盖用户会走的路径、边界条件和曾经出过 bug 的分支；纯样式和第三方库内部行为不值得写组件测试。

测试文件建议与组件同目录，命名为 `*.spec.ts` 或 `*.test.ts`，由 Vitest 的 `include` 配置统一收集。组件内部依赖的接口、路由和 store 尽量在测试入口 mock 掉，让用例只验证当前组件的行为，避免一个接口变更导致大面积失败。

## 四、常见坑与验证

- 忘记 `await userEvent.click`：断言先执行，看到的是旧文本。测试偶发失败时先检查所有交互是否被 await。
- 异步请求未完成就断言：报 "Unable to find element"。改用 `findByText` 或 `await flushPromises()`，并在测试里确认 mock 已返回。
- 组件依赖全局插件：`render` 时未传 `global.plugins`，报找不到 router 或 pinia。用 `global: { plugins: [router, createPinia()] }`，或写一个统一的 `renderWithPlugins`。
- `vi.mock` 工厂引用外部变量：因提升机制报 "Cannot access before initialization"。把 mock 数据写在工厂内部，或用 `vi.hoisted`。
- `Teleport` 内容不在 `screen` 中：弹窗渲染到 `body` 之外。给 `render` 传 `attachTo: document.body`，或直接查询 `document.body`。
- 使用 `vi.useFakeTimers()` 后 `userEvent` 卡住：两者都接管定时器。调用 `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`，或把假定时器限制在具体用例内。
