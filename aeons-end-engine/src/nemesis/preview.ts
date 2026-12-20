import { carapaceQueenSwarmEffects, getCard, getNemesisDefinition } from '../data'
import { canPlaceNemesisSubBoardToken } from '../engine'
import { getSpendableAether } from '../engine/aether'
import { TROGG_MINION_TAGS, minionTagOf, troggMinionsInPlay } from '../engine/minion-tags'
import { getSubBoardTokens } from '../engine/sub-board'
import { usesIncreasedDifficulty } from '../types'
import type {
  CardEffect, CardEffectCondition, GameState, NemesisCardDef, NemesisDef,
} from '../types'
import { leastExpensiveMarketPiles } from './market'
import { getNemesisRules } from './registry'
import { waywardPosition } from './wayward-one'
import type { NemesisRuleModule } from './types'

export type NemesisLiveMechanic =
  | 'rageborne' | 'gluttons' | 'corruption' | 'oracle' | 'timeless'
  | 'prophet' | 'terror' | 'queen' | 'horde' | 'blight' | 'wayward'

export interface NemesisLiveAction {
  kind: 'place_token'
  tokenId: string
  regionId: string
  cost: number
  enabled: boolean
}

export interface NemesisLiveEffectSummary {
  graveholdDamage: number
  playerDamage: number
  lowestPlayerDamage: number
  nemesisHeal: number
  losesGame: boolean
}

export interface NemesisLiveStep {
  id: string
  /** 1-based position along a route or chart. */
  position: number
  current: boolean
  next: boolean
  occupied: boolean
  count: number
  regionIds: string[]
  action?: NemesisLiveAction
  summary?: NemesisLiveEffectSummary
}

export interface NemesisLiveTier {
  id: string
  regionIds: string[]
  active: boolean
  loses: boolean
}

interface NemesisLiveBase {
  nemesisType: string
  mechanic: NemesisLiveMechanic
  increased: boolean
}

export interface RageborneLivePreview extends NemesisLiveBase {
  mechanic: 'rageborne'
  fury: number
  threshold: number
  nextFury: number
  strikeAfterNext: boolean
  furyLossAfterStrike: number
  strikeCards: number
}

export interface GluttonsLivePreview extends NemesisLiveBase {
  mechanic: 'gluttons'
  devoured: number
  devourAmount: number
  cheapestRemaining: number
  shortfall: number
  topCardId?: string
}

export interface CorruptionLivePreview extends NemesisLiveBase {
  mechanic: 'corruption'
  deckCount: number
  nextEmpty: boolean
  emptyDamage: number
  heldByPlayers: number
  coreRules: boolean
}

export interface OracleLivePreview extends NemesisLiveBase {
  mechanic: 'oracle'
  pupilInPlay: boolean
  pupilLife: number
  unleashLifeGain: number
  nextPupilLife: number
  expungeThreshold: number
  expungePending: boolean
  vortexDeck: number
  damageOnlyCardId?: string
}

export interface TimelessLivePreview extends NemesisLiveBase {
  mechanic: 'timeless'
  tokens: number
  threshold: number
  nextTokens: number
  finalityAvailable: number
  topCardId?: string
  shortfall: boolean
}

export interface ProphetLivePreview extends NemesisLiveBase {
  mechanic: 'prophet'
  tokens: number
  threshold: number
  nextTokens: number
  healOnUnleash: number
  prophecyDeck: number
  topProphecyCardId?: string
  prophecyReady: boolean
}

export interface TerrorLivePreview extends NemesisLiveBase {
  mechanic: 'terror'
  armorCovered: number
  armorTotal: number
  vulnerable: boolean
  damageMultiplier: number
  placementCost: number
  aether: number
  armorSteps: NemesisLiveStep[]
  worldsplitterSteps: NemesisLiveStep[]
  worldsplitterPosition: number
  nextWorldsplitterPosition: number
  nextRegionId?: string
  nextGraveholdDamage: number
  nextNemesisHeal: number
  nextPlayerDamage: number
  nextUnleashHeals: boolean
  unleashHealAmount: number
  regenerationInPlay: boolean
  armorEffectsSuppressed: boolean
}

