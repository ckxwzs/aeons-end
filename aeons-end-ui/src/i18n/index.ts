import { ref } from 'vue'
import { en, type MessageKey, type MessageParams } from './messages/en'
import { zh } from './messages/zh'

export type Locale = 'en' | 'zh'
export type { MessageKey, MessageParams }

const storageKey = 'aeonsEnd.locale.v1'
const messages = { en, zh }

function normalizeLocale(value: string | null | undefined): Locale | null {
  if (!value) return null
  const normalized = value.toLowerCase()
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en'
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh'
  return null
}

function initialLocale(): Locale {
  if (typeof window !== 'undefined') {
    const queryLocale = normalizeLocale(new URLSearchParams(window.location.search).get('lang'))
    if (queryLocale) return queryLocale
    try {
      const stored = normalizeLocale(window.localStorage.getItem(storageKey))
      if (stored) return stored
    } catch {
      // The configured default remains available when storage is blocked.
    }
  }
  return normalizeLocale(import.meta.env.VITE_DEFAULT_LOCALE) ?? 'zh'
}

const locale = ref<Locale>(initialLocale())

function applyDocumentLocale(value: Locale) {
  if (typeof document !== 'undefined') document.documentElement.lang = value === 'zh' ? 'zh-CN' : 'en'
}

applyDocumentLocale(locale.value)

export function setLocale(value: Locale) {
  locale.value = value
  applyDocumentLocale(value)
  try {
    window.localStorage.setItem(storageKey, value)
  } catch {
    // Keep the selection for this session when persistence is unavailable.
  }
}

export function t(key: MessageKey, params: MessageParams = {}): string {
  const message = messages[locale.value][key] ?? en[key]
  return typeof message === 'function' ? message(params) : message
}

export function useI18n() {
  return { locale, setLocale, t }
}

export function hasMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(en, key)
}
