import type {
  CardChoice, CardEffect, CardEffectCondition, CardSelectionSource, DecisionTextDescriptor, GameState, MarketPileChoice,
  NemesisCardDef, NemesisCardInPlay, NemesisDiscardCost, NemesisEffectTrigger,
  NemesisResolutionState, PendingEffectResolution, PendingDecision, PlayerState, PreppedSpellChoice,
} from '../types'
import { getCard, getNemesisDefinition, MAGES } from '../data'
import { usesIncreasedDifficulty } from '../types'
import { getNemesisRules } from '../nemesis/registry'
import { fixedDevourMarketPiles, marketPileChoices } from '../nemesis/market'
import { logMessage } from './action-log'
import { shuffle } from './decks'
import { gameRandom } from './random'
import { getSpendableAether, spendAether } from './aether'
import { autoSelectSameCardChoices } from './sequential-card-selection'
import { ensurePlayerCollections } from './player-state'
import { getPlayer } from './zones'
import { markNemesisCardRowArrival, orderedNemesisMainCards } from './nemesis-card-order'
import { syncSubBoardTokenLife } from './sub-board'
import {
  createCardInstance, ensureCardInstanceZone, insertCardInstanceAt,
  markCardInstanceRevealed, removeCardInstanceAt, resetCardInstancesAfterShuffle,
} from './card-instances'
import {
  createCardInZone, destroyCardFromZone, destroySelectedPlayerCards, getBreachCardInstanceZone, getNemesisCardStackZone,
  getNemesisCardInstanceZone, moveCardBetweenZones, moveNemesisPlayCardToZone, placeTemporaryCardInZone,
  recordCardDestruction, recordCardMove, recordCardShuffle, recordCardTemporary,
} from './card-movement'
import type { checkGameOver as CheckGameOver, checkTurnEndGameOver as CheckTurnEndGameOver, dealDamage as DealDamage } from './combat'
import { destroyedCardTriggerEffects } from './destroy-triggers'

export interface NemesisTurnServices {
  conditionMatches(game: GameState, playerId: undefined, condition?: CardEffectCondition, sourceCardId?: string): boolean
  runEffectResolution(game: GameState, resolution: PendingEffectResolution): string[]
  resolveEffects: typeof import('../engine').resolveEffects
  createDecision(
    game: GameState,
    prompt: string,
    kind: PendingDecision['kind'],
    details: Record<string, unknown>,
    sourceCardId?: string,
    text?: DecisionTextDescriptor,
  ): PendingDecision
  setPendingDecision: typeof import('../engine').setPendingDecision
  checkGameOver: typeof CheckGameOver
  checkTurnEndGameOver: typeof CheckTurnEndGameOver
  dealDamage: typeof DealDamage
  getCardChoices(game: GameState, playerId: string, source: CardSelectionSource): CardChoice[]
  getPreppedSpellChoices(game: GameState): PreppedSpellChoice[]
  getPreppedSpellCost(game: GameState, playerId: string, breachIndex: number, spellIndex: number): number | null
  discardSelectedCards(game: GameState, playerId: string, choices: CardChoice[], preserveSelectionOrder?: boolean): string[]
  drawCardsForPlayer(game: GameState, playerId: string, amount: number): number
}

export interface NemesisDiscardAction {
  instanceId: string
  cardId: string
  cardName: string
  costs: NemesisDiscardCost[]
}