export interface QueenLivePreview extends NemesisLiveBase {
  mechanic: 'queen'
  husks: number
  maxHusks: number
  spawnPerUnleash: number
  nextHusks: number
  overflowDamage: number
  overflowPerHusk: number
  tiers: NemesisLiveTier[]
  currentTier?: string
  huskLife: number
  huskHealsOnTurnEnd: boolean
  splitCost: number
  broodwombInPlay: boolean
  broodwombImmune: boolean
}

export interface HordeLivePreview extends NemesisLiveBase {
  mechanic: 'horde'
  troggsInPlay: number
  troggsByTag: Record<string, number>
  troggLife: number
  troggDeck: number
  troggDiscard: number
  nextTroggCardId?: string
  shuffleBeforeDraw: boolean
}

export interface BlightLivePreview extends NemesisLiveBase {
  mechanic: 'blight'
  jadeSupply: number
  emptySupplyFallbackDamage: number
  advanceNext: number
  position: number
  nextPosition: number
  currentRegionId?: string
  nextRegionId?: string
  steps: NemesisLiveStep[]
  nextSummary: NemesisLiveEffectSummary
}

export interface WaywardLivePreview extends NemesisLiveBase {
  mechanic: 'wayward'
  position: number
  nextPosition: number
  alignedBreachIndex: number
  misalignedSpells: number
  alignedSpells: number
  warperInPlay: boolean
  netherspawnInPlay: boolean
  unleashGraveholdDamage: number
  steps: NemesisLiveStep[]
}

export type NemesisLivePreview =
  | RageborneLivePreview
  | GluttonsLivePreview
  | CorruptionLivePreview
  | OracleLivePreview
  | TimelessLivePreview
  | ProphetLivePreview
  | TerrorLivePreview
  | QueenLivePreview
  | HordeLivePreview
  | BlightLivePreview
  | WaywardLivePreview

function activeNemesisRules(game: GameState): { definition?: NemesisDef; rules?: NemesisRuleModule } {
  const definition = getNemesisDefinition(game.nemesis.definitionId)
  const rules = getNemesisRules(definition?.rulesModuleId ?? game.nemesis.definitionId) ?? undefined
  return { definition, rules }
}

function flattenEffects(effects: CardEffect[]): CardEffect[] {
  return effects.flatMap(effect => {
    if (effect.kind === 'conditional') {
      return flattenEffects([...effect.effects, ...(effect.elseEffects ?? [])])
    }
    return [effect]
  })
}

/** Read a rule module's own condition without duplicating its end-of-turn thresholds. */
function endTurnThreshold(
  game: GameState,
  definition: NemesisDef | undefined,
  rules: NemesisRuleModule | undefined,
  counter: string,
): number | undefined {
  const endTurn = rules?.endTurn
  if (!endTurn || !definition) return undefined
  for (let value = 0; value <= 30; value++) {
    const probe: GameState = {
      ...game,
      nemesis: { ...game.nemesis, counters: { ...game.nemesis.counters, [counter]: value } },
    }
    if (endTurn.shouldResolve(probe, definition)) return value
  }
  return undefined
}

function effectAmountNumber(amount: unknown): number {
  if (typeof amount === 'number') return amount
  if (amount && typeof amount === 'object' && 'base' in amount) {
    const base = (amount as { base?: unknown }).base
    if (typeof base === 'number') return base
  }
  return 0
}

function counterGain(effects: CardEffect[] | undefined, counter: string): number {
  let total = 0
  for (const effect of effects ?? []) {
    if (effect.kind === 'gain_nemesis_counter' && effect.counter === counter) {
      total += effectAmountNumber(effect.amount)
    }
  }
  return total
}

function lifeGain(effects: CardEffect[] | undefined, target: 'nemesis' | 'gravehold'): number {
  let total = 0
  for (const effect of effects ?? []) {
    if (effect.kind === 'gain_life' && effect.target === target) total += effectAmountNumber(effect.amount)
  }
  return total
}

function minionLifeGain(effects: CardEffect[] | undefined, minionCardId: string): number {
  let total = 0
  for (const effect of effects ?? []) {
    if (effect.kind === 'gain_minion_life' && effect.minionCardId === minionCardId) {
      total += effectAmountNumber(effect.amount)
    }
  }
  return total
}

