<template>
  <el-form class="config-form" :label-position="labelPosition" :label-width="labelWidth" @submit.prevent>
    <!-- 设置器组件是动态 import 的，加载完成前先给出等高的骨架，
         避免「空白 → 一堆输入框」把整页顶下去（设置页实测要等 3–6s） -->
    <div v-if="showSkeleton" class="config-skeleton" aria-hidden="true">
      <div v-for="n in skeletonRows" :key="n" class="config-skeleton__row">
        <SkSkeleton :width="labelWidth || '88px'" height="14px" />
        <SkSkeleton class="config-skeleton__control" width="60%" height="32px" />
      </div>
    </div>

    <template v-else>
      <div v-for="(item, index) in formFieldData" :key="`${item.key}${index}`" class="group-wrap">
        <div v-if="item.title" class="group-title">
          {{ item.title }}

          <el-tooltip v-if="item.tip" :content="item.tip" placement="right">
            <i-lucide-circle-question-mark class="icon-tip" />
          </el-tooltip>
        </div>

        <template v-if="item.type === 'Customed'">
          <FormItem
            v-for="(content, contentIndex) in item.content"
            :key="`${item.key}${contentIndex}`"
            :form-config="content"
          >
            <Component
              :is="components[content.type]"
              :form-config="content"
              :module-config="moduleConfig"
              @form-change="handleFormChange($event, content)"
              :class="content.contentClass"
            />
          </FormItem>
        </template>
        <FormItem v-else :form-config="item">
          <Component
            :is="components[item.type]"
            :form-config="item"
            :module-config="moduleConfig"
            @form-change="handleFormChange($event, item)"
            :class="item.contentClass"
          />
        </FormItem>
      </div>
    </template>
  </el-form>
</template>
<script setup lang="ts">
import { computed, watch, ref, shallowRef, type Component } from 'vue'
import { get as _get, pick as _pick, isFunction as _isFunction, values as _values } from 'lodash-es'

import FormItem from '@/materials/setters/widgets/FormItem.vue'
import setterLoader from '@/materials/setters/setterLoader'
import SkSkeleton from '@/management/components/SkSkeleton.vue'

import { FORM_CHANGE_EVENT_KEY } from '@/materials/setters/constant'

interface Props {
  formConfigList: Array<any> // 设置器的配置
  moduleConfig: any // 当前问卷schema
  customComponents?: Record<string, Component>
  /** 透传给 el-form 的标签布局；骨架也按同一宽度占位 */
  labelPosition?: 'left' | 'right' | 'top'
  labelWidth?: string
}

interface Emit {
  (ev: typeof FORM_CHANGE_EVENT_KEY, arg: { key: string; value: any }): void
}

const props = withDefaults(defineProps<Props>(), {
  labelPosition: undefined,
  labelWidth: undefined
})
const emit = defineEmits<Emit>()

// 静态配置设置动态值
const formatValue = ({ item, moduleConfig }: any) => {
  if (_isFunction(item.valueGetter)) {
    const value = item.valueGetter({ moduleConfig })

    return value
  } else {
    const { key, keys } = item
    let result = null
    if (key) {
      result = _get(moduleConfig, key, item.value)
    }
    if (keys) {
      result = _values(_pick(moduleConfig, keys))
    }

    return result
  }
}

const formFieldData = ref<Array<any>>([])
const init = ref<boolean>(true)
const components = shallowRef<any>(props.customComponents || {})

/**
 * 设置器组件是 `import()` 现拉的，`formFieldData` 在拉完之前一直是空的。
 * 这段时间（实测设置页 3–6s）如果什么都不画，等组件到位时整块内容会把页面顶下去。
 * 所以在「有字段配置、但数据还没就绪」时先渲染等高骨架。
 */
const showSkeleton = computed(
  () => !!props.formConfigList?.length && !formFieldData.value.length
)

/**
 * 按配置估行数：`hidden` 与 `relyFunc` 为假的字段最终不会渲染，这里也要排除，
 * 否则骨架比真实内容高、加载完会整体往上缩一截。
 */
const skeletonRows = computed(() => {
  const list = (props.formConfigList || []).filter((item: any) => {
    if (!item) return false
    if (item.type !== 'Customed' && !item.type) return false
    if (item.hidden) return false
    if (_isFunction(item.relyFunc)) return !!item.relyFunc(props.moduleConfig)
    return true
  })
  const count = list.reduce(
    (sum: number, item: any) =>
      sum + (item.type === 'Customed' ? Math.max(1, (item.content || []).length) : 1),
    0
  )
  return Math.min(10, Math.max(3, count))
})

