import { ref } from 'vue'
import { useI18n, type Locale } from '../i18n'

export type MotionPreference = 'normal' | 'fast' | 'instant'
export type GuidanceMode = 'beginner' | 'standard' | 'compact'

const storageKey = 'aeonsEnd.motionPreferences.v1'
const motionValues = new Set<MotionPreference>(['normal', 'fast', 'instant'])
const guidanceStorageKey = 'aeonsEnd.guidance.v1'

function readGuidance(): GuidanceMode {
  try {
    const saved = window.localStorage.getItem(guidanceStorageKey)
    return saved === 'beginner' || saved === 'compact' ? saved : 'standard'
  } catch {
    return 'standard'
  }
}

function readMotionPreferences(): { motion: MotionPreference, reducedMotion: boolean } {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')
    return {
      motion: motionValues.has(saved?.motion) ? saved.motion : 'normal',
      reducedMotion: saved?.reducedMotion === true,
    }
  } catch {
    return { motion: 'normal', reducedMotion: false }
  }
}

const initial = readMotionPreferences()
const motion = ref<MotionPreference>(initial.motion)
const reducedMotion = ref(initial.reducedMotion)
const guidance = ref<GuidanceMode>(readGuidance())

function persistMotionPreferences() {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({
      motion: motion.value,
      reducedMotion: reducedMotion.value,
    }))
  } catch {
    // Keep the current session's settings when storage is unavailable.
  }
}

function setMotion(value: MotionPreference) {
  motion.value = value
  persistMotionPreferences()
}

function setReducedMotion(value: boolean) {
  reducedMotion.value = value
  persistMotionPreferences()
}

function setGuidance(value: GuidanceMode) {
  guidance.value = value
  try {
    window.localStorage.setItem(guidanceStorageKey, value)
  } catch {
    // Keep the current session's setting when storage is unavailable.
  }
}

export function useUiPreferences() {
  const { locale, setLocale } = useI18n()
  return {
    locale,
    setLocale: (value: Locale) => setLocale(value),
    motion,
    setMotion,
    reducedMotion,
    setReducedMotion,
    guidance,
    setGuidance,
  }
}
