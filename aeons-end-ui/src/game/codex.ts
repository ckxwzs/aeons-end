import {
  ALL_MARKET_CARDS,
  ALL_NEMESIS_CARDS,
  INITIAL_CARDS,
  MAGES,
  MAGE_UNIQUE_CARDS,
  NEMESES,
  WAVE1_BASIC_NEMESIS_CARDS_BY_TIER,
  getCard,
} from '@engine/data'
import type { MageDef } from '@engine/data'
import type { NemesisDef } from '@engine/types'
import { isHiddenCard, isHiddenMage, isHiddenMarketCard, isHiddenNemesis } from './content-visibility'

export const CODEX_TIERS = [1, 2, 3] as const
export type CodexTier = typeof CODEX_TIERS[number]

export type CodexCardCategory =
  | 'gem'
  | 'relic'
  | 'spell'
  | 'basic'
  | 'upgrade'
  | 'trinket'
  | 'mage_unique'
  | 'nemesis'

export interface CodexNemesisEntry {
  type: string
  definition: NemesisDef
  uniqueByTier: Record<CodexTier, string[]>
  strikeCardIds: string[]
  specialCardIds: string[]
  cardIds: string[]
}

export interface CodexMageEntry {
  type: string
  definition: MageDef
  uniqueCardIds: string[]
  startingDeck: Array<{ cardId: string; count: number }>
  cardIds: string[]
}

export interface CodexCardGroup {
  category: CodexCardCategory
  cardIds: string[]
}

function uniqueIds(ids: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const id of ids) {
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  return result
}

const nemesisUniqueIds = new Set<string>()
const nemesisStrikeIds = new Set<string>()
for (const nemesis of Object.values(NEMESES).filter(definition => !isHiddenNemesis(definition.type))) {
  for (const tier of CODEX_TIERS) {
    for (const cardId of nemesis.uniqueCardIdsByTier[tier] ?? []) {
      if (!isHiddenCard(cardId)) nemesisUniqueIds.add(cardId)
    }
  }
  for (const cardId of nemesis.strikeCardIds ?? []) {
    if (!isHiddenCard(cardId)) nemesisStrikeIds.add(cardId)
  }
}

export const CODEX_BASIC_NEMESIS_BY_TIER: Record<CodexTier, string[]> = { 1: [], 2: [], 3: [] }
const basicSeen = new Set<string>()
for (const tier of CODEX_TIERS) {
  for (const cardId of WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[tier] ?? []) {
    if (isHiddenCard(cardId) || basicSeen.has(cardId)) continue
    basicSeen.add(cardId)
    CODEX_BASIC_NEMESIS_BY_TIER[tier].push(cardId)
  }
}
for (const card of Object.values(ALL_NEMESIS_CARDS)) {
  if (card.set !== 'basic_nemesis' || isHiddenCard(card.id)) continue
  if (basicSeen.has(card.id) || nemesisUniqueIds.has(card.id) || nemesisStrikeIds.has(card.id)) continue
  const tier = 'tier' in card ? card.tier : undefined
  if (tier === 1 || tier === 2 || tier === 3) {
    basicSeen.add(card.id)
    CODEX_BASIC_NEMESIS_BY_TIER[tier].push(card.id)
  }
}

const deterministicRandom = () => 0

function nemesisCardSetMatches(set: string, nemesis: NemesisDef): boolean {
  const wave = /^wave(\d+)_/.exec(set)
  if (wave && typeof nemesis.wave === 'number' && Number(wave[1]) !== nemesis.wave) return false
  const rest = wave ? set.slice(wave[0].length) : set
  return rest === nemesis.type
    || rest.startsWith(`${nemesis.type}_`)
    || rest.endsWith(`_${nemesis.type}`)
    || rest.includes(`_${nemesis.type}_`)
}