export function createNemesisTurnRuntime(services: NemesisTurnServices) {
  const {
    conditionMatches, runEffectResolution, resolveEffects, createDecision, setPendingDecision,
    checkGameOver, checkTurnEndGameOver, dealDamage, getCardChoices, getPreppedSpellChoices, getPreppedSpellCost,
    discardSelectedCards, drawCardsForPlayer,
  } = services

function ensureNemesisRuntime(g: GameState): void {
  const n = g.nemesis
  n.strikeDeck ??= []
  n.strikeDiscard ??= []
  n.counters ??= {}
  n.nemesisTurnNumber ??= 0
  n.cardInstanceCounter = [...n.playArea, ...(n.setAsideCards ?? [])].reduce(
    (highest, card) => Math.max(highest, card.placedAt, card.displayOrder ?? 0), n.cardInstanceCounter ?? 0,
  )
  for (const card of n.playArea) {
    card.instanceId ??= `${card.cardId}:${card.placedAt}`
    createCardInstance(g, card.cardId, true, card.instanceId)
  }
  n.deckInstanceIds = ensureCardInstanceZone(g, n.deck, n.deckInstanceIds)
  n.discardInstanceIds = ensureCardInstanceZone(g, n.discard, n.discardInstanceIds, true)
  n.strikeDeckInstanceIds = ensureCardInstanceZone(g, n.strikeDeck, n.strikeDeckInstanceIds)
  n.strikeDiscardInstanceIds = ensureCardInstanceZone(g, n.strikeDiscard, n.strikeDiscardInstanceIds, true)
}

function cardInstanceKey(card: NemesisCardInPlay): string {
  return card.instanceId ?? `${card.cardId}:${card.placedAt}`
}

function initializeNemesisTurn(g: GameState): void {
  ensureNemesisRuntime(g)
  const n = g.nemesis
  n.nemesisTurnNumber = (n.nemesisTurnNumber ?? 0) + 1
  g.nemesisResolution = {
    step: 'main',
    mainQueue: orderedNemesisMainCards(n.playArea).map(cardInstanceKey),
    mainIndex: 0,
  }
}

function activeNemesisCard(
  g: GameState, resolution: NemesisResolutionState,
): NemesisCardInPlay | null {
  const key = resolution.activeCardInstanceId
  if (!key) return null
  return g.nemesis.playArea.find(card => cardInstanceKey(card) === key) ?? null
}

function discardNemesisCard(g: GameState, card: NemesisCardInPlay): void {
  const sourceIndex = g.nemesis.playArea.indexOf(card)
  g.nemesis.playArea = g.nemesis.playArea.filter(candidate => candidate !== card)
  const instanceId = card.instanceId ?? `${card.cardId}:${card.placedAt}`
  insertCardInstanceAt(g, g.nemesis.discard, g.nemesis.discardInstanceIds ??= [], {
    cardId: card.cardId, instanceId, revealed: true,
  }, 0, true)
  recordCardMove(g, instanceId, card.cardId,
    { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: sourceIndex },
    { zoneId: 'nemesis:nemesis_discard', zone: 'nemesis_discard', ownerId: 'nemesis', index: 0 },
    'discard')
}

/** Move a resolved Attack or depleted Power to the Nemesis discard. */
function discardCompletedNemesisCard(g: GameState, resolution: NemesisResolutionState): void {
  if (!resolution.activeCardPendingDiscard) return
  const card = activeNemesisCard(g, resolution)
  const isSetAsideForTurnOrderReset = card?.cardType === 'power' &&
    g.nemesis.turnOrderDeckResetCardId === card.cardId &&
    (!g.nemesis.turnOrderDeckResetCardInstanceId ||
      cardInstanceKey(card) === g.nemesis.turnOrderDeckResetCardInstanceId)
  const isSetAsideByCardRule = card?.cardType === 'power' &&
    (getCard(card.cardId) as NemesisCardDef).setAsideWhenResolved === true
  if ((isSetAsideForTurnOrderReset || isSetAsideByCardRule) && card) {
    const sourceIndex = g.nemesis.playArea.indexOf(card)
    g.nemesis.playArea = g.nemesis.playArea.filter(candidate => candidate !== card)
    g.nemesis.setAsideCards ??= []
    if (!g.nemesis.setAsideCards.some(candidate => cardInstanceKey(candidate) === cardInstanceKey(card))) {
      markNemesisCardRowArrival(g, card)
      g.nemesis.setAsideCards.push(card)
      recordCardMove(g, cardInstanceKey(card), card.cardId,
        { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: sourceIndex },
        { zoneId: 'nemesis:set_aside', zone: 'nemesis_set_aside', ownerId: 'nemesis', index: g.nemesis.setAsideCards.length - 1 },
        'return')
    }
  } else if (card?.cardType === 'power' &&
    (getCard(card.cardId) as NemesisCardDef).returnToSpecificDeckOnResolve === true) {
    const destination = getNemesisCardInstanceZone(g, 'strike_deck')
    if (moveNemesisPlayCardToZone(g, card, destination, destination.cards.length, 'return')) {
      markCardInstanceRevealed(g, card.instanceId ?? `${card.cardId}:${card.placedAt}`)
    }
  } else if (card?.cardType === 'attack' || card?.cardType === 'power') {
    discardNemesisCard(g, card)
  }
  clampSubBoardTokenLife(g)
  resolution.activeCardPendingDiscard = undefined
}

function usesDevouredPile(g: GameState): boolean {
  return getNemesisDefinition(g.nemesis.definitionId)?.specificPileKind === 'devoured'
}

function activeNemesisRules(g: GameState) {
  const definition = getNemesisDefinition(g.nemesis.definitionId)
  return getNemesisRules(definition?.rulesModuleId ?? g.nemesis.definitionId)
}

/** Keep sub-board token life consistent with the current maximum from the active rules. */
function clampSubBoardTokenLife(g: GameState): void {
  const rules = activeNemesisRules(g)
  if (!rules?.subBoardTokenMaxLife) return
  syncSubBoardTokenLife(g, tokenId => rules.subBoardTokenMaxLife?.(g, tokenId))
}

function emptyMarketPileCount(g: GameState): number {
  return g.market.piles.filter(pile => pile.remaining <= 0).length
}

/** Move the requested cards to the Devoured pile, applying its empty-pile rule. */
function devourMarketPile(g: GameState, pileIndex: number, amount: number): string[] {
  const pile = g.market.piles[pileIndex]
  if (!usesDevouredPile(g) || !pile || amount <= 0) return [logMessage(g, 'No supply pile can be Devoured', 'log.nemesisError.noSupplyDevour')]
  if (pile.remaining <= 0) return [logMessage(g, `${getCard(pile.cardId).name} is empty — Devour does not begin`,
    'log.nemesis.emptySupply', { targetCardId: pile.cardId })]

  const devoured = Math.min(amount, pile.remaining)
  pile.remaining -= devoured
  const strikeDeck = getNemesisCardInstanceZone(g, 'strike_deck')
  for (let index = 0; index < devoured; index++) {
    createCardInZone(g, strikeDeck, pile.cardId, 0, 'effect', true)
  }

  const messages = [logMessage(g, `Devoured ${devoured} ${getCard(pile.cardId).name} card(s)`,
    'log.nemesis.devour', { targetCardId: pile.cardId, count: devoured })]
  const missing = amount - devoured
  if (missing > 0) messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, missing * 2))
  if (!g.gameOver && g.market.piles.every(candidate => candidate.remaining <= 0)) {
    const gameOver = checkGameOver(g)
    if (gameOver) messages.push(gameOver)
  }
  return messages
}

function fixedDevourPile(
  g: GameState,
  pile: Extract<CardEffect, { kind: 'devour_market_cards' }>['pile'],
  cardType?: 'gem' | 'relic' | 'spell',
): MarketPileChoice | null {
  if (pile === 'choose') return null
  return fixedDevourMarketPiles(g, pile, cardType)[0] ?? null
}

function nemesisEffectBlocks(
  card: NemesisCardDef, trigger: NemesisEffectTrigger,
): number {
  return card.nemesisEffects?.filter(block => block.trigger === trigger).length ?? 0
}

function resolveNemesisCardEffects(
  g: GameState,
  resolution: NemesisResolutionState,
  card: NemesisCardDef,
  trigger: NemesisEffectTrigger,
): string[] {
  const effects = card.nemesisEffects
    ?.filter(block => block.trigger === trigger)
    .filter(block => conditionMatches(g, undefined, block.condition, card.id))
    .flatMap(block => block.effects) ?? []
  const depletedPower = trigger === 'power_resolved'
    ? activeNemesisCard(g, resolution)
    : null
  const afterPowerTokenRemoved = depletedPower && (depletedPower.powerTokens ?? 0) <= 0
    ? activeNemesisRules(g)?.afterPowerTokenRemoved?.(g, depletedPower) ?? []
    : []
  if (trigger === 'persistent') {
    effects.push(...(activeNemesisRules(g)?.additionalPersistentEffects?.(g, card) ?? []))
  }
  if (effects.length === 0 && afterPowerTokenRemoved.length === 0) return []
  return runEffectResolution(g, {
    sourceCardId: card.id,
    remainingEffects: [
      ...effects,
      ...(afterPowerTokenRemoved.length > 0
        ? [{ kind: 'finish_active_nemesis_card' as const }, ...afterPowerTokenRemoved]
        : []),
    ],
    nemesisResume: true,
  })
}

