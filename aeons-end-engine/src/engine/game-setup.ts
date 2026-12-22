import { usesIncreasedDifficulty } from '../types'
import type {
  GameState, NemesisDifficulty, PendingDecision, Phase, PlayerId, PlayerState, ScenarioConfig,
} from '../types'
import {
  MAGES, createTwoPlayerScenario, getCard, getNemesisDefinition,
  getStartingSupplyPileCount, resolveMarketCardIds, resolveMageStartingCardId,
} from '../data'
import { buildTieredNemesisDeck } from '../data/wave1/nemeses/cards'
import { getNemesisRules } from '../nemesis/registry'
import { marketPileChoices } from '../nemesis/market'
import { buildTrinketDeck, TRINKET_DECK_CARD_IDS } from '../data/wave9/special-decks/trinkets'
import { scenarioIncludesTrinketDeck } from './trinket-deck-policy'
import { initializeCardInstanceZone, markCardInstanceHidden, markCardInstanceRevealed } from './card-instances'
import { captureCardInstanceLocations } from './card-movement'
import { shuffle } from './decks'
import { gameRandom, isSeed, newSeed } from './random'
import { clone } from './utilities'
import { ensurePlayerCollections } from './player-state'

const STARTING_LIFE_ADJUSTMENTS: Record<NemesisDifficulty, { player: number; gravehold: number; nemesis: number }> = {
  beginner: { player: 2, gravehold: 5, nemesis: -10 },
  standard: { player: 0, gravehold: 0, nemesis: 0 },
  increased: { player: 0, gravehold: 0, nemesis: 0 },
  extinction: { player: -2, gravehold: -5, nemesis: 10 },
}

export interface GameSetupServices {
  createDecision(
    game: GameState,
    prompt: string,
    kind: PendingDecision['kind'],
    details: Record<string, unknown>,
  ): PendingDecision
  resolveMageSetups(game: GameState): string[]
}

export function playerIdForMage(mageType: string): PlayerId {
  const mage = MAGES[mageType]
  if (!mage) throw new Error(`Unknown Mage: ${mageType}`)
  return `wave${mage.wave}_${mage.type.toUpperCase()}`
}

export function buildScenarioTurnOrder(scenario: ScenarioConfig, playerIds: PlayerId[], random: () => number = Math.random): string[] {
  const count = playerIds.length
  const copies = count === 1 ? 3 : count === 2 ? 2 : 1
  const wild = count === 3 ? 1 : 0
  if (count !== scenario.playerCount || count < 1 || count > 4 || new Set(playerIds).size !== count ||
    scenario.id !== (count === 2 ? 'two_player' : 'multi_player') || scenario.playerTurnOrderCardsPerPlayer !== copies ||
    (scenario.wildTurnOrderCards ?? 0) !== wild || scenario.nemesisTurnOrderCards !== 2 ||
    scenario.turnOrderDeckSize !== count * copies + wild + 2) throw new Error('Invalid scenario turn-order configuration')
  const cards = playerIds.flatMap(id => Array.from({ length: copies }, () => id))
  if (wild) cards.push('wild')
  return shuffle([...cards, 'nemesis', 'nemesis'], random)
}

function skipTrinketDeckShuffle(random: () => number): string[] {
  // Visible rooms omit the Wave 9 Trinket deck; consume the same shuffle draws
  // so seeded turn-order and setup streams stay unchanged.
  for (let index = TRINKET_DECK_CARD_IDS.length - 1; index > 0; index--) random()
  return []
}

// A market preview must not advance the in-game stream or change deck order.
export function seededMarket(seed: number, config: ScenarioConfig['marketSetup']) {
  return resolveMarketCardIds(config, gameRandom({ rngState: (seed ^ 0x9e3779b9) >>> 0 }))
}