export function collectCodexNemesisSpecialCardIds(
  nemesis: NemesisDef,
  uniqueCardIds: string[],
  strikeCardIds: string[],
): string[] {
  const taken = new Set([...uniqueCardIds, ...strikeCardIds])
  const result: string[] = []
  const add = (cardId: string) => {
    if (isHiddenCard(cardId) || taken.has(cardId) || (!ALL_NEMESIS_CARDS[cardId] && !ALL_MARKET_CARDS[cardId])) return
    taken.add(cardId)
    result.push(cardId)
  }
  for (const builder of [nemesis.specificDeckBuilder, nemesis.corruptionDeckBuilder]) {
    if (!builder) continue
    for (const cardId of builder(deterministicRandom)) add(cardId)
  }
  if (nemesis.specificDiscardBuilder) {
    for (const cardId of nemesis.specificDiscardBuilder()) add(cardId)
  }
  for (const card of [...Object.values(ALL_NEMESIS_CARDS), ...Object.values(ALL_MARKET_CARDS)]) {
    if (isHiddenCard(card.id) || isHiddenMarketCard(card)) continue
    if (nemesisCardSetMatches(card.set, nemesis)) add(card.id)
  }
  for (const card of Object.values(ALL_MARKET_CARDS)) {
    if (isHiddenCard(card.id) || isHiddenMarketCard(card)) continue
    if (card.setupOnlyNemesisSupplyFor === nemesis.type) add(card.id)
  }
  return result
}

export const CODEX_NEMESES: CodexNemesisEntry[] = Object.values(NEMESES)
  .filter(definition => !isHiddenNemesis(definition.type))
  .map(definition => {
  const uniqueByTier: Record<CodexTier, string[]> = {
    1: [...(definition.uniqueCardIdsByTier[1] ?? [])],
    2: [...(definition.uniqueCardIdsByTier[2] ?? [])],
    3: [...(definition.uniqueCardIdsByTier[3] ?? [])],
  }
  const uniqueCardIds = CODEX_TIERS.flatMap(tier => uniqueByTier[tier])
  const strikeCardIds = [...(definition.strikeCardIds ?? [])]
  const specialCardIds = collectCodexNemesisSpecialCardIds(definition, uniqueCardIds, strikeCardIds)
  return {
    type: definition.type,
    definition,
    uniqueByTier,
    strikeCardIds,
    specialCardIds,
    cardIds: uniqueIds([...uniqueCardIds, ...strikeCardIds, ...specialCardIds]),
  }
  })

export const CODEX_NEMESIS_BY_TYPE: Record<string, CodexNemesisEntry> = Object.fromEntries(
  CODEX_NEMESES.map(entry => [entry.type, entry]),
)

// Older printings share a display name with the current release. Keep their
// engine ids and cards available while the Compendium defaults to one entry.
export const CODEX_NEMESIS_ALIASES: Record<string, string> = isHiddenNemesis('crooked_mask')
  ? {}
  : { crooked_mask_core: 'crooked_mask' }

export function resolveCodexNemesisType(type: string): string {
  const preferred = CODEX_NEMESIS_ALIASES[type]
  return preferred && CODEX_NEMESIS_BY_TYPE[preferred] ? preferred : type
}

export function isDefaultVisibleCodexNemesis(type: string): boolean {
  return resolveCodexNemesisType(type) === type
}

export function codexNemesisAliasTypes(type: string): string[] {
  return Object.entries(CODEX_NEMESIS_ALIASES)
    .filter(([, preferred]) => preferred === type)
    .map(([alias]) => alias)
}

export const CODEX_DEFAULT_NEMESES: CodexNemesisEntry[] = CODEX_NEMESES.filter(entry =>
  isDefaultVisibleCodexNemesis(entry.type),
)

