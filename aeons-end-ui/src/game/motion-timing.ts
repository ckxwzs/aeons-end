import { watch } from 'vue'
import { useUiPreferences } from './useUiPreferences'

export const motionDurationFallbacks: Record<string, number> = {
  '--transition-player-turn': 600,
  '--turn-order-arrival-duration': 600,
  '--card-flight-duration': 600,
  '--breach-to-discard-flight-duration': 180,
  '--hand-to-breach-flight-duration': 220,
  '--hand-to-play-zone-flight-duration': 200,
  '--hand-to-swap-zone-flight-duration': 200,
  '--swap-to-discard-flight-duration': 200,
  '--hand-to-deck-top-flight-duration': 300,
  '--hand-to-pile-flight-duration': 200,
  '--played-to-nemesis-specific-deck-flight-duration': 300,
  '--discard-phase-flight-duration': 200,
  '--destroy-card-flight-duration': 300,
  '--hand-gain-reflow-duration': 220,
  '--hand-card-reflow-duration': 220,
  '--hand-draw-stagger-duration': 45,
  '--card-zone-reflow-duration': 240,
  '--nemesis-draw-flight-duration': 500,
  '--nemesis-draw-flip-duration': 150,
  '--breach-focus-duration': 280,
  '--breach-open-duration': 560,
}

export const motionDurationVariables = Object.keys(motionDurationFallbacks)

/** Read a concrete CSS duration; calc() and invalid values use the supplied fallback. */
export function readCssDuration(variable: string, fallbackMs = motionDurationFallbacks[variable] ?? 0): number {
  if (typeof document === 'undefined') return fallbackMs
  const token = getComputedStyle(document.documentElement).getPropertyValue(variable).trim()
  const value = Number.parseFloat(token)
  if (!Number.isFinite(value)) return fallbackMs
  if (token.endsWith('ms')) return value
  if (token.endsWith('s')) return value * 1000
  return fallbackMs
}

/** Apply preferences without overriding normal-mode test or theme CSS. */
export function initializeMotionPreferences() {
  const { motion, reducedMotion } = useUiPreferences()
  const root = document.documentElement
  const baseDurations = new Map<string, number>()
  const overriddenVariables = new Set<string>()

  function applyPreferences() {
    root.dataset.reducedMotion = reducedMotion.value ? 'true' : 'false'
    for (const variable of motionDurationVariables) {
      if (!baseDurations.has(variable)) {
        baseDurations.set(variable, readCssDuration(variable))
      }
      if (motion.value === 'normal' && !reducedMotion.value) {
        if (overriddenVariables.delete(variable)) root.style.removeProperty(variable)
        continue
      }
      const base = baseDurations.get(variable) ?? 0
      const duration = reducedMotion.value || motion.value === 'instant'
        ? 0
        : Math.round(base * 0.6)
      root.style.setProperty(variable, `${duration}ms`)
      overriddenVariables.add(variable)
    }
  }

  watch([motion, reducedMotion], applyPreferences, { immediate: true })
}
