import {
  ALL_MARKET_CARDS,
  MAGES,
  MARKET_EXPANSION_SETS,
  NEMESES,
  WAVE1_BASIC_NEMESIS_CARDS_BY_TIER,
  WAVE9_BASIC_NEMESIS_CARDS,
  WAVE9_INITIAL_CARDS,
  WAVE9_MARKET_CARDS,
  WAVE9_NEMESIS_CARDS,
} from '@engine/data'

export const HIDDEN_SEASON_IDS = ['9'] as const
export const HIDDEN_WAVES = new Set([9])
export const HIDDEN_ROADMAP_BOX_NAMES = ['Beyond the Breach', 'The Surface', 'The Returned'] as const

const HIDDEN_MARKET_SETS = new Set<string>([
  ...Object.values(WAVE9_MARKET_CARDS).map(card => card.set),
  ...MARKET_EXPANSION_SETS.filter(set => /^wave9(?:_|$)/.test(set)),
])

const HIDDEN_ROADMAP_MAGE_IDS = new Set([
  ...Object.values(MAGES).filter(mage => HIDDEN_WAVES.has(mage.wave)).map(mage => mage.type),
])
const HIDDEN_ROADMAP_NEMESIS_IDS = new Set([
  ...Object.values(NEMESES).filter(nemesis => (nemesis.wave ?? 1) === 9).map(nemesis => nemesis.type),
])

export const HIDDEN_CARD_IDS: ReadonlySet<string> = new Set([
  ...Object.keys(WAVE9_INITIAL_CARDS),
  ...Object.keys(WAVE9_MARKET_CARDS),
  ...Object.keys(WAVE9_NEMESIS_CARDS),
  ...Object.keys(WAVE9_BASIC_NEMESIS_CARDS),
  ...Object.values(ALL_MARKET_CARDS).filter(card => HIDDEN_MARKET_SETS.has(card.set)).map(card => card.id),
])

const HIDDEN_TOKENS = new Set<string>([
  ...HIDDEN_CARD_IDS,
  ...HIDDEN_MARKET_SETS,
  ...HIDDEN_ROADMAP_MAGE_IDS,
  ...HIDDEN_ROADMAP_NEMESIS_IDS,
  ...[...HIDDEN_ROADMAP_MAGE_IDS].map(type => `wave9_${type.toUpperCase()}`),
])

export function isHiddenMage(type: string): boolean {
  const definition = MAGES[type]
  return !!definition && HIDDEN_WAVES.has(definition.wave)
}

export function isHiddenNemesis(type: string): boolean {
  const definition = NEMESES[type]
  return !!definition && HIDDEN_WAVES.has(definition.wave ?? 1)
}

export function isHiddenMarketSet(set: string): boolean {
  return HIDDEN_MARKET_SETS.has(set)
}

export function isHiddenCard(cardId: string): boolean {
  return HIDDEN_CARD_IDS.has(cardId)
}

export function isHiddenMarketCard(card: { id: string; set?: string }): boolean {
  return HIDDEN_CARD_IDS.has(card.id) || (!!card.set && isHiddenMarketSet(card.set))
}

export const VISIBLE_MAGE_TYPES: string[] = Object.keys(MAGES).filter(type => !isHiddenMage(type))
export const VISIBLE_NEMESIS_TYPES: string[] = Object.keys(NEMESES).filter(type => !isHiddenNemesis(type))
export const VISIBLE_MARKET_SETS: string[] = MARKET_EXPANSION_SETS.filter(set => !isHiddenMarketSet(set))
export const VISIBLE_MAGES = VISIBLE_MAGE_TYPES.map(type => MAGES[type]!)
export const VISIBLE_NEMESES = VISIBLE_NEMESIS_TYPES.map(type => NEMESES[type]!)
export const VISIBLE_PREFERRED_CROOKED_MASK_ID = !isHiddenNemesis('crooked_mask')
  ? 'crooked_mask'
  : !isHiddenNemesis('crooked_mask_core')
    ? 'crooked_mask_core'
    : 'crooked_mask'

export const VISIBLE_BASIC_NEMESIS_POOL = {
  1: [...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[1]],
  2: [...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[2]],
  3: [...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[3]],
}