const handleFormChange = (data: any, formConfig: any) => {
  // 处理用户操作的设置器的值
  if (_isFunction(formConfig?.valueSetter)) {
    const resultData = formConfig.valueSetter(data)

    // 批量触发设置值的变化
    if (Array.isArray(resultData)) {
      resultData.forEach((item) => {
        emit(FORM_CHANGE_EVENT_KEY, item)
      })
    } else {
      emit(FORM_CHANGE_EVENT_KEY, resultData)
    }
  } else {
    emit(FORM_CHANGE_EVENT_KEY, data)
  }
}

const normalizationValues = (configList: Array<any> = []) => {
  return (configList || [])
    .filter((item: any) => {
      if (!item) return false

      // 组件组（下面的 map 里再递归处理内容，别在这里改 item）
      if (item.type === 'Customed') {
        return true
      }

      if (!item.type) {
        return false
      }

      if (item.hidden) {
        return false
      }

      // 动态显隐设置器
      if (_isFunction(item.relyFunc)) {
        return item.relyFunc(props.moduleConfig)
      }

      return true
    })
    .map((item: any) => {
      // ⚠️ 必须返回**新对象**，绝不能就地改传进来的配置对象。
      // 这里的入参往往就是父组件里那份 config 数组本身（问卷设置页就是直接把
      // baseFormConfig 的对象塞进 formList 的），而外层 watch 对 props.formConfigList
      // 开了 deep:true —— 一旦在这里 `item.content = ...`，就等于把 watch 自己点着：
      // 重新渲染 → 再进来改一次 → 再触发 watch → 无限循环。
      // 表现就是点「问卷设置」直接 RESULT_CODE_HUNG（实测栈里全是 SetterField 的
      // renderList + componentLoader 的动态 import）。
      const next: any = { ...item }

      if (next.type === 'Customed') {
        next.content = normalizationValues(next.content)
      }

      next.value = formatValue({ item: next, moduleConfig: props.moduleConfig }) // 动态赋值
      return next
    })
}

const registerComponents = async (formFieldData: any) => {
  let innerSetters: Array<any> = []

  const setters = formFieldData
    .filter((item: any) => !item.custom)
    .map((item: any) => {
      if (item.type === 'Customed') {
        // 组内也要跳过 custom 的（ExamScorePanel / WhiteList 这类由父组件通过
        // customComponents 传进来），否则会去 setters/widgets 目录里 import 一个
        // 并不存在的文件，每次重渲染都白跑 3 次失败重试
        innerSetters.push(
          ...(item.content || []).filter((content: any) => !content.custom).map((content: any) => content.type)
        )
      }

      return item.type
    })

  const settersSet = new Set([...setters, ...innerSetters])
  const settersArr = Array.from(settersSet)
  const allSetters = settersArr.map((item) => ({
    type: item,
    path: item
  }))

  try {
    const comps = await setterLoader.loadComponents(allSetters)

    for (const comp of comps) {
      if (!comp) {
        continue
      }

      const { type, component, err } = comp

      if (!err) {
        components.value[type] = component
      }
    }
  } catch (err) {
    console.error(err)
  }
}

watch(
  () => props.formConfigList, // 设置器的配置
  async (newVal: Array<any>) => {
    init.value = true

    if (!newVal || !newVal.length) {
      return
    }
    await registerComponents(newVal)
    init.value = false
    formFieldData.value = normalizationValues(newVal)
  },
  {
    deep: true,
    immediate: true
  }
)

watch(
  () => props.moduleConfig, // 当前问卷schema
  () => {
    // 配置变化后初次不监听value变化（如题型切换场景避免多次计算）
    if (init.value) {
      return
    }

    // TODO: 优化，依赖的schema变化时，均会重新计算
    formFieldData.value = normalizationValues(props.formConfigList)
  },
  {
    deep: true
  }
)
</script>
<style lang="scss" scoped>
.config-form {
  padding: 15px 0;

  .group-wrap {
    margin-bottom: 20px;
  }

  .group-title {
    font-size: 14px;
    color: #606266;
    margin-bottom: 20px;
    font-weight: bold;
    align-items: center;
    display: flex;

    .icon-tip {
      font-size: 13px;
      color: #606266;
    }
  }
}

/* 骨架行：与真实的 el-form-item 同高（32px 控件 + 18px 间距），加载完不跳 */
.config-skeleton {
  &__row {
    display: flex;
    align-items: center;
    gap: 16px;
    height: 32px;
    margin-bottom: 18px;
  }

  &__control {
    flex: 1;
    max-width: 60%;
  }
}
</style>
