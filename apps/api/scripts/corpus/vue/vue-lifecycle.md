---
title: 生命周期钩子与父子执行顺序
category: vue
tags: 生命周期, 组件通信, 渲染流程, 挂载
summary: 从 setup 到卸载的钩子顺序与边界
---

# 生命周期钩子与父子执行顺序

## 一、它解决什么问题

生命周期钩子回答的是"什么时候可以安全地做某件事"：什么时候能读 DOM、什么时候发请求、什么时候清理定时器和监听器。很多"元素是 null""内存泄漏""父组件拿不到子组件数据"的问题，本质上都是执行时机判断错了。

Vue 3 的钩子以 `onXxx` 形式在 `setup` 中注册，不再依赖选项对象的合并规则。理解顺序比记住名字更重要：挂载是由内向外，卸载是由外向内，更新则是父组件先进入 `beforeUpdate`，子组件完成 patch 后再回到父组件的 `updated`。另外要区分 `setup` 与 `created`：`setup` 在 `beforeCreate` 之前运行，此时没有 `this`，也拿不到模板 ref，把它当成 `created` 使用是另一类常见误判。

## 二、机制拆解

初次渲染的完整顺序是：父 `setup` → 父 `beforeMount` → 子 `setup` → 子 `beforeMount` → 子 `onMounted` → 父 `onMounted`。因为父组件必须等子节点真正插入容器后才能确认自己挂载完成，所以 `mounted` 是子先父后。

卸载时相反：父 `onBeforeUnmount` → 子 `onBeforeUnmount` → 子 `onUnmounted` → 父 `onUnmounted`。父组件先收到通知，再递归销毁子树，这样父级还有机会阻止或记录销毁过程。`KeepAlive` 包裹的组件不会走卸载，而是触发 `onDeactivated`，回来时触发 `onActivated`。

更新阶段同样有方向性：父组件 `beforeUpdate` 先执行，随后子组件重新渲染，子组件 `updated` 先完成，父组件 `updated` 最后执行。如果在父组件的 `updated` 里再次修改影响子组件的状态，很容易触发二次更新甚至循环，所以数据同步应尽量放在事件处理或 `watch` 中，而不是依赖 `updated` 做状态修复。

```vue
<!-- Parent.vue -->
<script setup lang="ts">
import { onMounted, onBeforeMount, onUnmounted, ref, nextTick } from "vue";
import Child from "./Child.vue";

const box = ref<HTMLElement | null>(null);
console.log("parent setup", box.value); // null

onBeforeMount(() => console.log("parent beforeMount"));
onMounted(async () => {
  console.log("parent mounted", box.value); // 已有 DOM
  await nextTick();
  console.log("after tick", box.value?.offsetHeight);
});
onUnmounted(() => console.log("parent unmounted"));
</script>

<template>
  <div ref="box">
    <Child />
  </div>
</template>
```

子组件里放同样的日志即可验证顺序。`onMounted` 只保证本组件及子组件已挂载，不保证异步组件加载完成；异步组件要用 `defineAsyncComponent` 的加载状态或 `Suspense` 的 `onResolve`。

## 三、工程取舍

| 需求             | 推荐时机                             | 原因                        |
| ---------------- | ------------------------------------ | --------------------------- |
| 读取元素尺寸     | `onMounted` 或 `await nextTick()`    | DOM 已插入                  |
| 依赖更新后的 DOM | `watch(..., { flush: 'post' })`      | 在 patch 之后执行           |
| 初始化请求       | `setup` 顶层或 `onMounted`           | 越早发起越快，但 SSR 需注意 |
| 清理副作用       | `onBeforeUnmount` / `onScopeDispose` | 保证实例销毁前执行          |
| 缓存页刷新数据   | `onActivated`                        | `onMounted` 只会执行一次    |

## 四、常见坑与验证

- 在 `setup` 顶层直接读模板 ref：一定是 `null`。现象是初始化报 `Cannot read properties of null`，把读取移到 `onMounted` 或 `await nextTick()` 后。
- `onMounted` 里 `await` 之后组件可能已卸载：此时再改状态会警告或写入无效实例。用 `getCurrentInstance()` 判空，或在异步结束后检查 `instance.isUnmounted`。
- 误以为父 `mounted` 先执行：在父子组件各打一条日志即可确认，子组件 `mounted` 更早。
- `KeepAlive` 页面切回来数据不刷新：`onMounted` 不再触发，改用 `onActivated`，并避免在 `onDeactivated` 中忘记清理轮询。
- SSR 环境没有 `onMounted`：服务端只执行 `setup`，浏览器 API 必须放进 `onMounted`，否则报 `window is not defined`。
