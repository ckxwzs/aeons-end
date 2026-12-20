<script setup lang="ts">
defineProps<{ logVisible?: boolean }>()
defineEmits<{ logVisibilityChange: [visible: boolean]; close: [] }>()
</script>

<template>
  <span hidden aria-hidden="true" />
</template>