function devourAmount(effects: CardEffect[] | undefined): number {
  let total = 0
  for (const effect of effects ?? []) {
    if (effect.kind === 'devour_market_cards') total += effectAmountNumber(effect.amount)
  }
  return total
}

function tokenCountConditionMatches(
  condition: CardEffectCondition | undefined,
  count: number,
  tokenId: string,
): boolean {
  if (!condition) return true
  if (condition.kind === 'all_of') {
    return condition.conditions.every(item => tokenCountConditionMatches(item, count, tokenId))
  }
  if (condition.kind !== 'sub_board_token_count' || condition.tokenId !== tokenId || condition.regionIds) return false
  if (condition.comparison === 'equals') return count === condition.count
  if (condition.comparison === 'at_most') return count <= condition.count
  if (condition.comparison === 'greater_than') return count > condition.count
  return count >= condition.count
}

function allNestedEffects(effects: CardEffect[]): CardEffect[] {
  return effects.flatMap(effect => {
    if (effect.kind === 'conditional') {
      return allNestedEffects([...effect.effects, ...(effect.elseEffects ?? [])])
    }
    if (effect.kind === 'choose_one') {
      return allNestedEffects(effect.options.flatMap(option => option.effects))
    }
    return [effect]
  })
}

function effectsLoseGame(effects: CardEffect[]): boolean {
  return flattenEffects(effects).some(effect => effect.kind === 'players_lose')
}

function compareCount(count: number, comparison: string, expected: number): boolean {
  if (comparison === 'equals') return count === expected
  if (comparison === 'at_most') return count <= expected
  if (comparison === 'greater_than') return count > expected
  return count >= expected
}

function conditionHolds(game: GameState, condition: CardEffectCondition | undefined): boolean {
  if (!condition) return true
  if (condition.kind === 'all_of') return condition.conditions.every(item => conditionHolds(game, item))
  if (condition.kind === 'nemesis_life') {
    return compareCount(game.nemesis.hp, condition.comparison, condition.amount)
  }
  if (condition.kind === 'player_count') {
    return compareCount(game.players.length, condition.comparison, condition.count)
  }
  if (condition.kind === 'specific_deck_card_count') {
    return compareCount(game.nemesis.strikeDeck.length, condition.comparison, condition.count)
  }
  if (condition.kind === 'sub_board_token_count') {
    const count = getSubBoardTokens(game).filter(token =>
      token.tokenId === condition.tokenId &&
      (!condition.regionIds || condition.regionIds.includes(token.regionId)),
    ).length
    return compareCount(count, condition.comparison, condition.count)
  }
  return false
}

function activeEffects(game: GameState, effects: CardEffect[]): CardEffect[] {
  return effects.flatMap(effect => {
    if (effect.kind !== 'conditional') return [effect]
    const branch = conditionHolds(game, effect.condition) ? effect.effects : effect.elseEffects ?? []
    return activeEffects(game, branch)
  })
}

function emptySummary(): NemesisLiveEffectSummary {
  return { graveholdDamage: 0, playerDamage: 0, lowestPlayerDamage: 0, nemesisHeal: 0, losesGame: false }
}

function addSummary(target: NemesisLiveEffectSummary, addition: NemesisLiveEffectSummary): void {
  target.graveholdDamage += addition.graveholdDamage
  target.playerDamage += addition.playerDamage
  target.lowestPlayerDamage += addition.lowestPlayerDamage
  target.nemesisHeal += addition.nemesisHeal
  target.losesGame ||= addition.losesGame
}

function summarizeEffects(game: GameState, effects: CardEffect[]): NemesisLiveEffectSummary {
  const summary = emptySummary()
  for (const effect of effects) {
    if (effect.kind === 'conditional') {
      const branch = conditionHolds(game, effect.condition) ? effect.effects : effect.elseEffects ?? []
      addSummary(summary, summarizeEffects(game, branch))
      continue
    }
    if (effect.kind === 'deal_damage' && effect.target === 'gravehold') {
      if (typeof effect.amount === 'number') summary.graveholdDamage += effect.amount
    }
    if (effect.kind === 'deal_player_damage') {
      if (typeof effect.amount === 'number') {
        if (effect.selection === 'lowest_hp') summary.lowestPlayerDamage += effect.amount
        else summary.playerDamage += effect.amount
      }
    }
    if (effect.kind === 'gain_life' && effect.target === 'nemesis') {
      if (typeof effect.amount === 'number') summary.nemesisHeal += effect.amount
    }
    if (effect.kind === 'players_lose') summary.losesGame = true
  }
  return summary
}