function getNemesisDrawAbilityPlayer(g: GameState, cardType: NemesisCardDef['type']): PlayerState | null {
  if (cardType !== 'attack' && cardType !== 'power') return null
  return g.players.find(player => {
    const def = MAGES[player.mageType]
    if (!def || player.charge < player.chargeThreshold) return false
    if (def.abilityTrigger.kind !== 'nemesis_card_drawn') return false
    return def.abilityTrigger.cardType === 'attack_or_power' || def.abilityTrigger.cardType === cardType
  }) ?? null
}

/**
 * Advance the current Nemesis turn until it completes or a later phase adds a
 * player decision. The progress object is serializable so it can be saved at
 * every step without relying on a call stack.
 */
function advanceNemesisTurn(g: GameState): string[] {
  if (g.currentTurn !== 'nemesis') return [logMessage(g, 'It is not the Nemesis turn', 'log.nemesisError.notNemesisTurn')]
  // A lethal effect must end the Nemesis state machine immediately. This
  // guard also protects callers that try to advance again after a game-over
  // message has already been shown.
  if (g.gameOver) return []
  ensureNemesisRuntime(g)
  if (!g.nemesisResolution) initializeNemesisTurn(g)
  const resolution = g.nemesisResolution!
  const messages: string[] = []

  if (!resolution.turnStartResolved && !g.pendingDecision && !g.pendingEffect && activeNemesisRules(g)?.onNemesisTurnStart) {
    resolution.turnStartResolved = true
    const nemesisDefinition = getNemesisDefinition(g.nemesis.definitionId)
    const startEffects = activeNemesisRules(g)?.onNemesisTurnStart?.(g, nemesisDefinition) ?? []
    if (startEffects.length > 0) {
      messages.push(...resolveEffects(g, undefined, startEffects, undefined, 0, undefined, true))
      return messages
    }
  }

  while (!g.gameOver && !g.pendingDecision && !g.pendingEffect && g.nemesisResolution) {
    if (resolution.step === 'main') {
      // Keep a depleted Power visible while its effect resolution is paused by
      // a player decision. The continuation reaches this point again after the
      // decision and only then moves the card to the Nemesis discard pile.
      discardCompletedNemesisCard(g, resolution)
      const key = resolution.mainQueue[resolution.mainIndex]
      if (!key) {
        resolution.step = 'draw'
        g.currentPhase = 'nemesis_draw'
        messages.push(logMessage(g, 'Nemesis Main Phase complete — entering Draw Phase', 'log.nemesis.drawPhase'))
        continue
      }

      const card = g.nemesis.playArea.find(candidate => cardInstanceKey(candidate) === key)
      resolution.mainIndex++
      if (!card) continue
      const definition = getCard(card.cardId) as NemesisCardDef
      if (resolution.activeCardInstanceId !== key) resolution.mainEffectConfirmed = false
      resolution.activeCardInstanceId = key
      resolution.activeCardId = card.cardId

      const enteredThisTurn = card.enteredOnNemesisTurn === g.nemesis.nemesisTurnNumber
      const confirmationTrigger: NemesisEffectTrigger = card.cardType === 'minion'
        ? 'persistent' : 'power_resolved'
      const needsMainConfirmation = !enteredThisTurn && (
        card.cardType === 'minion'
          ? nemesisEffectBlocks(definition, 'persistent') > 0
          : true
      )
      if (needsMainConfirmation && !resolution.mainEffectConfirmed) {
        resolution.activeTrigger = confirmationTrigger
        const decision = createDecision(
          g,
          card.cardType === 'minion'
            ? `Resolve Persistent: ${definition.name}`
            : `Resolve Power: ${definition.name}`,
          'confirm_nemesis_effect',
          { cardId: card.cardId, instanceId: key, trigger: confirmationTrigger },
          undefined,
          {
            key: card.cardType === 'minion'
              ? 'engine.prompt.confirmNemesisPersistent'
              : 'engine.prompt.confirmNemesisPower',
            params: { card: card.cardId },
          },
        )
        const error = setPendingDecision(g, decision)
        if (error) return [error]
        // The queue cursor advances only after the confirmed card has been
        // processed. Restore it while the visible confirmation is pending.
        resolution.mainIndex--
        messages.push(logMessage(g, `Waiting to resolve ${definition.name}`,
          'log.nemesis.waiting', { targetCardId: card.cardId }))
        return messages
      }
      resolution.mainEffectConfirmed = false
      if (card.cardType === 'minion') {
        if (!enteredThisTurn) {
          resolution.activeTrigger = 'persistent'
          const blockCount = nemesisEffectBlocks(definition, 'persistent')
          messages.push(logMessage(g, `Resolving Persistent for ${definition.name}${blockCount ? ` (${blockCount} block(s))` : ''}`,
            'log.nemesis.persistent', { targetCardId: card.cardId, count: blockCount }))
          messages.push(...resolveNemesisCardEffects(g, resolution, definition, 'persistent'))
          if (g.pendingDecision || g.pendingEffect) return messages
        }
        resolution.activeCardInstanceId = undefined
        resolution.activeCardId = undefined
        resolution.activeTrigger = undefined
        continue
      }

      if (enteredThisTurn) {
        messages.push(logMessage(g, `${definition.name} was placed this turn — its Power does not decrease`,
          'log.nemesis.placed', { targetCardId: card.cardId }))
        resolution.activeCardInstanceId = undefined
        resolution.activeCardId = undefined
        resolution.activeTrigger = undefined
        continue
      }

      card.powerTokens = Math.max(0, (card.powerTokens ?? 0) - 1)
      messages.push(logMessage(g, `${definition.name} loses 1 Power token (${card.powerTokens} remaining)`,
        'log.nemesis.countdown', { targetCardId: card.cardId, count: card.powerTokens }))
      if (card.powerTokens > 0) {
        resolution.activeCardInstanceId = undefined
        resolution.activeCardId = undefined
        resolution.activeTrigger = undefined
        continue
      }

      resolution.activeTrigger = 'power_resolved'
      const blockCount = nemesisEffectBlocks(definition, 'power_resolved')
      messages.push(logMessage(g, `Power depleted for ${definition.name}${blockCount ? ` — resolving ${blockCount} block(s)` : ''}`,
        'log.nemesis.depleted', { targetCardId: card.cardId, count: blockCount }))
      resolution.activeCardPendingDiscard = true
      messages.push(...resolveNemesisCardEffects(g, resolution, definition, 'power_resolved'))
      if (g.pendingDecision || g.pendingEffect) return messages
      discardCompletedNemesisCard(g, resolution)
      resolution.activeCardInstanceId = undefined
      resolution.activeCardId = undefined
      resolution.activeTrigger = undefined
      continue
    }

    if (resolution.step === 'draw') {
      g.currentPhase = 'nemesis_draw'
      if (resolution.drawnCardId && resolution.drawnCardProcessed) {
        discardCompletedNemesisCard(g, resolution)
        resolution.drawnCardId = undefined
        resolution.drawnCardInstanceId = undefined
        resolution.drawnCardProcessed = undefined
        resolution.drawnCardResponseHandled = undefined
        resolution.drawnCardCancelled = undefined
        resolution.drawnCardRevealed = undefined
        resolution.step = 'complete'
        continue
      }
      const nemesisDeck = getNemesisCardInstanceZone(g, 'nemesis_deck')
      const drawnCard = resolution.drawnCardId
        ? undefined
        : removeCardInstanceAt(g, nemesisDeck.cards, nemesisDeck.instanceIds, 0)
      const cardId = resolution.drawnCardId ?? drawnCard?.cardId
      if (!cardId) {
        if (!resolution.emptyDeckUnleashResolved) {
          resolution.emptyDeckUnleashResolved = true
          messages.push(logMessage(g, 'Nemesis deck is empty — unleash three times instead of drawing',
            'log.nemesis.empty'))
          messages.push(...resolveEffects(
            g,
            undefined,
            [{ kind: 'unleash', amount: 3 }],
            undefined,
            0,
            undefined,
            true,
          ))
          if (g.pendingDecision || g.pendingEffect) return messages
          if (!g.nemesisResolution) return messages
        }
        resolution.step = 'complete'
        continue
      }
      resolution.drawnCardId = cardId
      resolution.drawnCardInstanceId ??= drawnCard?.instanceId
      if (resolution.drawnCardInstanceId) markCardInstanceRevealed(g, resolution.drawnCardInstanceId)
      if (drawnCard) {
        recordCardTemporary(g, drawnCard.instanceId, drawnCard.cardId,
          { zoneId: nemesisDeck.zoneId, zone: 'nemesis_deck', ownerId: 'nemesis', index: 0 },
          { zoneId: 'temporary:nemesis_draw', zone: 'temporary', ownerId: 'nemesis', index: 0 },
          'reveal')
        const gameOver = getNemesisDefinition(g.nemesis.definitionId)?.deckEmptyLoses &&
          nemesisDeck.cards.length === 0 ? checkGameOver(g) : null
        if (gameOver) {
          messages.push(gameOver)
          return messages
        }
      }
      const definition = getCard(cardId) as NemesisCardDef
      if (!resolution.drawnCardRevealed) {
        resolution.drawnCardRevealed = true
        const decision = createDecision(
          g,
          `Nemesis drew ${definition.name}`,
          'confirm_nemesis_draw',
          { cardId },
          undefined,
          { key: 'engine.prompt.confirmNemesisDraw', params: { card: cardId } },
        )
        const error = setPendingDecision(g, decision)
        if (error) return [error]
        messages.push(logMessage(g, `Nemesis card revealed: ${definition.name}`,
          'log.nemesis.reveal', { targetCardId: cardId }))
        return messages
      }
      if (!resolution.drawnCardResponseHandled) {
        resolution.drawnCardResponseHandled = true
        const abilityPlayer = getNemesisDrawAbilityPlayer(g, definition.type)
        if (abilityPlayer) {
          messages.push(logMessage(g, `${MAGES[abilityPlayer.mageType]!.abilityName} is available before ${definition.name} resolves`,
            'log.nemesis.ability', { targetCardId: cardId, abilityMage: abilityPlayer.mageType }))
          messages.push(...resolveEffects(
            g,
            abilityPlayer.id,
            [{ kind: 'activate_ability', mageId: abilityPlayer.id }],
            `ability:${MAGES[abilityPlayer.mageType]!.abilityName}`,
            0,
            undefined,
            true,
          ))
          if (g.pendingDecision || g.pendingEffect) return messages
          continue
        }
      }
      if (resolution.drawnCardCancelled) {
        resolution.drawnCardProcessed = true
        if (resolution.drawnCardInstanceId) {
          recordCardDestruction(g, resolution.drawnCardInstanceId, cardId,
            { zoneId: 'temporary:nemesis_draw', zone: 'temporary', ownerId: 'nemesis', index: 0 }, 'effect')
        }
        messages.push(logMessage(g, `${definition.name} has no effect and will not enter play`,
          'log.nemesis.ignored', { targetCardId: cardId }))
        continue
      }
      resolution.drawnCardProcessed = true
      if (definition.type === 'attack') {
        messages.push(logMessage(g, `Drew Attack: ${definition.name} — resolve immediately`,
          'log.nemesis.attack', { targetCardId: cardId }))
        const counter = (g.nemesis.cardInstanceCounter ?? 0) + 1
        g.nemesis.cardInstanceCounter = counter
        const placedInstanceId = resolution.drawnCardInstanceId ?? `${cardId}:${counter}`
        const placed: NemesisCardInPlay = {
          cardId,
          cardType: 'attack',
          placedAt: counter,
          instanceId: placedInstanceId,
          enteredOnNemesisTurn: g.nemesis.nemesisTurnNumber,
        }
        createCardInstance(g, cardId, true, placed.instanceId)
        g.nemesis.playArea.push(placed)
        recordCardMove(g, placedInstanceId, cardId,
          { zoneId: 'temporary:nemesis_draw', zone: 'temporary', ownerId: 'nemesis', index: 0 },
          { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: g.nemesis.playArea.length - 1 },
          'nemesis_turn')
        resolution.activeCardInstanceId = placed.instanceId
        resolution.activeCardId = cardId
        resolution.activeCardPendingDiscard = true
        const blockCount = nemesisEffectBlocks(definition, 'immediately')
        if (blockCount) messages.push(logMessage(g, `Resolving ${blockCount} immediate effect block(s)`,
          'log.nemesis.immediate', { count: blockCount }))
        messages.push(...resolveNemesisCardEffects(g, resolution, definition, 'immediately'))
        if (g.pendingDecision || g.pendingEffect) return messages
      } else {
        const counter = (g.nemesis.cardInstanceCounter ?? 0) + 1
        g.nemesis.cardInstanceCounter = counter
        const placedInstanceId = resolution.drawnCardInstanceId ?? `${cardId}:${counter}`
        const placed: NemesisCardInPlay = {
          cardId,
          cardType: definition.type,
          placedAt: counter,
          instanceId: placedInstanceId,
          enteredOnNemesisTurn: g.nemesis.nemesisTurnNumber,
          ...(definition.displayRow ? { displayRow: definition.displayRow } : {}),
          ...(definition.type === 'minion'
            ? {
                lifeTokens: (definition.life ?? 0) + (usesIncreasedDifficulty(g.nemesis.difficulty)
                  ? definition.increasedDifficultyLifeBonus ?? 0
                  : 0),
                ...(definition.nemesisTokens != null ? { nemesisTokens: definition.nemesisTokens } : {}),
                ...(definition.minionTag ? { minionTag: definition.minionTag } : {}),
              }
            : { powerTokens: definition.power ?? 0 }),
        }
        createCardInstance(g, cardId, true, placed.instanceId)
        g.nemesis.playArea.push(placed)
        recordCardMove(g, placedInstanceId, cardId,
          { zoneId: 'temporary:nemesis_draw', zone: 'temporary', ownerId: 'nemesis', index: 0 },
          { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: g.nemesis.playArea.length - 1 },
          'nemesis_turn')
        clampSubBoardTokenLife(g)
        messages.push(logMessage(g, `Drew ${definition.type === 'minion' ? 'Minion' : 'Power'}: ${definition.name} — placed in play`,
          'log.nemesis.enter', { targetCardId: cardId, type: definition.type }))
        const blockCount = nemesisEffectBlocks(definition, 'immediately')
        if (blockCount) messages.push(logMessage(g, `Resolving ${blockCount} immediate effect block(s)`,
          'log.nemesis.immediate', { count: blockCount }))
        messages.push(...resolveNemesisCardEffects(g, resolution, definition, 'immediately'))
        if (g.pendingDecision || g.pendingEffect) return messages
      }
      continue
    }

    g.currentPhase = 'nemesis_draw'
    const nemesisDefinition = getNemesisDefinition(g.nemesis.definitionId)
    const endTurnRule = activeNemesisRules(g)?.endTurn
    if (nemesisDefinition && endTurnRule?.shouldResolve(g, nemesisDefinition) &&
      (!resolution.endTurnRuleResolved || endTurnRule.repeat === true)) {
      messages.push(endTurnRule.messageKey ? logMessage(g, endTurnRule.message, endTurnRule.messageKey) : endTurnRule.message)
      resolution.endTurnRuleResolved = true
      messages.push(...resolveEffects(
        g,
        undefined,
        endTurnRule.effects,
        endTurnRule.sourceCardId,
        0,
        undefined,
        true,
      ))
      if (g.pendingDecision || g.pendingEffect) return messages
      continue
    }
    if (!resolution.anyTurnEndResolved && activeNemesisRules(g)?.onAnyTurnEnd) {
      resolution.anyTurnEndResolved = true
      clampSubBoardTokenLife(g)
      const turnEndDefinition = getNemesisDefinition(g.nemesis.definitionId)
      const turnEndEffects = turnEndDefinition
        ? activeNemesisRules(g)?.onAnyTurnEnd?.(g, turnEndDefinition) ?? []
        : []
      if (turnEndEffects.length > 0) {
        messages.push(...resolveEffects(g, undefined, turnEndEffects, undefined, 0, undefined, true))
        if (g.pendingDecision || g.pendingEffect) return messages
        continue
      }
    }
    g.nemesisResolution = null
    messages.push(logMessage(g, 'Nemesis turn complete', 'log.nemesis.complete'))
    const turnEndOutcome = checkTurnEndGameOver(g)
    if (turnEndOutcome) messages.push(turnEndOutcome)
  }
  return messages
}

