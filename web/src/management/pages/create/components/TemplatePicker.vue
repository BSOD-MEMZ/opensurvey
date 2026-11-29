<template>
  <div class="template-picker">
    <div class="template-picker__head">
      <span class="template-picker__title">从模板开始</span>
    </div>

    <div class="template-picker__grid">
      <button
        v-for="template in templates"
        :key="template.id"
        type="button"
        class="template-card"
        :class="{ 'is-active': selectedId === template.id }"
        @click="onSelect(template)"
      >
        <span class="template-card__icon">
          <component :is="ICON_MAP[template.icon] || IconFileText" />
        </span>
        <span class="template-card__body">
          <span class="template-card__title">{{ template.title }}</span>
          <span class="template-card__desc">{{ template.desc }}</span>
          <span class="template-card__tags">
            <span v-for="tag in template.tags" :key="tag" class="template-card__tag">{{ tag }}</span>
          </span>
        </span>
        <i-lucide-check v-if="selectedId === template.id" class="template-card__check" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { SURVEY_TEMPLATES, type SurveyTemplate } from '../templates'
import IconFileText from '~icons/lucide/file-text'
import IconGraduationCap from '~icons/lucide/graduation-cap'
import IconCalendarCheck from '~icons/lucide/calendar-check'
import IconSmile from '~icons/lucide/smile'
import IconVote from '~icons/lucide/vote'
import IconClipboardCheck from '~icons/lucide/clipboard-check'
import IconFilePlus from '~icons/lucide/file-plus'

interface Props {
  selectedId?: string
}

withDefaults(defineProps<Props>(), {
  selectedId: ''
})

const emit = defineEmits<{
  (ev: 'select', template: SurveyTemplate): void
}>()

const templates = SURVEY_TEMPLATES

const ICON_MAP: Record<string, any> = {
  'graduation-cap': IconGraduationCap,
  'calendar-check': IconCalendarCheck,
  smile: IconSmile,
  vote: IconVote,
  'clipboard-check': IconClipboardCheck,
  'file-plus': IconFilePlus
}

const onSelect = (template: SurveyTemplate) => {
  emit('select', template)
}
</script>

<style lang="scss" scoped>
.template-picker {
  width: 100%;
  max-width: 520px;
  margin-bottom: 28px;

  &__head {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }

  &__title {
    font-size: 14px;
    font-weight: 700;
    color: var(--sk-ink);
  }

  &__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}

.template-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  text-align: left;
  font-family: inherit;
  background: var(--sk-surface);
  border: 1px solid var(--sk-line);
  border-radius: var(--sk-r);
  box-shadow: var(--sk-shadow-sm);
  cursor: pointer;
  transition:
    border-color var(--sk-dur) var(--sk-ease),
    box-shadow var(--sk-dur) var(--sk-ease),
    transform var(--sk-dur) var(--sk-ease),
    background-color var(--sk-dur) var(--sk-ease);

  &:hover {
    transform: translateY(-1px);
    box-shadow: var(--sk-shadow);
    border-color: rgba(119, 238, 221, 0.7);
  }

  &.is-active {
    border-color: var(--sk-teal-mid);
    background: rgba(119, 238, 221, 0.1);
    box-shadow: var(--sk-ring), var(--sk-shadow-sm);

    .template-card__icon {
      background: var(--sk-teal);
      color: #2f3a5c;
    }
  }

  &__icon {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    flex: none;
    border-radius: var(--sk-r-sm);
    background: rgba(119, 238, 221, 0.16);
    color: var(--sk-teal-deep);
    transition:
      background-color var(--sk-dur) var(--sk-ease),
      color var(--sk-dur) var(--sk-ease);

    :deep(svg) {
      width: 16px;
      height: 16px;
    }
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  &__title {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--sk-ink);
  }

  &__desc {
    font-size: 11px;
    line-height: 1.6;
    color: var(--sk-ink-3);
  }

  &__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 2px;
  }

  &__tag {
    padding: 1px 6px;
    font-size: 10px;
    line-height: 1.6;
    color: var(--sk-teal-ink, #1f8a7d);
    background: rgba(119, 238, 221, 0.18);
    border-radius: var(--sk-r-pill);
  }

  &__check {
    position: absolute;
    top: 10px;
    right: 10px;
    width: 14px;
    height: 14px;
    color: var(--sk-teal-ink);
  }
}

@media (max-width: 620px) {
  .template-picker__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