function findSubBoardToken(game: GameState, tokenId: string) {
  return [...getSubBoardTokens(game)].reverse().find(token => token.tokenId === tokenId)
}

function previewRageborne(game: GameState, rules: NemesisRuleModule | undefined, definition: NemesisDef | undefined, increased: boolean): RageborneLivePreview {
  const fury = game.nemesis.counters.fury ?? 0
  const threshold = endTurnThreshold(game, definition, rules, 'fury')
    ?? definition?.standardRules.endTurnStrikeThreshold ?? 0
  const gain = rules?.unleashEffects ? counterGain(rules.unleashEffects, 'fury') : 1
  const nextFury = fury + gain
  const lossKey = increased ? definition?.increasedDifficultyRules : definition?.standardRules
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'rageborne',
    increased,
    fury,
    threshold,
    nextFury,
    strikeAfterNext: threshold > 0 && nextFury >= threshold,
    furyLossAfterStrike: lossKey?.furyLossAfterStrike ?? 0,
    strikeCards: game.nemesis.strikeDeck.length,
  }
}

function previewGluttons(game: GameState, rules: NemesisRuleModule | undefined, increased: boolean): GluttonsLivePreview {
  const devour = devourAmount(rules?.unleashEffectsFor?.(game) ?? rules?.unleashEffects)
  const least = leastExpensiveMarketPiles(game)
  const cheapestRemaining = least.reduce((best, choice) => Math.max(best, choice.remaining), 0)
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'gluttons',
    increased,
    devoured: game.nemesis.strikeDeck.length,
    devourAmount: devour,
    cheapestRemaining,
    shortfall: Math.max(0, devour - cheapestRemaining),
    topCardId: game.nemesis.strikeDeck[0],
  }
}

function previewCorruption(game: GameState, increased: boolean): CorruptionLivePreview {
  const deckCount = game.nemesis.corruptionDeck?.length ?? 0
  let heldByPlayers = 0
  for (const player of game.players) {
    for (const cardId of [...player.hand, ...player.deck, ...player.discard]) {
      if (getCard(cardId)?.type === 'corruption') heldByPlayers++
    }
  }
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'corruption',
    increased,
    deckCount,
    nextEmpty: deckCount === 0,
    emptyDamage: 2,
    heldByPlayers,
    coreRules: game.nemesis.type === 'crooked_mask_core',
  }
}

function previewOracle(game: GameState, rules: NemesisRuleModule | undefined, definition: NemesisDef | undefined, increased: boolean): OracleLivePreview {
  const pupil = game.nemesis.playArea.find(card => card.cardId === 'pupil_of_oblivion')
  const pupilCard = getCard('pupil_of_oblivion') as NemesisCardDef | undefined
  const expungeBlock = (pupilCard?.nemesisEffects ?? []).find(block =>
    block.condition?.kind === 'source_minion_life' &&
    block.condition.comparison === 'at_least' &&
    block.effects.some(effect => effect.kind === 'expunge_nemesis_specific_deck'))
  const expungeThreshold = expungeBlock?.condition?.kind === 'source_minion_life'
    ? expungeBlock.condition.amount
    : 0
  const unleash = rules?.unleashEffectsFor?.(game) ?? rules?.unleashEffects
  const unleashLifeGain = minionLifeGain(unleash, 'pupil_of_oblivion')
  const pupilLife = pupil?.lifeTokens ?? 0
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'oracle',
    increased,
    pupilInPlay: !!pupil,
    pupilLife,
    unleashLifeGain,
    nextPupilLife: pupil ? pupilLife + unleashLifeGain : 0,
    expungeThreshold,
    expungePending: !!pupil && expungeThreshold > 0 && pupilLife >= expungeThreshold,
    vortexDeck: game.nemesis.strikeDeck.length,
    damageOnlyCardId: definition?.damageOnlyFromCardIds?.[0],
  }
}