export function copyVisibleBasicNemesisPool(): Record<1 | 2 | 3, string[]> {
  return {
    1: [...VISIBLE_BASIC_NEMESIS_POOL[1]],
    2: [...VISIBLE_BASIC_NEMESIS_POOL[2]],
    3: [...VISIBLE_BASIC_NEMESIS_POOL[3]],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function containsHiddenToken(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value === 'string') return HIDDEN_TOKENS.has(value)
  if (typeof value !== 'object' || value === null) return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some(item => containsHiddenToken(item, seen))
  return Object.values(value).some(item => containsHiddenToken(item, seen))
}

function containsHiddenCardInZone(zone: unknown): boolean {
  if (typeof zone === 'string') return isHiddenCard(zone)
  if (Array.isArray(zone)) return zone.some(item => containsHiddenToken(item))
  if (isRecord(zone)) return containsHiddenToken(zone)
  return false
}

function isHiddenCardReference(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (HIDDEN_TOKENS.has(value)) return true
  // Legacy Nemesis/instance keys embed the card id before the first colon.
  const separator = value.indexOf(':')
  return separator > 0 && HIDDEN_TOKENS.has(value.slice(0, separator))
}

const CARD_REFERENCE_FIELDS = new Set([
  'cards', 'mainQueue', 'topCards', 'bottomCards',
  'usedPreppedEffects', 'usedPlayerCardEffects', 'usedBreachUpgradeEffects',
])

function isCardReferenceField(key: string): boolean {
  return key === 'cardId'
    || key.endsWith('CardId')
    || key.endsWith('CardIds')
    || key.endsWith('InstanceId')
    || key.endsWith('InstanceIds')
    || CARD_REFERENCE_FIELDS.has(key)
}

function containsHiddenCardIdValue(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value === 'string') return isHiddenCardReference(value)
  if (typeof value !== 'object' || value === null) return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some(item => containsHiddenCardIdValue(item, seen))
  return Object.values(value).some(item => containsHiddenCardIdValue(item, seen))
}

/** Walk a structured state branch and inspect only card/instance reference fields. */
function containsHiddenCardReference(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value !== 'object' || value === null) return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some(item => containsHiddenCardReference(item, seen))
  for (const [key, item] of Object.entries(value)) {
    if (isCardReferenceField(key)) {
      if (containsHiddenCardIdValue(item)) return true
    } else if (containsHiddenCardReference(item, seen)) {
      return true
    }
  }
  return false
}

function recordingKeysContainHidden(records: unknown): boolean {
  return isRecord(records) && Object.keys(records).some(key => isHiddenCardReference(key))
}

function containsHiddenTokenInScenario(scenario: unknown): boolean {
  if (!isRecord(scenario)) return false
  if (Array.isArray(scenario.mageTypes) && scenario.mageTypes.some(type => typeof type === 'string' && isHiddenMage(type))) {
    return true
  }
  if (typeof scenario.nemesisType === 'string' && isHiddenNemesis(scenario.nemesisType)) return true
  const marketSetup = scenario.marketSetup
  if (isRecord(marketSetup)) {
    if (Array.isArray(marketSetup.sets) && marketSetup.sets.some(set => typeof set === 'string' && isHiddenMarketSet(set))) {
      return true
    }
    if (Array.isArray(marketSetup.slots) && marketSetup.slots.some(cardId => typeof cardId === 'string' && isHiddenCard(cardId))) {
      return true
    }
  }
  if (scenario.basicNemesisPool !== undefined && containsHiddenCardInZone(scenario.basicNemesisPool)) return true
  return false
}

const PLAYER_CARD_ZONES = [
  'deck', 'hand', 'discard', 'playedThisTurn', 'swapZone', 'specificDeck',
  'knownSpecificDeckCards', 'destroyedCards', 'playerCardsInPlay', 'developZone',
  'pendingEndTurnCardIds', 'corruptionsDrawnThisTurn',
] as const