export function createInitialGameState(
  scenarioOrMage1: ScenarioConfig | string,
  mage2Type: string | undefined,
  nemesisDifficulty: NemesisDifficulty,
  nemesisType: string,
  services: GameSetupServices,
): GameState {
  const scenario = typeof scenarioOrMage1 === 'string'
    ? createTwoPlayerScenario([scenarioOrMage1, mage2Type!], nemesisType, nemesisDifficulty)
    : scenarioOrMage1
  const mageDefs = scenario.mageTypes.map(type => MAGES[type])
  const nemesisDef = getNemesisDefinition(scenario.nemesisType)
  if (mageDefs.some(def => !def)) throw new Error('Scenario contains an unknown Mage')
  if (new Set(scenario.mageTypes).size !== mageDefs.length) {
    throw new Error('This Mage has already been selected by another player')
  }
  if (!nemesisDef) throw new Error(`Unknown Nemesis: ${scenario.nemesisType}`)

  const seed = scenario.seed === undefined ? newSeed() : scenario.seed
  if (!isSeed(seed)) throw new Error('Seed must be an unsigned 32-bit integer')
  const rng = { rngState: seed }
  const random = gameRandom(rng)
  const lifeAdjustment = STARTING_LIFE_ADJUSTMENTS[scenario.nemesisDifficulty]

  function createPlayer(id: string, definition: typeof mageDefs[number]): PlayerState {
    return {
      id, mageType: definition.type,
      hp: definition.hp + lifeAdjustment.player, maxHp: definition.hp + lifeAdjustment.player,
      deck: definition.startDeck.map(cardId => resolveMageStartingCardId(definition.wave, cardId)),
      hand: definition.startHand.map(cardId => resolveMageStartingCardId(definition.wave, cardId)),
      discard: [],
      playedThisTurn: [],
      swapZone: [...(definition.swapZone ?? [])],
      specificDeck: definition.specificDeckShuffled
        ? shuffle(definition.specificDeck ?? [], random)
        : [...(definition.specificDeck ?? [])],
      knownSpecificDeckCards: [],
      mageFormSide: definition.initialFormSide,
      mageSetupComplete: !(definition.setupEffects?.length),
      drawPhaseSetupComplete: false,
      spellsCastThisTurn: 0,
      playerCardsInPlay: [],
      playerCardSupplyTargets: [],
      playerCardPowerTokens: [],
      aetherTokens: 0,
      pulseTokens: 0,
      knowledge: 0,
      doomTokens: definition.tracksDoom ? 0 : undefined,
      cardPlayCountsThisTurn: {},
      conditionalAetherEarned: {},
      regularAetherSpent: 0,
      condAetherSpent: {},
      bonusAether: 0,
      breaches: clone(definition.breaches),
      charge: 0,
      chargeThreshold: definition.chargeThreshold,
      exhausted: false,
      destroyedCards: [],
      turnEffects: {
        nextBreachCostReductions: [],
        usedPreppedEffects: [],
        usedPlayerCardEffects: [],
        usedRecallEffects: {},
        usedBreachUpgradeEffects: [],
        prepSpellLimit: 1,
        prepSpellLimitByBreach: {},
      },
    }
  }

  const players = mageDefs.map(def => createPlayer(playerIdForMage(def.type), def))
  const marketPiles = seededMarket(seed, scenario.marketSetup).map(cardId => {
    const card = getCard(cardId)
    return { cardId, remaining: getStartingSupplyPileCount(card) }
  })
  const supplyMechanics = [...new Set(marketPiles.flatMap(pile => {
    const card = getCard(pile.cardId)
    return [...(card.mechanics ?? []), ...(card.developCost === undefined ? [] : ['develop' as const])]
  }))]
  const hasSwapZone = supplyMechanics.includes('swap') || mageDefs.some(definition =>
    definition.hasSwapZone === true || (definition.swapZone?.length ?? 0) > 0,
  )
  const hasDevelopZone = supplyMechanics.includes('develop') || mageDefs.some(definition =>
    definition.hasDevelopZone === true,
  )

  const basicNemesisPool = scenario.basicNemesisPool
  const nemesisDeck = scenario.playerCount === 2 && !basicNemesisPool
    ? nemesisDef.deckBuilder?.(random) ?? []
    : buildTieredNemesisDeck(nemesisDef, random, scenario.playerCount, basicNemesisPool)
  const strikeDeck = nemesisDef.specificDeckBuilder?.(random, scenario.playerCount) ?? []
  const corruptionDeck = nemesisDef.corruptionDeckBuilder?.(random) ?? []
  if (scenario.nemesisType === 'crooked_mask' && usesIncreasedDifficulty(scenario.nemesisDifficulty)) {
    // Increased Difficulty gives each Mage one unseen Corruption on the
    // bottom of their starting deck. Corruption deck order is top-first.
    for (const player of players) {
      const corruptionId = corruptionDeck.pop()
      if (corruptionId) player.deck.push(corruptionId)
    }
  }
  const trinketDeck = scenarioIncludesTrinketDeck(scenario) ? buildTrinketDeck(random) : skipTrinketDeckShuffle(random)
  const turnOrder = buildScenarioTurnOrder(scenario, players.map(player => player.id), random)

  const game: GameState = {
    seed, rngState: rng.rngState,
    scenario: clone({ ...scenario, seed }),
    players,
    nemesis: {
      definitionId: nemesisDef.type,
      name: nemesisDef.name,
      type: nemesisDef.type,
      hp: nemesisDef.hp + lifeAdjustment.nemesis, maxHp: nemesisDef.hp + lifeAdjustment.nemesis,
      difficultyLevel: nemesisDef.difficultyLevel,
      difficulty: scenario.nemesisDifficulty,
      deck: nemesisDeck, discard: [],
      strikeDeck, strikeDiscard: [],
      corruptionDeck,
      corruptionDeckRevealed: corruptionDeck.map(() => false),
      counters: { ...nemesisDef.startingCounters },
      playArea: [],
      tierAnnounced: [false, false, false],
    },
    gravehold: { hp: 30 + lifeAdjustment.gravehold, maxHp: 30 + lifeAdjustment.gravehold },
    market: { piles: marketPiles },
    developZone: [],
    trinketDeck,
    trinketDeckRevealed: trinketDeck.map(() => false),
    hasSwapZone,
    hasDevelopZone,
    supplyMechanics,
    turnOrderDeck: turnOrder, turnOrderDiscard: [],
    currentTurn: '', currentPhase: 'casting' as Phase,
    round: 1, gameOver: false, winner: null, timestamp: 0,
    pendingDecision: null,
    pendingEffect: null,
    pendingNemesisDiscard: null,
    nemesisResolution: null,
    decisionCounter: 0,
    damagePrevention: false,
  }

  game.nemesis.deckInstanceIds = initializeCardInstanceZone(game, game.nemesis.deck)
  game.nemesis.discardInstanceIds = initializeCardInstanceZone(game, game.nemesis.discard, true)
  game.nemesis.strikeDeckInstanceIds = initializeCardInstanceZone(game, game.nemesis.strikeDeck)
  if (nemesisDef.specificDeckVisibility === 'revealed') {
    for (const instanceId of game.nemesis.strikeDeckInstanceIds) markCardInstanceRevealed(game, instanceId)
  }
  game.nemesis.strikeDiscardInstanceIds = initializeCardInstanceZone(game, game.nemesis.strikeDiscard, true)
  game.nemesis.corruptionDeckInstanceIds = initializeCardInstanceZone(game, game.nemesis.corruptionDeck ?? [])
  game.trinketDeckInstanceIds = initializeCardInstanceZone(game, game.trinketDeck ?? [])
  for (const player of game.players) {
    // Normalize before the first render so UI queries cannot change replay state.
    ensurePlayerCollections(player)
    player.specificDeckInstanceIds = initializeCardInstanceZone(game, player.specificDeck ?? [])
  }
  game.cardInstanceStates ??= {}
  for (const card of game.nemesis.playArea) {
    const instanceId = card.instanceId ?? `${card.cardId}:${card.placedAt}`
    card.instanceId = instanceId
    game.cardInstanceStates![instanceId] = { cardId: card.cardId, revealed: true }
    markCardInstanceRevealed(game, instanceId)
  }

  // Assign saved physical identities before setup effects can move cards.
  captureCardInstanceLocations(game)
  // The starting Mage deck has known contents and order. A later shuffle
  // explicitly clears this memory for every copy in the deck.
  for (const player of game.players) {
    for (const instanceId of player.deckInstanceIds ?? []) {
      markCardInstanceRevealed(game, instanceId)
    }
    if (scenario.nemesisType === 'crooked_mask' && usesIncreasedDifficulty(scenario.nemesisDifficulty)) {
      const lastIndex = player.deck.length - 1
      const unseenCorruption = player.deckInstanceIds?.[lastIndex]
      if (unseenCorruption && getCard(player.deck[lastIndex]!).type === 'corruption') {
        // Increased Difficulty adds an unseen Corruption to the deck bottom.
        markCardInstanceHidden(game, unseenCorruption)
      }
    }
  }

  getNemesisRules(nemesisDef.rulesModuleId ?? nemesisDef.type)?.setup?.({
    game,
    definition: nemesisDef,
    marketPileChoices,
    createDecision: (prompt, kind, details) => services.createDecision(game, prompt, kind, details),
  })
  if (!game.pendingDecision && !game.pendingEffect) services.resolveMageSetups(game)
  // Setup may create or move cards; make every resulting zone identity-ready.
  captureCardInstanceLocations(game)
  return game
}