function previewTimeless(game: GameState, rules: NemesisRuleModule | undefined, definition: NemesisDef | undefined, increased: boolean): TimelessLivePreview {
  const tokens = game.nemesis.counters.nemesis ?? 0
  const threshold = endTurnThreshold(game, definition, rules, 'nemesis') ?? 0
  const unleash = rules?.unleashEffectsFor?.(game) ?? rules?.unleashEffects
  const nextTokens = tokens + counterGain(unleash, 'nemesis')
  const finalityAvailable = game.nemesis.strikeDiscard.filter(cardId => cardId === 'finality').length
  const summons = threshold > 0 ? Math.floor(nextTokens / threshold) : 0
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'timeless',
    increased,
    tokens,
    threshold,
    nextTokens,
    finalityAvailable,
    topCardId: game.nemesis.strikeDeck[0],
    shortfall: summons > 0 && finalityAvailable < summons,
  }
}

function previewProphet(game: GameState, rules: NemesisRuleModule | undefined, definition: NemesisDef | undefined, increased: boolean): ProphetLivePreview {
  const tokens = game.nemesis.counters.nemesis ?? 0
  const threshold = endTurnThreshold(game, definition, rules, 'nemesis') ?? 0
  const unleash = rules?.unleashEffectsFor?.(game) ?? rules?.unleashEffects
  const nextTokens = tokens + counterGain(unleash, 'nemesis')
  const healOnUnleash = lifeGain(unleash, 'nemesis')
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'prophet',
    increased,
    tokens,
    threshold,
    nextTokens,
    healOnUnleash,
    prophecyDeck: game.nemesis.strikeDeck.length,
    topProphecyCardId: game.nemesis.strikeDeck[0],
    prophecyReady: threshold > 0 && nextTokens >= threshold,
  }
}

function previewTerror(game: GameState, rules: NemesisRuleModule | undefined, playerId: string | undefined, increased: boolean): TerrorLivePreview {
  const subBoard = rules?.subBoard
  const placement = subBoard?.placement
  const armorRegions = [...(placement?.regionIds ?? [])]
  const worldRoute = [...(subBoard?.tokenRoute?.('terror') ?? [])]
  const tokens = getSubBoardTokens(game)
  const armorTokenId = placement?.tokenId ?? 'nemesis'
  const occupiedArmor = new Set(tokens.filter(token => token.tokenId === armorTokenId).map(token => token.regionId))
  const covered = armorRegions.filter(regionId => occupiedArmor.has(regionId)).length
  const vulnerable = subBoard ? (rules?.isVulnerable?.(game) ?? false) : false
  const damageMultiplier = rules?.modifyDamageTaken?.(game, 1) ?? 1
  const actorId = playerId ?? (game.currentTurn !== 'nemesis' ? game.currentTurn : undefined)
  const player = actorId ? game.players.find(candidate => candidate.id === actorId) : undefined
  const armorSteps: NemesisLiveStep[] = armorRegions.map((regionId, index) => {
    const occupied = occupiedArmor.has(regionId)
    const cost = placement?.cost ?? 0
    const enabled = !!actorId && canPlaceNemesisSubBoardToken(game, actorId, armorTokenId, regionId)
    return {
      id: regionId,
      position: index + 1,
      current: occupied,
      next: false,
      occupied,
      count: occupied ? 1 : 0,
      regionIds: [regionId],
      action: placement ? {
        kind: 'place_token' as const,
        tokenId: armorTokenId,
        regionId,
        cost,
        enabled: occupied ? false : enabled,
      } : undefined,
    }
  })
  const terrorToken = findSubBoardToken(game, 'terror')
  const currentIndex = terrorToken ? worldRoute.indexOf(terrorToken.regionId) : -1
  const cycles = subBoard?.returnToStartAtRouteEnd === true || subBoard?.cycleRoute === true
  let nextIndex = currentIndex
  if (currentIndex >= 0 && worldRoute.length > 0) {
    nextIndex = currentIndex + 1 < worldRoute.length ? currentIndex + 1 : (cycles ? 0 : currentIndex)
  }
  const nextRegionId = nextIndex >= 0 ? worldRoute[nextIndex] : undefined
  const worldsplitterSteps: NemesisLiveStep[] = worldRoute.map((regionId, index) => ({
    id: regionId,
    position: index + 1,
    current: index === currentIndex,
    next: index === nextIndex && nextIndex !== currentIndex,
    occupied: index === currentIndex,
    count: index === currentIndex ? 1 : 0,
    regionIds: [regionId],
    summary: summarizeEffects(game, subBoard?.effectsForRegion?.(game, 'terror', regionId) ?? []),
  }))
  const nextEffects = nextRegionId && subBoard?.effectsForRegion
    ? subBoard.effectsForRegion(game, 'terror', nextRegionId)
    : []
  const summary = summarizeEffects(game, nextEffects)
  const unleash = rules?.unleashEffectsFor?.(game) ?? rules?.unleashEffects ?? []
  const heal = lifeGain(unleash, 'nemesis')
  const advance = flattenEffects(unleash).some(effect => effect.kind === 'advance_sub_board_token')
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'terror',
    increased,
    armorCovered: covered,
    armorTotal: armorRegions.length,
    vulnerable,
    damageMultiplier,
    placementCost: placement?.cost ?? 0,
    aether: player ? getSpendableAether(player, 'general') : 0,
    armorSteps,
    worldsplitterSteps,
    worldsplitterPosition: currentIndex + 1,
    nextWorldsplitterPosition: nextIndex + 1,
    nextRegionId,
    nextGraveholdDamage: summary.graveholdDamage,
    nextNemesisHeal: summary.nemesisHeal,
    nextPlayerDamage: summary.playerDamage,
    nextUnleashHeals: heal > 0 && !advance,
    unleashHealAmount: heal,
    regenerationInPlay: game.nemesis.playArea.some(card => card.cardId === 'regeneration'),
    armorEffectsSuppressed: game.nemesis.playArea.some(card =>
      (getCard(card.cardId) as NemesisCardDef).suppressesNemesisSubBoardEffects === subBoard?.id,
    ),
  }
}