function resolveNemesisMainPhase(g: GameState): string[] {
  if (g.currentTurn !== 'nemesis') return [logMessage(g, 'It is not the Nemesis turn', 'log.nemesisError.notNemesisTurn')]
  ensureNemesisRuntime(g)
  if (!g.nemesisResolution) initializeNemesisTurn(g)
  g.nemesisResolution!.step = 'main'
  g.currentPhase = 'nemesis_main'
  return advanceNemesisTurn(g)
}

function resolveNemesisDrawPhase(g: GameState): string[] {
  if (g.currentTurn !== 'nemesis') return [logMessage(g, 'It is not the Nemesis turn', 'log.nemesisError.notNemesisTurn')]
  ensureNemesisRuntime(g)
  if (!g.nemesisResolution) initializeNemesisTurn(g)
  g.nemesisResolution!.step = 'draw'
  g.currentPhase = 'nemesis_draw'
  return advanceNemesisTurn(g)
}



function drawStrikeCard(g: GameState): string | null {
  ensureNemesisRuntime(g)
  if (g.nemesis.strikeDeck.length === 0 && g.nemesis.strikeDiscard.length > 0) shuffleStrikeDeck(g)
  const deck = getNemesisCardInstanceZone(g, 'strike_deck')
  if (!deck.cards.length) return null
  const resolution = g.pendingEffect
  if (resolution) {
    const card = removeCardInstanceAt(g, deck.cards, deck.instanceIds, 0)
    if (!card) return null
    resolution.revealedStrikeCardInstanceId = card.instanceId
    recordCardTemporary(g, card.instanceId, card.cardId,
      { zoneId: deck.zoneId, zone: 'strike_deck', ownerId: 'nemesis', index: 0 },
      { zoneId: 'temporary:strike_resolution', zone: 'temporary', ownerId: 'nemesis', index: 0 },
      'reveal')
    return card.cardId
  }
  const card = removeCardInstanceAt(g, deck.cards, deck.instanceIds, 0)
  if (!card) return null
  g.nemesis.resolvingStrikeCardId = card.cardId
  g.nemesis.resolvingStrikeCardInstanceId = card.instanceId
  recordCardTemporary(g, card.instanceId, card.cardId,
    { zoneId: deck.zoneId, zone: 'strike_deck', ownerId: 'nemesis', index: 0 },
    { zoneId: 'temporary:strike_resolution', zone: 'temporary', ownerId: 'nemesis', index: 0 },
    'reveal')
  return card.cardId
}

