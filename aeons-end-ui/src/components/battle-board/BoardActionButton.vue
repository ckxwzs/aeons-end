<script setup lang="ts">
const props = withDefaults(defineProps<{
  label: string
  actionType?: string
  title?: string
  ariaLabel?: string
  disabled?: boolean
  primary?: boolean
  online?: boolean
  battle?: boolean
}>(), {
  disabled: false,
  primary: false,
  online: false,
  battle: false,
})

const emit = defineEmits<{ (event: 'press'): void }>()

function onClick(event: MouseEvent) {
  if (props.disabled) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  emit('press')
}
</script>

<template>
  <button
    type="button"
    :class="{ primary }"
    :data-online-action="online ? actionType : undefined"
    :data-battle-action="battle ? actionType : undefined"
    :disabled="disabled"
    :title="title"
    :aria-label="ariaLabel"
    @click="onClick"
  >{{ label }}</button>
</template>
