<template>
  <div class="ai-settings-page">
    <TopNav class="top" />
    <AiSettingsPanel />
  </div>
</template>

<script setup lang="ts">
import TopNav from '@/management/components/TopNav.vue'
// AI 设置面板与「用户中心 → AI 助手」共用同一份实现
import AiSettingsPanel from './AiSettingsPanel.vue'
</script>

<style lang="scss" scoped>
.ai-settings-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;

  .top {
    flex: none;
  }
}
</style>
