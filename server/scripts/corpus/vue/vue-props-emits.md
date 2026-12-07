---
title: 组件通信：props、emits 与 v-model
category: vue
tags: 组件通信, 单向数据流, 双向绑定, 类型安全
summary: 单向数据流下的父子通信与双向绑定
---

# 组件通信：props、emits 与 v-model

## 一、它解决什么问题

Vue 的组件边界默认是单向数据流：父组件通过 props 下发数据，子组件通过事件向上反馈。这个约束避免了"谁都改一份状态"的混乱，但也带来样板代码——每个输入组件都要写 `modelValue` prop、`update:modelValue` 事件，再在父级绑定。

`v-model` 就是这层样板代码的语法糖，`defineModel` 宏进一步把它收敛成一行。理解它们展开后的样子，才能在自定义组件、多个绑定和修饰符场景下不出错。

## 二、机制拆解

父组件写 `<MyInput v-model="name" />`，编译结果是 `<MyInput :model-value="name" @update:model-value="name = $event" />`。子组件声明 `defineProps<{ modelValue: string }>()` 和 `defineEmits<{ 'update:modelValue': [value: string] }>()`，在内部 `emit('update:modelValue', next)` 即完成闭环。`v-model:title` 则对应 `title` prop 与 `update:title` 事件。

`defineModel<string>()` 返回一个可读写 ref，读写自动落到上述 prop 和事件上，Vue 3.4 起稳定可用。props 对象本身是浅只读的，直接改基本类型 prop 会有开发期警告。

未声明的属性会作为 fallthrough attrs 落到根元素上，`class`、`style` 和事件监听都遵循这个规则；如果组件根节点是多个元素，Vue 无法决定挂载位置，会在开发期给出警告。需要精细控制时用 `useAttrs()` 配合 `defineOptions({ inheritAttrs: false })`，把属性显式绑到指定节点。

```vue
<!-- MyInput.vue -->
<script setup lang="ts">
const model = defineModel<string>({ required: true });
const emit = defineEmits<{ submit: [value: string] }>();

function onInput(e: Event) {
  model.value = (e.target as HTMLInputElement).value;
}
</script>

<template>
  <input :value="model" @input="onInput" @keyup.enter="emit('submit', model)" />
</template>
```

```vue
<!-- Parent.vue -->
<script setup lang="ts">
import { ref } from "vue";
import MyInput from "./MyInput.vue";
const name = ref("");
</script>

<template>
  <MyInput v-model="name" @submit="console.log('submit', $event)" />
</template>
```

若项目仍停留在 3.3，只能手写 prop + emit；两者行为一致，只是模板代码更多。

## 三、工程取舍

| 方式               | 样板代码 | 类型安全          | 适用场景                     |
| ------------------ | -------- | ----------------- | ---------------------------- |
| `defineModel`      | 最少     | 好                | 表单控件、可复用输入组件     |
| props + emits 手写 | 多       | 好                | 需要兼容旧版本或自定义事件名 |
| `provide/inject`   | 少       | 需 `InjectionKey` | 跨多层传递，不适合频繁变更   |
| Pinia              | 少       | 好                | 跨页面共享的全局状态         |

`v-model` 适合"子组件持有临时编辑态、确认后回传"的场景；如果子组件需要直接修改父级数据结构，说明状态本该提升到父级或 store，而不是继续加事件。`defineModel` 还支持具名绑定，`const title = defineModel<string>('title')` 对应父级的 `v-model:title`，多个字段可以各自独立，不必塞进一个对象。

## 四、常见坑与验证

- 子组件直接修改 props 对象内部字段：基本类型会警告，对象属性改动不报警但破坏单向数据流。开启 `vue/no-mutating-props` ESLint 规则可提前发现。
- 模板里写 camelCase：HTML 模板中 `:modelValue` 会被转成小写，必须用 `:model-value` 或 `v-model`。检查渲染后的 DOM 属性名即可确认。
- `emits` 未声明：事件会作为原生属性落到根元素上，出现重复触发或控制台警告。用 `defineEmits` 显式声明并检查 `inheritAttrs`。
- 对象类型 prop 的默认值写成字面量，多个实例共享同一引用。改用 `withDefaults(defineProps<Props>(), { list: () => [] })`。
- `v-model` 修饰符（`.trim`、`.number`）在自定义组件中需要 `defineModel` 的 `set` 转换或手动处理 `modelModifiers`，否则静默失效。打印 `props.modelModifiers` 验证。
- 事件名大小写写错：子组件 emit `update:modelValue`，父级却监听 `update:modelvalue`，绑定不会更新且没有明显报错。在 Devtools 的 Events 面板确认实际派发名。