export const CODEX_MAGES: CodexMageEntry[] = Object.values(MAGES)
  .filter(definition => !isHiddenMage(definition.type))
  .map(definition => {
  const uniqueCardIds = [...(MAGE_UNIQUE_CARDS[definition.type] ?? [])]
  const counts = new Map<string, number>()
  for (const cardId of definition.startDeck) counts.set(cardId, (counts.get(cardId) ?? 0) + 1)
  const startingDeck = [...counts.entries()].map(([cardId, count]) => ({ cardId, count }))
  const cardIds = uniqueIds([
    ...uniqueCardIds,
    ...startingDeck.map(entry => entry.cardId),
    ...definition.startHand,
    ...(definition.specificDeck ?? []),
    ...(definition.swapZone ?? []),
  ])
  return { type: definition.type, definition, uniqueCardIds, startingDeck, cardIds }
  })

export const CODEX_MAGE_BY_TYPE: Record<string, CodexMageEntry> = Object.fromEntries(
  CODEX_MAGES.map(entry => [entry.type, entry]),
)

function byCostThenName(left: string, right: string): number {
  return getCard(left).cost - getCard(right).cost || getCard(left).name.localeCompare(getCard(right).name)
}

const nemesisTypeOrder: Record<string, number> = {
  attack: 0,
  minion: 1,
  power: 2,
  strike: 3,
  corruption: 4,
}

function byNemesisOrder(left: string, right: string): number {
  const leftCard = getCard(left) as ReturnType<typeof getCard> & { tier?: number }
  const rightCard = getCard(right) as ReturnType<typeof getCard> & { tier?: number }
  return (leftCard.tier ?? 0) - (rightCard.tier ?? 0)
    || (nemesisTypeOrder[leftCard.type] ?? 9) - (nemesisTypeOrder[rightCard.type] ?? 9)
    || leftCard.name.localeCompare(rightCard.name)
}

const mageUniqueIds = CODEX_MAGES.flatMap(entry => entry.uniqueCardIds)
const mageUniqueIdSet = new Set(mageUniqueIds)

const marketGems = Object.values(ALL_MARKET_CARDS)
  .filter(card => card.type === 'gem' && !isHiddenMarketCard(card))
  .map(card => card.id).sort(byCostThenName)
const marketRelics = Object.values(ALL_MARKET_CARDS)
  .filter(card => card.type === 'relic' && !isHiddenMarketCard(card))
  .map(card => card.id).sort(byCostThenName)
const marketSpells = Object.values(ALL_MARKET_CARDS)
  .filter(card => card.type === 'spell' && !isHiddenMarketCard(card))
  .map(card => card.id).sort(byCostThenName)
const basicCardIds = ['crystal', 'spark'].filter(cardId => INITIAL_CARDS[cardId] && !isHiddenCard(cardId))
const upgradeCardIds = Object.values(INITIAL_CARDS)
  .filter(card => card.type === 'breach_upgrade' && !isHiddenCard(card.id) && !mageUniqueIdSet.has(card.id))
  .map(card => card.id).sort(byCostThenName)
const trinketCardIds = Object.values(INITIAL_CARDS)
  .filter(card => card.mechanics?.includes('trinket') && !isHiddenCard(card.id) && !mageUniqueIdSet.has(card.id))
  .map(card => card.id).sort(byCostThenName)
const allNemesisCardIds = Object.keys(ALL_NEMESIS_CARDS)
  .filter(cardId => !isHiddenCard(cardId))
  .sort(byNemesisOrder)

export const CODEX_CARD_GROUPS: CodexCardGroup[] = [
  { category: 'gem', cardIds: marketGems },
  { category: 'relic', cardIds: marketRelics },
  { category: 'spell', cardIds: marketSpells },
  { category: 'basic', cardIds: basicCardIds },
  { category: 'upgrade', cardIds: upgradeCardIds },
  { category: 'trinket', cardIds: trinketCardIds },
  { category: 'mage_unique', cardIds: uniqueIds(mageUniqueIds) },
  { category: 'nemesis', cardIds: allNemesisCardIds },
]

export const CODEX_ALL_CARD_IDS: string[] = uniqueIds(CODEX_CARD_GROUPS.flatMap(group => group.cardIds))