function previewQueen(game: GameState, rules: NemesisRuleModule | undefined, increased: boolean): QueenLivePreview {
  const route = [...(rules?.subBoard?.tokenRoute?.('husk') ?? [])]
  const maxHusks = route.length
  const husks = getSubBoardTokens(game).filter(token => token.tokenId === 'husk').length
  const unleash = rules?.unleashEffectsFor?.(game) ?? rules?.unleashEffects ?? []
  const placeEffect = unleash.find((effect): effect is Extract<CardEffect, { kind: 'place_sub_board_token' }> =>
    effect.kind === 'place_sub_board_token' && effect.tokenId === 'husk')
  const spawnPerUnleash = placeEffect && typeof placeEffect.amount === 'number' ? placeEffect.amount : 0
  const overflowEffect = flattenEffects(placeEffect?.overflow ?? [])
    .find((effect): effect is Extract<CardEffect, { kind: 'deal_damage' }> =>
      effect.kind === 'deal_damage' && effect.target === 'gravehold')
  const overflowPerHusk = typeof overflowEffect?.amount === 'number' ? overflowEffect.amount : 0
  const rawNext = husks + spawnPerUnleash
  const nextHusks = maxHusks > 0 ? Math.min(maxHusks, rawNext) : rawNext
  const overflowDamage = Math.max(0, rawNext - (maxHusks || rawNext)) * overflowPerHusk
  const swarm = carapaceQueenSwarmEffects()[0]
  const options = swarm?.kind === 'choose_one' ? swarm.options : []
  const tiers: NemesisLiveTier[] = options.map(option => {
    const regionIds = route.filter((_, index) => tokenCountConditionMatches(option.condition, index + 1, 'husk'))
    return {
      id: option.id,
      regionIds,
      active: tokenCountConditionMatches(option.condition, husks, 'husk'),
      loses: effectsLoseGame(option.effects),
    }
  })
  const huskLife = rules?.subBoardTokenMaxLife?.(game, 'husk') ?? 1
  const healsOnTurnEnd = !!rules?.onAnyTurnEnd && rules.onAnyTurnEnd(game, getNemesisDefinition(game.nemesis.definitionId)).length > 0
  const broodwomb = game.nemesis.playArea.find(card => card.cardId === 'broodwomb')
  const broodwombImmune = !!broodwomb && (rules?.preventDamageToMinion?.(game, broodwomb) ?? false)
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'queen',
    increased,
    husks,
    maxHusks,
    spawnPerUnleash,
    nextHusks,
    overflowDamage,
    overflowPerHusk,
    tiers,
    currentTier: tiers.find(tier => tier.active)?.id,
    huskLife,
    huskHealsOnTurnEnd: !!healsOnTurnEnd,
    splitCost: rules?.subBoardTokenDamageDistribution?.cost ?? 0,
    broodwombInPlay: !!broodwomb,
    broodwombImmune,
  }
}

