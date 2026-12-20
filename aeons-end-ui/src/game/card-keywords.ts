import { getCard } from '@engine/data'

export const keywords = [
  'focus', 'charge', 'prep', 'cast', 'power', 'persistent', 'conjure',
  'pulse_token', 'recall', 'develop', 'swap', 'trinket', 'attach', 'unlimited_conjure',
] as const

type Keyword = typeof keywords[number]

export function cardKeywords(id: string): Keyword[] {
  const card = getCard(id)
  if (!card) return []
  const terms = new Set<Keyword>(card.mechanics ?? [])
  if (card.developCost !== undefined) terms.add('develop')
  if (card.type === 'power') terms.add('power')
  if (card.type === 'minion') terms.add('persistent')
  if (card.type === 'spell' && !terms.size) terms.add('cast')
  return [...terms]
}
