import { useI18n, type Locale } from './index'
import type { Message, MessageParams } from './messages/en'
import { engineEn, type EngineMessageKey } from './messages/engine-en'
import { engineZh } from './messages/engine-zh'
import { displayAbilityName, displayCardName, displayLocalizedMageName, displayNemesisSpecificDeckLabel } from './display'

export type { EngineMessageKey }
export type EngineMessageParams = MessageParams

const engineMessages: Record<Locale, Record<EngineMessageKey, Message>> = {
  en: engineEn,
  zh: engineZh,
}

export function isEngineMessageKey(value: string | undefined): value is EngineMessageKey {
  return value !== undefined && Object.prototype.hasOwnProperty.call(engineEn, value)
}

/**
 * Resolve an engine text descriptor. Unknown or missing keys keep the
 * engine-provided English fallback so old saves remain readable.
 */
export function translateEngineText(
  locale: Locale,
  fallback: string,
  key?: string,
  params?: EngineMessageParams,
): string {
  if (!isEngineMessageKey(key)) return fallback
  const localizedParams: EngineMessageParams = { ...params }
  if (typeof localizedParams.mage === 'string') {
    localizedParams.mage = displayLocalizedMageName(localizedParams.mage, locale)
  }
  if (typeof localizedParams.deckOwner === 'string' && typeof localizedParams.deck === 'string') {
    localizedParams.deck = displayNemesisSpecificDeckLabel(localizedParams.deckOwner, localizedParams.deck, locale)
  }
  if (typeof localizedParams.card === 'string') {
    localizedParams.card = displayCardName(localizedParams.card, locale)
  }
  if (typeof localizedParams.sourceCard === 'string') {
    localizedParams.sourceCard = displayCardName(localizedParams.sourceCard, locale)
  }
  if (typeof localizedParams.abilityMage === 'string') {
    const ability = displayAbilityName(localizedParams.abilityMage, locale)
    if (!ability) return fallback
    localizedParams.ability = ability
  }
  const message = engineMessages[locale][key] ?? engineMessages.en[key]
  return typeof message === 'function' ? message(localizedParams) : message
}

export interface LocalizedOptionText {
  label: string
  labelKey?: string
  labelParams?: EngineMessageParams
  labelParts?: import('@engine/types').DecisionTextDescriptor[]
}

export function useEngineI18n() {
  const i18n = useI18n()
  function text(fallback: string, key?: string, params?: EngineMessageParams): string {
    return translateEngineText(i18n.locale.value, fallback, key, params)
  }
  function optionLabel(option: LocalizedOptionText): string {
    const parts = option.labelParts
    if (parts && parts.length > 1 && i18n.locale.value === 'zh') {
      if (!parts.every(part => isEngineMessageKey(part.key))) return option.label
      const [source, ...effects] = parts.map(part => text('', part.key, part.params))
      return `${source}：${effects.join('；')}`
    }
    return text(option.label, option.labelKey, option.labelParams)
  }
  return { ...i18n, text, optionLabel }
}