/** Whether a stored or active game state exposes hidden-season content. */
export function gameUsesHiddenContent(game: unknown): boolean {
  if (!isRecord(game)) return false
  if (containsHiddenTokenInScenario(game.scenario)) return true
  if (Array.isArray(game.players)) {
    for (const player of game.players) {
      if (!isRecord(player)) continue
      if (typeof player.mageType === 'string' && isHiddenMage(player.mageType)) return true
      for (const zone of PLAYER_CARD_ZONES) {
        if (containsHiddenCardInZone(player[zone])) return true
      }
      if (Array.isArray(player.breaches)) {
        for (const breach of player.breaches) {
          if (!isRecord(breach)) continue
          if (containsHiddenCardInZone(breach.prepSpells)) return true
          if (containsHiddenCardInZone(breach.installedUpgrades)) return true
          if (containsHiddenCardIdValue(breach.attachedRelic)) return true
          if (containsHiddenCardIdValue(breach.dualBreachReservation)) return true
        }
      }
      if (recordingKeysContainHidden(player.cardPlayCountsThisTurn)) return true
      if (recordingKeysContainHidden(player.cardCastCountsThisTurn)) return true
      if (isRecord(player.turnEffects)) {
        if (recordingKeysContainHidden(player.turnEffects.usedRecallEffects)) return true
      }
      if (containsHiddenCardIdValue(player.trinketInstanceIds)) return true
      if (containsHiddenCardIdValue(player.knownSpecificDeckCards)) return true
      if (containsHiddenCardReference(player)) return true
    }
  }
  const nemesis = game.nemesis
  if (isRecord(nemesis)) {
    if (typeof nemesis.definitionId === 'string' && isHiddenNemesis(nemesis.definitionId)) return true
    if (typeof nemesis.type === 'string' && isHiddenNemesis(nemesis.type)) return true
    for (const zone of [
      'deck', 'discard', 'playArea', 'strikeDeck', 'strikeDiscard', 'corruptionDeck',
      'specificDeck', 'specificDiscard', 'setAsideCards',
    ]) {
      if (containsHiddenCardInZone(nemesis[zone])) return true
    }
    if (isHiddenCardReference(nemesis.resolvingStrikeCardId)) return true
    if (isHiddenCardReference(nemesis.turnOrderDeckResetCardId)) return true
    if (isHiddenCardReference(nemesis.resolvingStrikeCardInstanceId)) return true
    if (isHiddenCardReference(nemesis.turnOrderDeckResetCardInstanceId)) return true
  }
  const market = game.market
  if (isRecord(market) && Array.isArray(market.piles)) {
    for (const pile of market.piles) {
      if (!isRecord(pile) || typeof pile.cardId !== 'string') continue
      const card = ALL_MARKET_CARDS[pile.cardId]
      if (isHiddenCard(pile.cardId) || (card && isHiddenMarketCard(card))) return true
    }
  }
  if (containsHiddenCardInZone(game.developZone)) return true
  if (containsHiddenCardIdValue(game.developZoneInstanceIds)) return true
  if (containsHiddenCardInZone(game.trinketDeck)) return true
  if (containsHiddenCardIdValue(game.trinketDeckInstanceIds)) return true
  if (isRecord(game.cardInstanceStates)) {
    if (Object.keys(game.cardInstanceStates).some(isHiddenCardReference)) return true
    for (const state of Object.values(game.cardInstanceStates)) {
      if (containsHiddenCardReference(state)) return true
    }
  }
  if (containsHiddenCardReference(game.pendingDestroyedCards)) return true
  if (containsHiddenCardReference(game.pendingCorruptionDiscards)) return true
  if (containsHiddenCardReference(game.pendingDecision)) return true
  if (containsHiddenCardReference(game.pendingEffect)) return true
  if (containsHiddenCardReference(game.pendingNemesisDiscard)) return true
  if (containsHiddenCardReference(game.nemesisResolution)) return true
  return false
}

/** Whether a stored save (including replay and undo history) uses hidden-season content. */
export function storedSaveUsesHiddenContent(save: unknown): boolean {
  if (!isRecord(save)) return false
  if (Array.isArray(save.mageTypes) && save.mageTypes.some(type => typeof type === 'string' && isHiddenMage(type))) {
    return true
  }
  if (typeof save.nemesisDefinitionId === 'string' && isHiddenNemesis(save.nemesisDefinitionId)) return true
  if (gameUsesHiddenContent(save.game)) return true
  if (Array.isArray(save.undoStack)) {
    for (const snapshot of save.undoStack) {
      if (isRecord(snapshot) && gameUsesHiddenContent(snapshot.game)) return true
    }
  }
  if (save.replay !== undefined && containsHiddenToken(save.replay)) return true
  return false
}

export function scenarioUsesHiddenContent(scenario: {
  mageTypes: readonly string[]
  nemesisType: string
  marketSetup?: { sets?: readonly string[]; slots?: readonly string[] }
  basicNemesisPool?: Record<1 | 2 | 3, readonly string[]>
}): boolean {
  if (scenario.mageTypes.some(isHiddenMage)) return true
  if (isHiddenNemesis(scenario.nemesisType)) return true
  if (scenario.marketSetup?.sets?.some(isHiddenMarketSet)) return true
  if (scenario.marketSetup?.slots?.some(isHiddenCard)) return true
  if (scenario.basicNemesisPool !== undefined && containsHiddenCardInZone(scenario.basicNemesisPool)) return true
  return false
}

/** Whether a card id belongs to hidden-season content (used by tests and UI helpers). */
export function isHiddenRoadmapBoxName(name: string): boolean {
  return (HIDDEN_ROADMAP_BOX_NAMES as readonly string[]).includes(name)
}