function previewHorde(game: GameState, increased: boolean): HordeLivePreview {
  const troggs = troggMinionsInPlay(game)
  const troggsByTag: Record<string, number> = {}
  let sampleTag: string | undefined
  for (const trogg of troggs) {
    const tag = minionTagOf(game, trogg)
    if (!tag) continue
    troggsByTag[tag] = (troggsByTag[tag] ?? 0) + 1
    sampleTag ??= tag
  }
  const sampleId = sampleTag
    ?? game.nemesis.strikeDeck.find(cardId => (TROGG_MINION_TAGS as readonly string[]).includes(cardId))
    ?? 'orp'
  const definition = getCard(sampleId) as NemesisCardDef | undefined
  const troggLife = (definition?.life ?? 2) + (increased ? definition?.increasedDifficultyLifeBonus ?? 1 : 0)
  const deck = game.nemesis.strikeDeck
  const discard = game.nemesis.strikeDiscard
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'horde',
    increased,
    troggsInPlay: troggs.length,
    troggsByTag,
    troggLife,
    troggDeck: deck.length,
    troggDiscard: discard.length,
    nextTroggCardId: deck[0],
    shuffleBeforeDraw: deck.length === 0 && discard.length > 0,
  }
}

function previewBlight(game: GameState, rules: NemesisRuleModule | undefined, definition: NemesisDef | undefined, increased: boolean): BlightLivePreview {
  const route = [...(rules?.subBoard?.tokenRoute?.('blight') ?? [])]
  const token = findSubBoardToken(game, 'blight')
  const currentIndex = token ? route.indexOf(token.regionId) : -1
  const turnStart = definition ? rules?.onNemesisTurnStart?.(game, definition) ?? [] : []
  const advanceNext = activeEffects(game, turnStart)
    .filter(effect => effect.kind === 'advance_sub_board_token' && effect.tokenId === 'blight').length
  const advancing = currentIndex >= 0 && advanceNext > 0
  const targetIndex = currentIndex >= 0
    ? Math.min(route.length - 1, currentIndex + (advancing ? advanceNext : 0))
    : -1
  const traversedRegionIds = advancing
    ? route.slice(currentIndex + 1, targetIndex + 1)
    : []
  const nextRegionId = advancing && targetIndex >= 0 ? route[targetIndex] : undefined
  const steps: NemesisLiveStep[] = route.map((regionId, index) => ({
    id: regionId,
    position: index + 1,
    current: index === currentIndex,
    next: advancing && index > currentIndex && index <= targetIndex,
    occupied: index === currentIndex,
    count: index === currentIndex ? 1 : 0,
    regionIds: [regionId],
    summary: summarizeEffects(game, rules?.subBoard?.effectsForRegion?.(game, 'blight', regionId) ?? []),
  }))
  const summary = emptySummary()
  for (const regionId of traversedRegionIds) {
    const regionEffects = rules?.subBoard?.effectsForRegion?.(game, 'blight', regionId) ?? []
    addSummary(summary, summarizeEffects(game, regionEffects))
  }
  const unleash = rules?.unleashEffectsFor?.(game) ?? rules?.unleashEffects ?? []
  const fallback = activeEffects(game, unleash)
    .find((effect): effect is Extract<CardEffect, { kind: 'gain_nemesis_supply_card' }> =>
      effect.kind === 'gain_nemesis_supply_card')
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'blight',
    increased,
    jadeSupply: game.nemesis.strikeDeck.filter(cardId => cardId === 'tainted_jade').length,
    emptySupplyFallbackDamage: fallback?.emptyFallbackDamage ?? 0,
    advanceNext,
    position: currentIndex + 1,
    nextPosition: targetIndex + 1,
    currentRegionId: currentIndex >= 0 ? route[currentIndex] : undefined,
    nextRegionId,
    steps,
    nextSummary: summary,
  }
}

