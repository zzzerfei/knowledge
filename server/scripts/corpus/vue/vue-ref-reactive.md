---
title: ref 与 reactive 的使用边界
category: vue
tags: 响应式, 组合式, 最佳实践, 类型推导
summary: 何时用 ref、何时用 reactive 的判定标准
---

# ref 与 reactive 的使用边界

## 一、它解决什么问题

`ref` 和 `reactive` 都能创建响应式数据，但约束完全不同。`ref` 把值包在 `{ value }` 里，因此能承载基本类型，也能整体替换；`reactive` 返回 `Proxy`，访问属性更自然，却不能替换引用，解构后还会丢失响应性。团队里大量"数据不更新"的问题，根源不是 API 不会用，而是一开始选错了容器。

选择标准可以归结为三条：需不需要整体替换、需不需要解构、需不需要把变量传出模块。任意一条为"是"，优先 `ref`；只有对象结构稳定、始终以属性方式访问、并且需要把一组字段作为一个整体传递时，`reactive` 才更顺手。

## 二、机制拆解

`ref` 是一个带 getter/setter 的类实例，读写 `.value` 时分别调用 track 与 trigger。传入对象时，`ref` 内部会用 `toReactive` 把对象转成 `reactive`，所以 `ref({})` 是深层响应式；若只想监听引用替换，用 `shallowRef`。`reactive` 则直接返回 `Proxy`，模板里访问 `state.count` 与普通对象无异。

下面这段代码覆盖了三种典型写法：

```vue
<script setup lang="ts">
import { ref, reactive, toRefs, shallowRef, triggerRef } from "vue";

const count = ref(0);
const form = reactive({ name: "", age: 18 });
const { name, age } = toRefs(form); // 解构后仍是 ref，保持响应性

const bigTree = shallowRef<{ id: number; children: unknown[] }>({
  id: 1,
  children: [],
});
function patchTree() {
  bigTree.value.children.push({ id: 2 }); // 不会触发更新
  triggerRef(bigTree); // 手动触发
}
function replaceTree(next: typeof bigTree.value) {
  bigTree.value = next; // 推荐：整体替换
}

function reset() {
  count.value = 0;
  Object.assign(form, { name: "", age: 18 }); // 不要整体替换 form
}
</script>

<template>
  <p>{{ count }} / {{ name }} / {{ age }}</p>
</template>
```

模板会自动解包顶层的 ref，所以写 `count` 而不是 `count.value`；但在 script、数组、`Map` 以及函数参数里不会自动解包。

`toRef` 用于把单个属性转成 ref，即使属性当前不存在也能保持连接；`toRefs` 适合整体解构。把 ref 放进 `reactive` 对象时，访问该属性会自动解包，但通过数组或 `Map` 访问不会，这种不一致是排查响应式问题时最容易被忽略的细节。

## 三、工程取舍

| 维度              | `ref`           | `reactive`                   |
| ----------------- | --------------- | ---------------------------- |
| 基本类型          | 支持            | 不支持                       |
| 整体替换          | 直接改 `.value` | 丢失代理，视图不更新         |
| 解构使用          | `toRefs` 后安全 | 默认丢失响应性               |
| 模板写法          | 自动解包        | 直接属性访问                 |
| 类型推导          | `Ref<T>` 明确   | `UnwrapNestedRefs<T>` 较复杂 |
| 传参给 composable | 推荐            | 容易把代理和原始对象混淆     |

一个常见反例是 `const state = reactive({ list: [] })`，然后在请求回调里 `state = reactive(res.data)`，模板仍指向旧代理。改成 `ref` 后 `state.value = res.data` 才是正确做法。

## 四、常见坑与验证

- 在 script 里忘记 `.value`：现象是赋值后视图不变，甚至把 ref 对象整个赋进去。TypeScript 往往能第一时间报错；在 Devtools 里看到 `RefImpl` 也说明少写了 `.value`。
- 解构 `reactive`：`const { age } = form` 得到数字快照。定位时在控制台改 `form.age`，若数据变了但页面没变，就是解构问题，改用 `toRefs`。
- 整体替换 `reactive` 变量：`state = { ... }` 后所有依赖旧代理的模板失效。搜索赋值语句确认没有重新赋值。
- 把 `ref` 放进数组或 `Map`：`list[0]` 拿到的是 ref 本身，模板不会替你解包，需要写 `.value` 或改用 `reactive` 数组。
- `ref` 与 `shallowRef` 混用：大对象用 `shallowRef` 后修改内部字段不触发更新，需要重新赋值或 `triggerRef`。用 Devtools 的更新高亮可以确认是哪一层没触发。
- 在 `reactive` 对象里嵌套 `ref`：通过属性访问会自动解包，但把它取出来传给函数后又是 ref，调用方容易多写或少写 `.value`。统一在边界处 `toRaw` 或明确约定类型。
