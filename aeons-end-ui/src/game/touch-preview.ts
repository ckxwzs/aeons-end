import { ref } from 'vue'

export const inspecting = ref(false)
export const inspectedCard = ref<string | null>(null)

export function endInspection() {
  inspecting.value = false
  inspectedCard.value = null
}
