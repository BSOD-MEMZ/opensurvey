<template>
  <div class="create-page">
    <NavHeader />

    <div class="create-body">
      <TypeList :selectType="selectType" @selectTypeChange="onSelectTypeChange" />
      <CreateForm :selectType="selectType" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import NavHeader from './components/NavHeader.vue'
import TypeList from './components/TypeList.vue'
import CreateForm from './components/CreateForm.vue'

const selectType = ref<string>('normal')

const onSelectTypeChange = (type: string) => {
  selectType.value = type
}
</script>

<style lang="scss" scoped>
.create-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  /* 整页不滚动：顶栏固定，两栏各自滚，避免出现一条贴着窗口边的长滚动条 */
  overflow: hidden;
  background-color: var(--sk-surface);
}

/* 顶栏独立占一行（原来它被塞在左侧 560px 栏里，跟列表页的 TopNav 完全两套东西） */
.create-body {
  display: flex;
  flex: 1;
  min-height: 0;
}
</style>
