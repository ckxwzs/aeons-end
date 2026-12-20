<script setup lang="ts">
import type { DecisionSharedAction } from './decision-shared'

const props = withDefaults(defineProps<{
  items: DecisionSharedAction[]
  disabled?: boolean
  online?: boolean
  layout?: 'row' | 'column'
  variant?: 'options' | 'footer'
}>(), {
  disabled: false,
  online: false,
  layout: 'row',
  variant: 'options',
})

const emit = defineEmits<{
  choose: [item: DecisionSharedAction]
}>()

function itemDisabled(item: DecisionSharedAction): boolean {
  return props.disabled || item.disabled === true
}
</script>

<template>
  <div
    class="shared-decision-actions"
    :class="[
      variant === 'footer' ? 'decision-footer-actions' : online ? 'ob-decision__actions' : 'decision-options',
      {
        'stacked-panels': variant !== 'footer' && layout === 'column',
        'shared-decision-actions--footer': variant === 'footer',
      },
    ]"
    data-decision-shared
    data-decision-shared-variant="actions"
  >
    <button
      v-for="item in items"
      :key="item.key"
      type="button"
      class="btn shared-decision-action"
      :class="[
        online ? 'ob-decision__action' : 'decision-option',
        item.className,
        {
          primary: item.primary === true,
          unavailable: itemDisabled(item),
          selected: item.selected === true,
        },
      ]"
      :data-decision-action="item.dataAction"
      :data-online-action="online ? 'decide' : undefined"
      :data-online-answer-kind="online ? item.answerKind : undefined"
      :disabled="itemDisabled(item)"
      :title="item.title ?? item.label"
      :aria-label="item.ariaLabel ?? item.label"
      :aria-pressed="item.selected === undefined ? undefined : item.selected"
      @click="emit('choose', item)"
    >
      {{ item.label }}
    </button>
  </div>
</template>

<style scoped>
.shared-decision-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.shared-decision-actions.stacked-panels {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: min(520px, calc(100vw - 64px));
  margin-inline: auto;
}

.shared-decision-action {
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

@media (pointer: coarse), (hover: none), (max-width: 760px) {
  .shared-decision-action {
    min-height: 44px;
  }
}
</style>