function previewWayward(game: GameState, rules: NemesisRuleModule | undefined, playerId: string | undefined, increased: boolean): WaywardLivePreview {
  const route = [...(rules?.subBoard?.tokenRoute?.('wayward') ?? [])]
  const position = waywardPosition(game) ?? 0
  const currentIndex = position > 0 ? route.findIndex(regionId => regionId === `p${position}`) : -1
  const cycles = rules?.subBoard?.cycleRoute === true
  const nextIndex = currentIndex >= 0
    ? (currentIndex + 1 < route.length ? currentIndex + 1 : (cycles ? 0 : currentIndex))
    : -1
  const nextPosition = nextIndex >= 0 ? nextIndex + 1 : 0
  const steps: NemesisLiveStep[] = route.map((regionId, index) => ({
    id: regionId,
    position: index + 1,
    current: index === currentIndex,
    next: index === nextIndex && nextIndex !== currentIndex,
    occupied: index === currentIndex,
    count: index === currentIndex ? 1 : 0,
    regionIds: [regionId],
  }))
  const actorId = playerId ?? (game.currentTurn !== 'nemesis' ? game.currentTurn : game.players[0]?.id)
  const player = actorId ? game.players.find(candidate => candidate.id === actorId) : undefined
  const misaligned = actorId && rules?.misalignedPreppedSpellCount
    ? rules.misalignedPreppedSpellCount(game, actorId)
    : 0
  const prepared = player
    ? player.breaches.reduce((total, breach) =>
      breach.present === false ? total : total + breach.prepSpells.length, 0)
    : 0
  const unleash = rules?.unleashEffects ?? []
  const gravehold = allNestedEffects(unleash)
    .filter((effect): effect is Extract<CardEffect, { kind: 'deal_damage' }> =>
      effect.kind === 'deal_damage' && effect.target === 'gravehold')
    .reduce((sum, effect) => sum + (typeof effect.amount === 'number' ? effect.amount : 0), 0)
  return {
    nemesisType: game.nemesis.type,
    mechanic: 'wayward',
    increased,
    position,
    nextPosition,
    alignedBreachIndex: position,
    misalignedSpells: misaligned,
    alignedSpells: Math.max(0, prepared - misaligned),
    warperInPlay: game.nemesis.playArea.some(card => card.cardId === 'warper'),
    netherspawnInPlay: game.nemesis.playArea.some(card => card.cardId === 'netherspawn'),
    unleashGraveholdDamage: gravehold,
    steps,
  }
}

/**
 * Pure live-state query for the single-player Nemesis mechanics panel.
 * Reads shared rule modules, card data and sub-board routes instead of re-declaring rules.
 */
export function getNemesisLivePreview(game: GameState, playerId?: string): NemesisLivePreview | null {
  const { rules, definition } = activeNemesisRules(game)
  const type = game.nemesis.type
  const increased = usesIncreasedDifficulty(game.nemesis.difficulty)
  if (type === 'rageborne') return previewRageborne(game, rules, definition, increased)
  if (type === 'prince_of_gluttons') return previewGluttons(game, rules, increased)
  if (type === 'crooked_mask' || type === 'crooked_mask_core') return previewCorruption(game, increased)
  if (type === 'oracle_of_filth') return previewOracle(game, rules, definition, increased)
  if (type === 'the_timeless') return previewTimeless(game, rules, definition, increased)
  if (type === 'twice_dead_prophet') return previewProphet(game, rules, definition, increased)
  if (type === 'the_terror_in_brass') return previewTerror(game, rules, playerId, increased)
  if (type === 'carapace_queen') return previewQueen(game, rules, increased)
  if (type === 'horde_crone') return previewHorde(game, increased)
  if (type === 'blight_lord') return previewBlight(game, rules, definition, increased)
  if (type === 'wayward_one') return previewWayward(game, rules, playerId, increased)
  return null
}