/** Return a resolved Strike to the auxiliary deck and shuffle it back in. */
function returnStrikeCardToDeck(g: GameState, cardId: string, instanceId?: string): void {
  ensureNemesisRuntime(g)
  const deck = getNemesisCardInstanceZone(g, 'strike_deck')
  const resolvingInstanceId = instanceId ?? (
    g.nemesis.resolvingStrikeCardId === cardId ? g.nemesis.resolvingStrikeCardInstanceId : undefined
  )
  if (resolvingInstanceId) {
    placeTemporaryCardInZone(g, resolvingInstanceId, cardId,
      { zoneId: 'temporary:strike_resolution', zone: 'temporary', ownerId: 'nemesis', index: 0 },
      deck, deck.cards.length, 'return', true)
    if (g.nemesis.resolvingStrikeCardInstanceId === resolvingInstanceId) {
      g.nemesis.resolvingStrikeCardId = undefined
      g.nemesis.resolvingStrikeCardInstanceId = undefined
    }
  } else {
    const discard = getNemesisCardInstanceZone(g, 'strike_discard')
    const index = discard.cards.findIndex(candidate => candidate === cardId)
    if (index >= 0) moveCardBetweenZones(g, discard, index, deck, deck.cards.length, 'return')
    else createCardInZone(g, deck, cardId, deck.cards.length, 'return', true)
  }
  shuffleStrikeDeck(g)
}

