<template>
  <div class="question-config">
    <div class="question-config-wrapper">
      <!-- 说清楚这些限制在哪儿生效：编辑器预览不会拦人，避免用户以为"配了没效果" -->
      <div class="setting-tip">
        <i-lucide-triangle-exclamation-point class="tip-icon" />
        <span>
          下面的访问密码 / 白名单 / 答题时段等限制，只在<strong>发布后的真实链接</strong>上生效，
          编辑器里的「预览」不会拦截。配置完可以点右上角「发布」，再用真实链接自查一遍。
        </span>
      </div>

      <div class="question-config-main">
        <section v-for="form of formConfigList" :key="form.key" class="config-item">
          <h3 class="config-title">
            <span>{{ form.title }}</span>
          </h3>

          <!-- 考试设置：整块给足宽度，别塞进 200px 标签 + 剩余宽度的两栏里 -->
          <div v-if="form.key === 'examConfig'" class="config-body config-body--wide">
            <SetterField
              :form-config-list="form.formList"
              :module-config="baseConf"
              :custom-components="{ WhiteList, ExamScorePanel }"
              @form-change="handleFormChange"
            />
          </div>

          <!-- 其它设置：左标签 184px（够放最长的「自动填充上次答案」不换行）
               + 右控件自适应；容器窄于 640 时整体改成上下排（见样式里的 @container 查询） -->
          <div v-else class="config-body">
            <SetterField
              class="question-config-form"
              label-position="left"
              label-width="184px"
              :form-config-list="form.formList"
              :module-config="baseConf"
              :custom-components="{ WhiteList, ExamScorePanel }"
              @form-change="handleFormChange"
            />
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, toRef } from 'vue'
import { useEditStore } from '@/management/stores/edit'

import baseConfig from '@/management/pages/edit/setterConfig/baseConfig'
import baseFormConfig from '@/management/pages/edit/setterConfig/baseFormConfig'
import SetterField from '@/management/pages/edit/components/SetterField.vue'

import WhiteList from './components/WhiteList.vue'
import ExamScorePanel from './components/ExamScorePanel.vue'

const editStore = useEditStore()
const { schema, changeSchema } = editStore
const baseConf = toRef(schema, 'baseConf')

const baseConfigWithFormList = baseConfig.map((item) => ({
  ...item,
  formList: item.formList.map((key) => (baseFormConfig as any)[key]).filter((config) => !!config)
}))
const formConfigList = ref<Array<any>>(baseConfigWithFormList)

const handleFormChange = ({ key, value }: any) => {
  changeSchema({
    key: `baseConf.${key}`,
    value: value
  })
}
</script>

<style lang="scss" scoped>
/*
 * 这一页原来是从上游继承的「固定 785px + 居中」写法，问题有两个：
 *   1. .question-config 的 min-width:1080px 让页面在 <1080 的视口里横向溢出；
 *   2. 真正的内容容器被写死 785px，而考试设置里的表格内部是
 *      「32 + 弹性标题 + 320 + 130 + 间距」，光固定部分就要 520px，剩下的标题列被压成 0；
 *      同时外层 el-form-item 还用 200px 的 label 宽度，控件区只剩 400 出头 → 直接挤爆。
 *
 * 现在改成：外层用容器查询（container query）按「可用宽度」自适应，
 * 宽度够就宽版两栏、不够就单栏，任何一档都不会横向溢出。
 */
.question-config {
  width: 100%;
  height: 100%;
  display: flex;
  justify-content: center;
  padding: 40px 24px 56px;
  overflow-y: auto;
}

.question-config-wrapper {
  width: 100%;
  max-width: 860px;
  min-width: 0;
  /* 让下面的 @container 查询以「内容盒」为准 */
  container-type: inline-size;
  container-name: settingPanel;
}

.setting-tip {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 18px;
  padding: 12px 16px;
  font-size: 13px;
  line-height: 1.6;
  color: #8a6d3b;
  background: #fdf6ec;
  border: 1px solid #f5e2c4;
  border-radius: var(--sk-r-lg, 18px);

  .tip-icon {
    margin-top: 2px;
    flex: none;
  }

  strong {
    color: #b8860b;
  }
}

.config-item {
  position: relative;
  margin-bottom: 18px;
  padding: 20px 24px 24px;
  /* 玻璃卡片：不再是一整块死白，背景能透上来 */
  background: var(--sk-glass, rgba(255, 255, 255, 0.72));
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: var(--sk-r-lg, 18px);
  box-shadow: 0 8px 26px rgba(68, 68, 102, 0.1);

  .config-title {
    margin: 0 0 18px;
    padding-bottom: 12px;
    font-size: 16px;
    font-weight: 700;
    color: var(--sk-ink, #444466);
    text-align: left;
    border-bottom: 1px dashed var(--sk-line, #e6e9f2);

    span {
      position: relative;

      /* 下面那条青色下划线原来是 top:34px 的绝对定位，行高一变就会跟标题脱开 */
      &:after {
        position: absolute;
        left: 0;
        bottom: -14px;
        width: 100%;
        height: 3px;
        border-radius: var(--sk-r-pill);
        background-color: var(--sk-teal, #77eedd);
        content: '';
      }
    }
  }

  .config-body {
    min-width: 0;
  }

  /* 考试设置：内部是自适应的表格，不需要额外缩进 */
  .config-body--wide {
    :deep(.el-form-item) {
      margin-bottom: 0;
    }

    :deep(.el-form-item__content) {
      margin-left: 0 !important;
    }
  }
}

/*
 * 表单控件区的地基修复：
 * SetterField 出来的 el-form-item 默认 label 宽度来自 el-form 的 label-width。
 * 这里统一把 label 定宽 150px 并禁止换行（原来 200px 太宽、100px 太窄，
 * 而「自动填充上次提交内容」这类长标签在窄宽度下会折成两行，把行高撑开、
 * 与右侧控件错位 —— 这也是"布局炸了"的一部分）。
 */
.question-config-form {
  :deep(.el-form-item) {
    display: flex;
    align-items: flex-start;
    margin-bottom: 18px;

    &:last-child {
      margin-bottom: 0;
    }
  }

  :deep(.el-form-item__label) {
    flex: none;
    white-space: nowrap;
    /* 标签列定宽 184px，但 ElFormItem 还是会给 label 塞内边距，
       这里显式给足宽度并允许内部文字省略 —— 长标签靠省略号收尾，不再折行错位 */
    width: 184px;
    padding-right: 16px;
    line-height: 32px;
    color: var(--sk-ink-2, #5d5d80);

    .label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  :deep(.el-form-item__content) {
    flex: 1;
    min-width: 0;
    line-height: 32px;
  }

  /* 一组自定义控件（如考试面板）要占满整行，不能被 label 挤 */
  :deep(.group-wrap > .el-form-item--label-left) {
    .el-form-item__content {
      min-width: 320px;
    }
  }
}

/* 窄容器：标签改到上方，控件独占整行 */
@container settingPanel (max-width: 640px) {
  .question-config-form {
    :deep(.el-form-item) {
      flex-direction: column;
      align-items: stretch;
    }

    :deep(.el-form-item__label) {
      width: auto !important;
      white-space: normal;
      padding-right: 0;
      line-height: 1.5;
      margin-bottom: 6px;
      text-align: left;
      justify-content: flex-start;
    }

    :deep(.el-form-item__content) {
      margin-left: 0 !important;
      min-width: 0;
    }

    :deep(.group-wrap > .el-form-item--label-left) {
      .el-form-item__content {
        min-width: 0;
      }
    }
  }

  .config-item {
    padding: 16px 16px 20px;
  }
}
</style>
