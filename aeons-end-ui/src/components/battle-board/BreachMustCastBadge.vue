<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../../i18n'
import { prepHelpEn, prepHelpZh, type PrepHelpKey } from '../../i18n/messages/prep-help'

const props = withDefaults(defineProps<{
  variant?: 'local' | 'online'
  context?: 'spell' | 'dual-primary' | 'dual-partner'
  label?: string
  tooltip?: string
}>(), {
  variant: 'local',
  context: 'spell',
})

const { t, locale } = useI18n()

function prepMessage(key: PrepHelpKey, params: Record<string, string | number> = {}): string {
  const message = (locale.value === 'zh' ? prepHelpZh : prepHelpEn)[key]
  return typeof message === 'function' ? message(params) : message
}

const text = computed(() => {
  if (props.label) return props.label
  if (props.context !== 'spell') return t('breach.dualMustCastBadge')
  return prepMessage('prepHelp.mustCast.badge')
})

const tooltip = computed(() => {
  if (props.tooltip) return props.tooltip
  return props.context === 'spell' ? prepMessage('prepHelp.mustCast.tooltip') : undefined
})

const localClass = computed(() => {
  if (props.context === 'dual-primary') return 'dual-spell-must-cast-badge'
  if (props.context === 'dual-partner') return 'dual-reservation-must-cast-badge'
  return 'spell-must-cast-badge'
})

const dualBadge = computed(() => {
  if (props.context === 'dual-primary') return 'primary'
  if (props.context === 'dual-partner') return 'partner'
  return undefined
})
</script>

<template>
  <div
    v-if="variant === 'online'"
    class="ob-chip ob-chip--warn ob-must-cast-badge"
    data-online-must-cast-badge
    data-must-cast-badge="online"
    :title="tooltip"
  >{{ text }}</div>
  <div
    v-else
    :class="localClass"
    :data-dual-must-cast-badge="dualBadge"
    :data-must-cast-badge="context === 'spell' ? 'closed' : undefined"
    :title="context === 'spell' ? tooltip : undefined"
  >{{ text }}</div>
</template>

<style scoped>
.dual-spell-must-cast-badge,
.dual-reservation-must-cast-badge,
.spell-must-cast-badge {
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--must-cast, #d94a4a);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
}
.dual-spell-must-cast-badge,
.spell-must-cast-badge {
  position: absolute;
  top: 2px;
  left: 50%;
  z-index: 5;
  pointer-events: none;
  transform: translateX(-50%);
}
.ob-must-cast-badge {
  padding: 1px 5px;
  border-color: transparent;
  border-radius: 3px;
  background: var(--must-cast, #d94a4a);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
  cursor: default;
}
</style>