function shuffleStrikeDeck(g: GameState): void {
  const deck = getNemesisCardInstanceZone(g, 'strike_deck')
  const discard = getNemesisCardInstanceZone(g, 'strike_discard')
  while (discard.cards.length > 0) {
    moveCardBetweenZones(g, discard, discard.cards.length - 1, deck, deck.cards.length, 'shuffle')
  }
  const shuffled = shuffle(deck.cards.map((cardId, index) => ({
    cardId, instanceId: deck.instanceIds[index]!,
  })), gameRandom(g))
  deck.cards.splice(0, deck.cards.length, ...shuffled.map(card => card.cardId))
  deck.instanceIds.splice(0, deck.instanceIds.length, ...shuffled.map(card => card.instanceId))
  resetCardInstancesAfterShuffle(g, deck.instanceIds)
  deck.instanceIds.forEach((instanceId, index) => {
    recordCardShuffle(g, instanceId, deck.cards[index]!, {
      zoneId: deck.zoneId, zone: deck.zone, ownerId: deck.ownerId, index,
    })
  })
}

  function nemesisCardByInstance(g: GameState, instanceId: string): NemesisCardInPlay | null {
    ensureNemesisRuntime(g)
    return g.nemesis.playArea.find(card => cardInstanceKey(card) === instanceId) ?? null
  }
  
  function costIsCurrentlyPayable(g: GameState, playerId: string, cost: NemesisDiscardCost): boolean {
    const player = getPlayer(g, playerId)
    if (cost.kind === 'spend_aether') return getSpendableAether(player, 'general') >= Math.max(0, cost.amount)
    if (cost.kind === 'lose_charge') return player.charge >= Math.max(0, cost.amount)
    if (cost.kind === 'destroy_prepped_spells') {
      return eligiblePreppedSpellsForNemesisCost(g, playerId, cost).length >= Math.max(0, cost.amount)
    }
    if (cost.kind === 'discard_cards') return getCardChoices(g, playerId, cost.source).length >= Math.max(0, cost.amount)
    const candidates = getCardChoices(g, playerId, cost.source)
      .filter(choice => getCard(choice.cardId).cost >= (cost.minCost ?? 0))
    return candidates.length >= Math.max(0, cost.amount)
  }
  
  function eligiblePreppedSpellsForNemesisCost(
    g: GameState,
    payerPlayerId: string,
    cost: Extract<NemesisDiscardCost, { kind: 'destroy_prepped_spells' }>,
  ): PreppedSpellChoice[] {
    return getPreppedSpellChoices(g).filter(choice =>
      (cost.playerScope === 'any_player' || choice.playerId === payerPlayerId) &&
      (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) >= (cost.minCost ?? 0),
    )
  }
  
  function costsAreCurrentlyPayable(g: GameState, playerId: string, costs: NemesisDiscardCost[]): boolean {
    const player = getPlayer(g, playerId)
    let aether = getSpendableAether(player, 'general')
    let charge = player.charge
    for (const cost of costs) {
      if (cost.kind === 'spend_aether') {
        aether -= Math.max(0, cost.amount)
        if (aether < 0) return false
      } else if (cost.kind === 'lose_charge') {
        charge -= Math.max(0, cost.amount)
        if (charge < 0) return false
      } else if (!costIsCurrentlyPayable(g, playerId, cost)) {
        return false
      }
    }
    return true
  }

  function pendingNemesisDiscardCostsArePayable(g: GameState, pending: NonNullable<GameState['pendingNemesisDiscard']>): boolean {
    const player = getPlayer(g, pending.playerId)
    let aether = getSpendableAether(player, 'general')
    let charge = player.charge
    for (const [costIndex, cost] of pending.costs.entries()) {
      if (cost.kind === 'spend_aether') {
        aether -= Math.max(0, cost.amount)
        if (aether < 0) return false
      } else if (cost.kind === 'lose_charge') {
        charge -= Math.max(0, cost.amount)
        if (charge < 0) return false
      } else if (cost.kind === 'discard_cards') {
        const paid = pending.selectedCardPayments
          .filter(payment => payment.costIndex === costIndex && payment.applied)
          .reduce((sum, payment) => sum + payment.choices.length, 0)
        const remaining = Math.max(0, cost.amount - paid)
        if (remaining > 0 && getCardChoices(g, pending.playerId, cost.source).length < remaining) return false
      } else if (!costIsCurrentlyPayable(g, pending.playerId, cost)) {
        return false
      }
    }
    return true
  }

  function waitForNemesisDiscardCardMotions(g: GameState): string[] {
    const pending = g.pendingNemesisDiscard
    if (!pending) return [logMessage(g, 'No pending To Discard action', 'log.nemesisError.noPendingToDiscard')]
    pending.awaitingCardMotions = true
    const decision = createDecision(g, 'Waiting for card movement', 'await_card_motions', {})
    const error = setPendingDecision(g, decision)
    if (error) {
      pending.awaitingCardMotions = false
      return [error]
    }
    return [`Decision required: ${decision.prompt}`]
  }
  
  /** Return Power cards that the active player can legally discard this Main Phase. */
  function getNemesisDiscardActions(
    g: GameState, playerId: string, includePending = false,
  ): NemesisDiscardAction[] {
    if (
      g.currentPhase !== 'main' || g.currentTurn !== playerId || g.pendingDecision || g.pendingEffect ||
      (g.pendingNemesisDiscard && !includePending)
    ) return []
    const actions: NemesisDiscardAction[] = []
    for (const card of g.nemesis.playArea) {
      if (card.cardType !== 'power') continue
      const definition = getCard(card.cardId) as NemesisCardDef
      const costs = definition.toDiscard?.costs ?? []
      if (costs.length === 0 || !costsAreCurrentlyPayable(g, playerId, costs)) continue
      actions.push({
        instanceId: cardInstanceKey(card),
        cardId: card.cardId,
        cardName: definition.name,
        costs: costs.map(cost => ({ ...cost })),
      })
    }
    return actions
  }
  
  function finishNemesisDiscard(g: GameState): string[] {
    const pending = g.pendingNemesisDiscard
    if (!pending) return [logMessage(g, 'No pending To Discard action', 'log.nemesisError.noPendingToDiscard')]
    const card = nemesisCardByInstance(g, pending.cardInstanceId)
    if (!card || card.cardType !== 'power') {
      g.pendingNemesisDiscard = null
      return [logMessage(g, 'The Power card can no longer be discarded', 'log.nemesisError.powerNoLongerDiscardable')]
    }
    const definition = getCard(card.cardId) as NemesisCardDef
    const action: NemesisDiscardAction = {
      instanceId: pending.cardInstanceId,
      cardId: card.cardId,
      cardName: definition.name,
      costs: pending.costs,
    }
  
    const player = getPlayer(g, pending.playerId)
    if (!pendingNemesisDiscardCostsArePayable(g, pending)) {
      g.pendingNemesisDiscard = null
      return [logMessage(g, 'The To Discard cost can no longer be paid', 'log.nemesisError.toDiscardCostUnpayable')]
    }
  
    const messages: string[] = []
    for (const cost of pending.costs) {
      if (cost.kind === 'spend_aether') {
        spendAether(player, Math.max(0, cost.amount), 'general')
        messages.push(logMessage(g, `Spent ${Math.max(0, cost.amount)} Aether to discard ${action.cardName}`,
          'log.powerCost.spendAether', { amount: Math.max(0, cost.amount), targetCardId: action.cardId }))
      } else if (cost.kind === 'lose_charge') {
        player.charge -= Math.max(0, cost.amount)
        messages.push(logMessage(g, `${player.mageType} loses ${Math.max(0, cost.amount)} charge to discard ${action.cardName}`,
          'log.powerCost.loseCharge', { playerMageType: player.mageType, amount: Math.max(0, cost.amount), targetCardId: action.cardId }))
      }
    }
    const paidDiscardCostIndices = new Set<number>()
    for (const payment of pending.selectedCardPayments) {
      const cost = pending.costs[payment.costIndex]
      if (cost?.kind === 'discard_cards') paidDiscardCostIndices.add(payment.costIndex)
      const removed = payment.applied ? [] : cost?.kind === 'discard_cards'
        ? discardSelectedCards(g, pending.playerId, payment.choices, true)
        : destroySelectedPlayerCards(g, pending.playerId, payment.choices)
      ensurePlayerCollections(player)
      const actionWord = cost?.kind === 'discard_cards' ? 'Discarded' : 'Destroyed'
      if (!payment.applied) messages.push(logMessage(g, `${actionWord} ${removed.map(id => getCard(id).name).join(', ')} to discard ${action.cardName}`,
        cost?.kind === 'discard_cards' ? 'log.powerCost.discardCards' : 'log.powerCost.destroyCards',
        { cards: removed.join(','), targetCardId: action.cardId }))
      if (!payment.applied && cost?.kind !== 'discard_cards' && removed.length > 0) {
        const triggerEffects = destroyedCardTriggerEffects(
          removed.map(cardId => ({ cardId, destroyedByPlayerId: pending.playerId })), undefined)
        if (triggerEffects.length > 0 && !g.pendingDecision && !g.pendingEffect) {
          messages.push(...resolveEffects(g, pending.playerId, triggerEffects, undefined, 0, pending.playerId))
        }
      }
    }
    for (const costIndex of paidDiscardCostIndices) {
      const cost = pending.costs[costIndex]
      if (cost?.kind !== 'discard_cards' || (cost.drawAfter ?? 0) <= 0) continue
      const drawn = drawCardsForPlayer(g, pending.playerId, cost.drawAfter!)
      messages.push(logMessage(g, `${player.mageType} draws ${drawn} card${drawn === 1 ? '' : 's'} after paying ${action.cardName}'s To Discard cost`,
        'log.powerCost.drawAfter', { playerMageType: player.mageType, amount: drawn, targetCardId: action.cardId }))
    }
    for (const payment of pending.selectedPreppedSpellPayments) {
      const removed: string[] = []
      for (const choice of [...payment.choices].sort((a, b) => b.spellIndex - a.spellIndex)) {
        const owner = getPlayer(g, choice.playerId)
        const breach = owner.breaches.find(item => item.index === choice.breachIndex)
        if (!breach || breach.prepSpells[choice.spellIndex] !== choice.cardId) continue
        const source = getBreachCardInstanceZone(g, owner.id, breach.index)
        const destroyed = destroyCardFromZone(g, source, choice.spellIndex)
        if (destroyed) removed.push(destroyed)
      }
      messages.push(logMessage(g, `Destroyed ${removed.map(id => getCard(id).name).join(', ')} to discard ${action.cardName}`,
        'log.powerCost.destroyCards', { cards: removed.join(','), targetCardId: action.cardId }))
    }
  
    if (definition.returnToSpecificDeckOnDiscard) {
      if (definition.discardUnderCardsToNemesisDiscard) {
        const stack = getNemesisCardStackZone(g, card)
        const discard = getNemesisCardInstanceZone(g, 'nemesis_discard')
        while (stack.cards.length > 0) {
          moveCardBetweenZones(g, stack, 0, discard, 0, 'discard', { reveal: true })
        }
      }
      const deck = getNemesisCardInstanceZone(g, 'strike_deck')
      const instanceId = card.instanceId ?? `${card.cardId}:${card.placedAt}`
      if (moveNemesisPlayCardToZone(g, card, deck, deck.cards.length, 'return')) {
        markCardInstanceRevealed(g, instanceId)
      }
    } else {
      const sourceIndex = g.nemesis.playArea.indexOf(card)
      g.nemesis.playArea = g.nemesis.playArea.filter(candidate => candidate !== card)
      const discardIndex = 0
      insertCardInstanceAt(g, g.nemesis.discard, g.nemesis.discardInstanceIds ??= [], {
        cardId: card.cardId,
        instanceId: card.instanceId ?? `${card.cardId}:${card.placedAt}`,
        revealed: true,
      }, discardIndex, true)
      recordCardMove(g, card.instanceId ?? `${card.cardId}:${card.placedAt}`, card.cardId,
        { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: sourceIndex },
        { zoneId: 'nemesis:nemesis_discard', zone: 'nemesis_discard', ownerId: 'nemesis', index: discardIndex },
        'discard')
    }
    clampSubBoardTokenLife(g)
    g.pendingNemesisDiscard = null
    const deckName = getNemesisDefinition(g.nemesis.definitionId)?.specificDeckName ?? 'Nemesis specific deck'
    messages.push(definition.returnToSpecificDeckOnDiscard
      ? logMessage(g, `Returned ${action.cardName} to the bottom of the ${deckName}`,
        'log.powerCost.returned', { targetCardId: action.cardId, deckOwner: g.nemesis.definitionId, deck: deckName })
      : logMessage(g, `Discarded Power: ${action.cardName}`,
        'log.powerCost.discardedPower', { targetCardId: action.cardId }))
    return messages
  }
  
  function continueNemesisDiscard(g: GameState): string[] {
    const pending = g.pendingNemesisDiscard
    if (!pending) return [logMessage(g, 'No pending To Discard action', 'log.nemesisError.noPendingToDiscard')]
    while (pending.nextCostIndex < pending.costs.length) {
      const cost = pending.costs[pending.nextCostIndex]!
      pending.nextCostIndex++
      if (cost.kind === 'destroy_prepped_spells') {
        const candidates = eligiblePreppedSpellsForNemesisCost(g, pending.playerId, cost)
        const amount = Math.max(0, cost.amount)
        if (candidates.length < amount) {
          g.pendingNemesisDiscard = null
          return [logMessage(g, 'The To Discard spell requirement is no longer available', 'log.nemesisError.spellRequirementUnavailable')]
        }
        if (candidates.length === amount) {
          pending.selectedPreppedSpells.push(...candidates)
          pending.selectedPreppedSpellPayments.push({ costIndex: pending.nextCostIndex - 1, choices: candidates })
          continue
        }
        const decision = createDecision(g,
          `Choose ${amount} prepped spell(s) to destroy to discard the Power`,
          'select_prepped_spells',
          { candidates, min: amount, max: amount },
          undefined,
          { key: 'engine.prompt.powerDestroySpells', params: { count: amount } },
        )
        const error = setPendingDecision(g, decision)
        if (error) return [error]
        return [`Decision required: ${decision.prompt}`]
      }
      if (cost.kind !== 'destroy_cards' && cost.kind !== 'discard_cards') continue
  
      const candidates = getCardChoices(g, pending.playerId, cost.source)
        .filter(choice => cost.kind === 'discard_cards' || getCard(choice.cardId).cost >= (cost.minCost ?? 0))
      const amount = Math.max(0, cost.amount)
      const costIndex = pending.nextCostIndex - 1
      const alreadyPaid = cost.kind === 'discard_cards'
        ? pending.selectedCardPayments
          .filter(payment => payment.costIndex === costIndex && payment.applied)
          .reduce((sum, payment) => sum + payment.choices.length, 0)
        : 0
      const remaining = Math.max(0, amount - alreadyPaid)
      if (remaining === 0) continue
      if (candidates.length < remaining) {
        g.pendingNemesisDiscard = null
        return [logMessage(g, 'The To Discard card requirement is no longer available', 'log.nemesisError.cardRequirementUnavailable')]
      }
      const sequentialHandDiscard = cost.kind === 'discard_cards' &&
        (cost.selectionMode === 'one_at_a_time' ||
          (cost.selectionMode !== 'together' && amount > 1))
      if (sequentialHandDiscard) {
        const automatic = autoSelectSameCardChoices(candidates, remaining)
        if (automatic) {
          pending.selectedCards.push(...automatic)
          pending.selectedCardPayments.push({ costIndex, choices: automatic, applied: true })
          const removed = discardSelectedCards(g, pending.playerId, automatic, true)
          if (removed.length > 0) {
            return [
              logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')} to pay the Power cost`,
                'log.powerCost.discardForCost', { cards: removed.join(',') }),
              ...waitForNemesisDiscardCardMotions(g),
            ]
          }
          continue
        }
        const decision = createDecision(g,
          `Choose one card to discard the Power (${remaining} remaining)`,
          'select_cards',
          { source: cost.source, candidates, min: 1, max: 1, layout: 'instant-card-choice' },
          undefined,
          { key: 'engine.prompt.powerDiscardOne', params: { count: remaining } },
        )
        const error = setPendingDecision(g, decision)
        if (error) return [error]
        return [`Decision required: ${decision.prompt}`]
      }
      if (candidates.length === amount) {
        pending.selectedCards.push(...candidates)
        pending.selectedCardPayments.push({ costIndex, choices: candidates })
        continue
      }
      const actionPrompt = cost.kind === 'discard_cards'
        ? `Choose ${amount} card(s) to discard the Power`
        : `Choose ${amount} card(s) to destroy to discard the Power`
      const decision = createDecision(g,
        actionPrompt,
        'select_cards',
        { source: cost.source, candidates, min: amount, max: amount, layout: 'simple' },
        undefined,
        {
          key: cost.kind === 'discard_cards' ? 'engine.prompt.powerDiscard' : 'engine.prompt.powerDestroy',
          params: { count: amount },
        },
      )
      const error = setPendingDecision(g, decision)
      if (error) return [error]
      return [`Decision required: ${decision.prompt}`]
    }
    return finishNemesisDiscard(g)
  }
  
  /** Begin a Power card's optional To Discard action, pausing for any required card choice. */
  function discardNemesisPower(g: GameState, playerId: string, instanceId: string): string[] {
    if (g.pendingDecision || g.pendingEffect || g.pendingNemesisDiscard) return [logMessage(g, 'Resolve the pending action first', 'log.nemesisError.resolvePendingFirst')]
    const action = getNemesisDiscardActions(g, playerId).find(candidate => candidate.instanceId === instanceId)
    if (!action) return [logMessage(g, 'This Power cannot be discarded right now', 'log.nemesisError.powerNotDiscardableNow')]
    g.pendingNemesisDiscard = {
      playerId,
      cardInstanceId: instanceId,
      costs: action.costs.map(cost => ({ ...cost })),
      nextCostIndex: 0,
      selectedCards: [],
      selectedPreppedSpells: [],
      selectedCardPayments: [],
      selectedPreppedSpellPayments: [],
    }
    return continueNemesisDiscard(g)
  }
  
  return {
    ensureNemesisRuntime, cardInstanceKey, initializeNemesisTurn, activeNemesisRules, usesDevouredPile, emptyMarketPileCount,
    devourMarketPile, fixedDevourPile, discardCompletedNemesisCard, advanceNemesisTurn,
    resolveNemesisMainPhase, resolveNemesisDrawPhase, drawStrikeCard, returnStrikeCardToDeck,
    getNemesisDiscardActions, continueNemesisDiscard, discardNemesisPower,
  }
}
