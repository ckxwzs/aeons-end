import type { MessageParams } from './messages/en'
import { hasMessageKey, useI18n } from './index'
import { displayAbilityName, displayCardName, displayLocalizedMageName, displayNemesisName, displayNemesisSpecificDeckLabel } from './display'

export interface StructuredLogEntry {
  text: string
  messageKey?: string
  params?: MessageParams
  suffix?: string
  parts?: StructuredLogEntry[]
}

/** Resolve names when rendering so existing entries follow the active locale. */
export function logEntryText(entry: StructuredLogEntry): string {
  const { t, locale } = useI18n()
  if (entry.parts?.length) {
    if (locale.value === 'en') return entry.text
    return entry.parts.map(part => {
      if (part.text === ' -> ') return ' → '
      if (part.text === '; ') return '；'
      return logEntryText(part)
    }).join('')
  }
  if (!entry.messageKey || !hasMessageKey(entry.messageKey)) return entry.text
  const params: MessageParams = { ...entry.params }
  for (const [key, value] of Object.entries(params)) {
    if (typeof value !== 'string') continue
    if (key.endsWith('MageType')) params[key] = displayLocalizedMageName(value)
    else if (key.toLowerCase().endsWith('nemesistype')) params[key] = displayNemesisName(value)
    else if (key.endsWith('CardId')) params[key] = displayCardName(value)
  }
  if (typeof params.cards === 'string') {
    const cards = params.cards.split(',').filter(Boolean).map(id => displayCardName(id))
    if (typeof params.recipients === 'string' && locale.value === 'zh') {
      const recipients = params.recipients.split(',')
      if (cards.length !== recipients.length) return entry.text
      params.assignments = cards.map((card, index) => `${card} → ${displayLocalizedMageName(recipients[index]!)}`).join('、')
    }
    params.cards = cards.join(locale.value === 'zh' ? '、' : ', ')
  }
  if (typeof params.deckOwner === 'string' && typeof params.deck === 'string') {
    params.deck = displayNemesisSpecificDeckLabel(params.deckOwner, params.deck)
  }
  if (typeof params.abilityMage === 'string') {
    const ability = displayAbilityName(params.abilityMage, locale.value)
    if (!ability) return entry.text
    params.ability = ability
  }
  if (typeof params.party === 'string') params.party = params.party.split(',').map(id => displayLocalizedMageName(id)).join(' + ')
  if (params.playerMageType) params.player = params.playerMageType
  if (params.firstMageType && params.secondMageType) {
    params.firstMage = params.firstMageType
    params.secondMage = params.secondMageType
  }
  if (params.nemesisType) params.nemesis = params.nemesisType
  if (typeof params.difficulty === 'string') {
    const difficultyLabelsZh: Record<string, string> = {
      beginner: '初学者', standard: '普通', increased: '专家', extinction: '灭绝',
    }
    const { locale } = useI18n()
    if (locale.value === 'zh' && params.difficulty in difficultyLabelsZh) {
      params.difficulty = difficultyLabelsZh[params.difficulty]!
    }
  }
  return `${t(entry.messageKey, params)}${entry.suffix ?? ''}`
}
