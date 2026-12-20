import { usesIncreasedDifficulty } from '../types'
import type { BreachChoice, CardChoice, CardEffect, CardEffectOption, CardMoveZone, CardSelectionSource, CardZone, GameState, NemesisCardDef, NemesisCardInPlay, NemesisDrawContext, PendingEffectResolution } from '../types'
import type { SpendType } from './aether'
import type { EffectResolutionServices } from '../engine'
import { gainPlayerCharge } from './charge-feedback'
import { chargeLog, logMessage } from './action-log'
import { sufferPlayerDamageWithTriggers } from './combat'
import { getGainedSpellBreachChoices, prepGainedSpellToBreach } from './gained-spell-prep'
import { recordHealthChange } from './health-feedback'
import {
  getPlayer, preparePlayerDeckForRevealWithInstances, putPlayerCardInDeck,
  rememberOwnedTrinketInstance, returnCorruptionToBottom,
  shufflePlayerDiscardIntoDeck, shufflePlayerHandIntoDeck, takeCorruptionFromDeck,
  takeOwnedTrinketInstance,
} from './zones'
import {
  createCardInstance, ensureCardInstanceZone, findCardInstanceId, insertCardInstanceAt, markCardInstanceRevealed,
  removeCardInstanceAt, resetCardInstancesAfterShuffle,
} from './card-instances'
import {
  createCardInZone, destroyCardFromZone, ensurePendingSpellCastInstanceId,
  findCardInstanceInPlayerZones, getBreachCardInstanceZone, getNemesisCardStackZone,
  getNemesisCardInstanceZone, getPlayerCardInstanceZone, moveCardBetweenZones, moveNemesisPlayCardToZone,
  moveCardToTemporary,
  placeTemporaryCardInZone, recordCardDestruction, recordCardMove, recordCardShuffle, recordCardTemporary,
} from './card-movement'
import { availableCardEffectOptionIds } from './effect-conditions'
import { autoSelectSameCardChoices } from './sequential-card-selection'
import { addSubBoardToken, getSubBoardTokens, moveSubBoardToken, nextAvailableSubBoardRegion, removeSubBoardToken, syncSubBoardTokenLife } from './sub-board'
import { getDamageAllocationMinimums, getSourceMinion, isAlly, retainFullyResolvableOrMaximumTargets } from './targets'
import { gameRandom } from './random'
import { shouldPlaceDestroyedCorruptionInDiscard } from '../nemesis/crooked-mask'
import { getDualBreachPartnerIndex } from './dual-breach'
import { playersLoseByRule } from './combat'
import { destroyedCardTriggerEffects } from './destroy-triggers'
import { countMinionsInPlay, matchingMinionsInPlay, TROGG_MINION_TAGS } from './minion-tags'
import { shuffleNemesisSpecificDeck } from './specific-deck'
import { fixedDevourMarketPiles } from '../nemesis/market'

export function createEffectResolver(services: EffectResolutionServices) {
  const {
    activeNemesisRules,
    addRemainingEffects,
    advanceNemesisTurn,
    amountValue,
    applyFreeBreachFocus,
    applySpellDamageBonus,
    automaticallyAllocateDamage,
    availableRecallChoices,
    breachOnCastEffects,
    canConjureToBreach,
    captureEffectContext,
    cardNameMatchesAny,
    checkGameOver,
    checkPlayerDeath,
    clearPendingSpellCast,
    collectBreachOpenedEffects,
    collectPlayerCardTriggerEffects,
    conditionMatches,
    contextualizeCardEffectBlock,
    createDecision,
    damageEffectAmountValue,
    damageNemesis,
    dealDamage,
    dealNemesisTargetDamage,
    destroyCard,
    destroyExhaustedBreach,
    devourMarketPile,
    discardCollectiveCards,
    discardCompletedNemesisCard,
    discardPendingSpellCast,
    discardPreppedSpellChoices,
    discardSelectedCards,
    drawCardsForPlayer,
    drawStrikeCard,
    effectPlayerId,
    effectTargetPlayerId,
    emptyMarketPileCount,
    ensurePlayerCollections,
    ensureTrinketDeckState,
    findPlayerCardInPlayIndex,
    forgetSpecificDeckCard,
    gainCard,
    gainLife,
    gainPulseTokens,
    gainSwapZoneCard,
    getBreachChoices,
    getCard,
    getCardChoices,
    getCollectiveCardChoices,
    getDamageTargets,
    getDoomOwner,
    getEffectPlayerTargets,
    getExhaustBreachChoices,
    getLifeTargets,
    getMarketCardCost,
    getNemesisDefinition,
    getPlayer,
    getPlayerTargets,
    getPlayerTurnEffects,
    getPlayerTurnOrderCards,
    getPreppedSpellChoices,
    getPreppedSpellCost,
    getSelectedDamagePlayerTargets,
    getSelectedPlayerTargets,
    getSpendableAether,
    getSupplyPileGainEffects,
    getUnspentAether,
    getZoneCards,
    hasDeferredAdditionalDamage,
    isFaceDownPreppedSpell,
    isPresentBreach,
    losePulseTokens,
    marketPileChoices,
    matchingBlocks,
    moveGainedSupplyCardToDeck,
    optionalEffectAvailable,
    pauseEffect,
    pauseRevealTopCard,
    pendingDecision,
    playerCardPowerTokenCount,
    putPlayerCardIntoPlay,
    queuePlayerExhaustion,
    rememberSpecificDeckCard,
    rememberSpecificDeckTop,
    replenishTurnOrderDeckForReveal,
    resetBreachToStartingPosition,
    resolveSimultaneousEffectGroups,
    returnSelectedCard,
    returnStrikeCardToDeck,
    shuffle,
    setPendingDecision,
    spellBreachDamageBonus,
    spendAether,
    sufferPlayerDamage,
    toRoman,
    turnSpellDamageBonus,
    MAGES,
    MAX_PULSE_TOKENS
  } = services
  const specificDeckName = (g: GameState) =>
    getNemesisDefinition(g.nemesis.definitionId)?.specificDeckName ?? 'Nemesis specific deck'

  return function runEffectResolution(
  g: GameState, resolution: PendingEffectResolution,
): string[] {
  const messages: string[] = []
  const deferDamageUntilPrerequisitesResolve = (effect: CardEffect) => {
    // Keep a damage effect that depends on a later choice inside its current
    // card-effect block. Appending it to the whole resolution queue can put it
    // after resolve_spell_damage_bonus, which mistakes the cast for a spell
    // with no damage and creates a separate bonus-only damage instance.
    const blockEndIndex = resolution.remainingEffects.findIndex(candidate =>
      candidate.kind === 'restore_effect_context' && candidate.preserveSpellDamageState,
    )
    const spellBonusIndex = resolution.remainingEffects.findIndex(candidate =>
      candidate.kind === 'resolve_spell_damage_bonus',
    )
    const insertAt = blockEndIndex >= 0
      ? blockEndIndex
      : spellBonusIndex >= 0
        ? spellBonusIndex
        : resolution.remainingEffects.length
    resolution.remainingEffects.splice(insertAt, 0, effect)
  }
  g.pendingEffect = null
  if (resolution.sourceCardOwnerId === undefined && resolution.sourceCardId) {
    resolution.sourceCardOwnerId = resolution.pendingSpellCast?.cardId === resolution.sourceCardId
      ? resolution.pendingSpellCast.playerId
      : resolution.sourcePlayerId
  }
  ensurePendingSpellCastInstanceId(g, resolution.pendingSpellCast)
  discardPendingSpellCast(g, resolution)

  const nemesisEffectsFor = (card: NemesisCardDef, trigger: 'immediately' | 'power_resolved'): CardEffect[] =>
    (card.nemesisEffects ?? []).filter(block => block.trigger === trigger)
      .flatMap(block => block.condition
        ? [{ kind: 'conditional' as const, condition: block.condition, effects: block.effects }]
        : block.effects)
  const restoreCurrentNemesisCard = (): CardEffect => ({
    kind: 'restore_nemesis_card_context',
    activeCardInstanceId: g.nemesisResolution?.activeCardInstanceId,
    activeCardId: g.nemesisResolution?.activeCardId,
    activeTrigger: g.nemesisResolution?.activeTrigger,
    activeCardPendingDiscard: g.nemesisResolution?.activeCardPendingDiscard,
  })
  const restoreCurrentEffectContext = (): CardEffect => ({
    kind: 'restore_effect_context',
    sourcePlayerId: resolution.sourcePlayerId,
    sourceCardOwnerId: resolution.sourceCardOwnerId,
    sourceCardId: resolution.sourceCardId,
    effectPlayerId: resolution.effectPlayerId,
    pendingSpellCast: resolution.pendingSpellCast ? { ...resolution.pendingSpellCast } : undefined,
    spellDamageBonus: resolution.spellDamageBonus,
    spellAdditionalDamageBonus: resolution.spellAdditionalDamageBonus,
  })
  const captureNemesisDrawContext = (): NemesisDrawContext => ({
    drawnCardId: g.nemesisResolution?.drawnCardId,
    drawnCardProcessed: g.nemesisResolution?.drawnCardProcessed,
    drawnCardRevealed: g.nemesisResolution?.drawnCardRevealed,
    drawnCardInstanceId: g.nemesisResolution?.drawnCardInstanceId,
    drawnCardResponseHandled: g.nemesisResolution?.drawnCardResponseHandled,
    drawnCardCancelled: g.nemesisResolution?.drawnCardCancelled,
    drawnCardSourceZone: g.nemesisResolution?.drawnCardSourceZone,
    drawnCardSourceParentInstanceId: g.nemesisResolution?.drawnCardSourceParentInstanceId,
  })
  const setNemesisDrawContext = (context: NemesisDrawContext) => {
    const turn = g.nemesisResolution
    if (!turn) return
    turn.drawnCardId = context.drawnCardId
    turn.drawnCardProcessed = context.drawnCardProcessed
    turn.drawnCardRevealed = context.drawnCardRevealed
    turn.drawnCardInstanceId = context.drawnCardInstanceId
    turn.drawnCardResponseHandled = context.drawnCardResponseHandled
    turn.drawnCardCancelled = context.drawnCardCancelled
    turn.drawnCardSourceZone = context.drawnCardSourceZone
    turn.drawnCardSourceParentInstanceId = context.drawnCardSourceParentInstanceId
  }
  const pushNemesisDrawContext = (
    cardId: string,
    instanceId: string,
    sourceZone: 'strike_deck' | 'nemesis_card_stack',
    parentInstanceId?: string,
  ) => {
    const turn = g.nemesisResolution
    if (!turn) return
    turn.drawnCardContextStack ??= []
    turn.drawnCardContextStack.push(captureNemesisDrawContext())
    setNemesisDrawContext({
      drawnCardId: cardId,
      drawnCardProcessed: false,
      drawnCardRevealed: true,
      drawnCardInstanceId: instanceId,
      drawnCardResponseHandled: true,
      drawnCardCancelled: false,
      drawnCardSourceZone: sourceZone,
      drawnCardSourceParentInstanceId: parentInstanceId,
    })
  }
  const popNemesisDrawContext = (): { context: NemesisDrawContext; cancelled: boolean } | null => {
    const turn = g.nemesisResolution
    const previous = turn?.drawnCardContextStack?.pop()
    if (!turn || !previous) return null
    const cancelled = turn.drawnCardCancelled === true
    const context = captureNemesisDrawContext()
    setNemesisDrawContext(previous)
    return { context, cancelled }
  }
  const nemesisDrawAbilityPlayer = (cardType: NemesisCardDef['type']) => {
    if (cardType !== 'attack' && cardType !== 'power') return undefined
    return g.players.find(player => {
      const mage = MAGES[player.mageType]
      if (!mage || player.charge < player.chargeThreshold || mage.abilityEffects.length === 0) return false
      if (mage.abilityTrigger.kind !== 'nemesis_card_drawn') return false
      return mage.abilityTrigger.cardType === 'attack_or_power' || mage.abilityTrigger.cardType === cardType
    })
  }
  const createNemesisCardInPlay = (
    cardId: string,
    instanceId: string,
    definition: NemesisCardDef,
    turnProtection: boolean,
    source: { zoneId: string; zone: CardMoveZone; ownerId: string | null; index: number },
  ): NemesisCardInPlay => {
    const placedAt = (g.nemesis.cardInstanceCounter ?? 0) + 1
    g.nemesis.cardInstanceCounter = placedAt
    const placed: NemesisCardInPlay = {
      cardId,
      cardType: definition.type,
      placedAt,
      instanceId,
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
        : definition.type === 'power'
          ? {
              powerTokens: definition.power ?? 0,
              ...(turnProtection ? { powerTokenLossBlockedOnTurn: g.nemesis.nemesisTurnNumber } : {}),
            }
          : {}),
    }
    createCardInstance(g, cardId, true, instanceId)
    g.nemesis.playArea.push(placed)
    recordCardMove(g, instanceId, cardId,
      source,
      { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: g.nemesis.playArea.length - 1 },
      'nemesis_turn')
    syncSubBoardTokenLife(g, tokenId => activeNemesisRules(g)?.subBoardTokenMaxLife?.(g, tokenId))
    return placed
  }

  const discardMinionCard = (game: GameState, minion: NemesisCardInPlay): string => {
    const definition = getCard(minion.cardId) as NemesisCardDef
    const destination = getNemesisCardInstanceZone(game,
      definition.discardToSpecificDiscard ? 'strike_discard' : 'nemesis_discard')
    moveNemesisPlayCardToZone(game, minion, destination, 0, 'discard')
    return logMessage(game, `${definition.name} is discarded`,
      'log.nemesisEffect.minionDiscarded', {
        targetCardId: minion.cardId,
        deck: specificDeckName(game),
        deckOwner: game.nemesis.definitionId,
      })
  }

  const logNemesisResult = (entry: { text: string; messageKey: string; params?: Record<string, string | number> } | undefined) => {
    if (entry) messages.push(logMessage(g, entry.text, entry.messageKey, entry.params))
  }
  let suppressedDynamicUnleashLogs = 0
  // Stop a compound effect as soon as any of its steps ends the game. Without
  // this condition, a lethal Gravehold damage step could fall through to the
  // next Nemesis card or continue resolving later effects in the same frame.
  while (!g.gameOver && (resolution.remainingEffects.length > 0 ||
    g.players.some(player => (player.pendingInHandResolutionInstanceIds?.length ?? 0) > 0) ||
    (g.pendingCorruptionDiscards?.length ?? 0) > 0)) {
    if (g.pendingCorruptionDiscards?.length) {
      const pending = g.pendingCorruptionDiscards.splice(0)
      resolution.remainingEffects.unshift(...pending.reverse().map(item => ({
        kind: 'place_destroyed_corruption_in_discard' as const,
        cardId: item.cardId,
        instanceId: item.instanceId,
      })))
    }
    let effect: CardEffect
    const triggerOwner = g.players.find(player => (player.pendingInHandResolutionInstanceIds?.length ?? 0) > 0)
    if (triggerOwner) {
      const instanceId = triggerOwner.pendingInHandResolutionInstanceIds!.shift()!
      effect = { kind: 'resolve_tracked_in_hand_card', playerId: triggerOwner.id, instanceId }
    } else {
      effect = resolution.remainingEffects.shift()!
    }
    if (effect.kind === 'resolve_tracked_in_hand_card') {
      resolution.effectPlayerId = effect.playerId
    }
    const currentPlayerId = effectPlayerId(g, resolution)
    const p = getPlayer(g, currentPlayerId)

    if (effect.kind === 'resolve_tracked_in_hand_card') {
      const hand = getPlayerCardInstanceZone(g, effect.playerId, 'hand')
      const handIndex = hand.instanceIds.indexOf(effect.instanceId)
      if (handIndex < 0) continue
      const cardId = hand.cards[handIndex]!
      if (getCard(cardId).resolveWhenInHand !== true) continue
      const outerContext = captureEffectContext(resolution)
      const removed = moveCardToTemporary(g, hand, handIndex, {
        zoneId: `temporary:in_hand:${effect.playerId}`, zone: 'temporary', ownerId: effect.playerId, index: 0,
      }, 'effect')
      if (!removed) continue
      resolution.resolvingCorruption = {
        playerId: effect.playerId, cardId: removed.cardId, instanceId: removed.instanceId,
      }
      const cardContext: CardEffect = {
        kind: 'restore_effect_context', sourcePlayerId: effect.playerId,
        sourceCardOwnerId: effect.playerId, sourceCardId: cardId, effectPlayerId: effect.playerId,
      }
      const cardEffects = matchingBlocks(cardId, effect.playerId, g, { kind: 'on_play' }, undefined,
        effect.playerId, undefined, effect.playerId).flatMap(block => block.effects)
      addRemainingEffects(resolution, [
        cardContext,
        ...cardEffects,
        { kind: 'destroy_source_corruption' },
        outerContext,
      ])
      messages.push(logMessage(g, `${getPlayer(g, effect.playerId).mageType} resolves ${getCard(cardId).name}`,
        'log.extraA.resolveCardInHand', { playerMageType: getPlayer(g, effect.playerId).mageType, targetCardId: cardId }))
      continue
    }

    if (effect.kind === 'restore_effect_context') {
      const currentSpellCast = resolution.pendingSpellCast
      resolution.sourcePlayerId = effect.sourcePlayerId
      resolution.sourceCardOwnerId = effect.sourceCardOwnerId
      resolution.sourceCardId = effect.sourceCardId
      resolution.effectPlayerId = effect.effectPlayerId
      resolution.pendingSpellCast = effect.pendingSpellCast ? { ...effect.pendingSpellCast } : undefined
      if (effect.preserveSpellDamageState && currentSpellCast && resolution.pendingSpellCast &&
        currentSpellCast.playerId === resolution.pendingSpellCast.playerId &&
        currentSpellCast.cardId === resolution.pendingSpellCast.cardId &&
        currentSpellCast.breachIndex === resolution.pendingSpellCast.breachIndex &&
        currentSpellCast.spellIndex === resolution.pendingSpellCast.spellIndex &&
        currentSpellCast.instanceId === resolution.pendingSpellCast.instanceId) {
        resolution.pendingSpellCast.damageInstancesResolved = Math.max(
          currentSpellCast.damageInstancesResolved ?? 0,
          resolution.pendingSpellCast.damageInstancesResolved ?? 0,
        )
      }
      ensurePendingSpellCastInstanceId(g, resolution.pendingSpellCast)
      if (!effect.preserveSpellDamageState) {
        resolution.spellDamageBonus = effect.spellDamageBonus
        resolution.spellAdditionalDamageBonus = effect.spellAdditionalDamageBonus
      }
      continue
    }

    if (effect.kind === 'restore_nemesis_card_context') {
      if (g.nemesisResolution) {
        g.nemesisResolution.activeCardInstanceId = effect.activeCardInstanceId
        g.nemesisResolution.activeCardId = effect.activeCardId
        g.nemesisResolution.activeTrigger = effect.activeTrigger
        g.nemesisResolution.activeCardPendingDiscard = effect.activeCardPendingDiscard
      }
      continue
    }

    if (effect.kind === 'players_lose') {
      messages.push(playersLoseByRule(g))
      resolution.remainingEffects = []
      continue
    }

    if (effect.kind === 'gain_nemesis_supply_card') {
      const cardName = getCard(effect.cardId).name
      const totalAmount = Math.max(0, Math.floor(effect.amount))
      if (totalAmount <= 0) continue
      if (effect.recipient === 'collective') {
        if (resolution.remainingNemesisSupplyGains === undefined) {
          resolution.remainingNemesisSupplyGains = totalAmount
        }
        const remaining = resolution.remainingNemesisSupplyGains
        if (remaining <= 0) {
          resolution.remainingNemesisSupplyGains = undefined
          continue
        }
        if (g.players.length === 1) {
          resolution.effectPlayerId = g.players[0]!.id
          resolution.remainingNemesisSupplyGains = remaining > 1 ? remaining - 1 : undefined
          addRemainingEffects(resolution, [
            { ...effect, amount: 1, recipient: 'active' },
            ...(remaining > 1 ? [{ ...effect, amount: remaining - 1 }] : []),
          ])
          continue
        }
        const decision = createDecision(
          g,
          `Choose a player to gain a ${cardName} (${totalAmount - remaining + 1}/${totalAmount})`,
          'select_player_target',
          { targets: g.players.map(player => ({ kind: 'player' as const, playerId: player.id })) },
          resolution.sourceCardId,
          {
            key: 'engine.blight.prompt.chooseCollectiveSupplyRecipient',
            params: { card: effect.cardId, current: totalAmount - remaining + 1, total: totalAmount },
          },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      let recipientId: string | undefined
      if (effect.recipient === 'active') {
        recipientId = currentPlayerId
      } else if (g.players.length > 1) {
        const decision = createDecision(
          g,
          `Choose a player to gain a ${cardName}`,
          'select_player_target',
          { targets: g.players.map(player => ({ kind: 'player' as const, playerId: player.id })) },
          resolution.sourceCardId,
          { key: 'engine.blight.prompt.chooseSupplyRecipient', params: { card: effect.cardId } },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      } else {
        recipientId = g.players[0]?.id
      }
      if (!recipientId) continue
      const recipient = getPlayer(g, recipientId)
      resolution.effectPlayerId = recipient.id
      const supply = getNemesisCardInstanceZone(g, 'strike_deck')
      let gained = 0
      let missed = 0
      for (let index = 0; index < totalAmount; index++) {
        const supplyIndex = supply.cards.findIndex(cardId => cardId === effect.cardId)
        if (supplyIndex < 0) {
          missed++
          continue
        }
        const destinationZone: 'hand' | 'discard' | 'deck' = effect.destination === 'hand'
          ? 'hand'
          : effect.destination === 'discard' ? 'discard' : 'deck'
        const destination = getPlayerCardInstanceZone(g, recipient.id, destinationZone)
        const destinationIndex = effect.destination === 'deck_top'
          ? 0
          : effect.destination === 'discard' ? 0 : destination.cards.length
        moveCardBetweenZones(g, supply, supplyIndex, destination, destinationIndex, 'gain', {
          reveal: effect.destination === 'hand' || effect.destination === 'discard',
          ...(effect.destination === 'deck_top' || effect.destination === 'deck_bottom' ? { hide: true } : {}),
        })
        gained++
      }
      if (gained > 0) {
        messages.push(logMessage(g, `${recipient.mageType} gains ${gained} ${cardName} from the supply pile`,
          'log.blight.gainSupply', {
            playerMageType: recipient.mageType, card: effect.cardId, amount: gained,
            destination: effect.destination,
          }))
      }
      for (let index = 0; index < missed; index++) {
        const damage = Math.max(0, effect.emptyFallbackDamage)
        if (damage <= 0) continue
        messages.push(sufferPlayerDamageWithTriggers(g, recipient.id, damage, resolution))
        messages.push(logMessage(g, `${recipient.mageType} suffers ${damage} damage because the supply pile is empty`,
          'log.blight.gainSupplyEmpty', { playerMageType: recipient.mageType, amount: damage }))
        const excess = Math.max(0, -recipient.hp)
        const death = checkPlayerDeath(g, recipient.id, true)
        if (death) {
          messages.push(death)
          queuePlayerExhaustion(resolution, recipient.id, excess)
          break
        }
        if (recipient.exhausted) {
          const gameOver = checkGameOver(g)
          if (gameOver) {
            messages.push(gameOver)
            resolution.remainingEffects = []
            break
          }
        }
      }
      continue
    }

    if (effect.kind === 'gain_corruptions') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No player can gain a Corruption', 'log.extraA.noPlayerCorruption'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to gain Corruption(s)',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.prompt.choosePlayerToGainCorruption' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const recipient = getPlayer(g, targets[0]!.playerId)
      const amount = Math.max(0, Math.floor(effect.amount))
      let gained = 0
      let missed = 0
      for (let index = 0; index < amount; index++) {
        const corruptionDeck = getNemesisCardInstanceZone(g, 'corruption_deck')
        const corruptionId = corruptionDeck.cards[0]
        if (!corruptionId) {
          missed++
          continue
        }
        const destination = effect.destination === 'hand'
          ? getPlayerCardInstanceZone(g, recipient.id, 'hand')
          : getPlayerCardInstanceZone(g, recipient.id, 'deck')
        const destinationIndex = effect.destination === 'deck_bottom' ? destination.cards.length
          : effect.destination === 'hand' ? destination.cards.length : 0
        moveCardBetweenZones(g, corruptionDeck, 0, destination, destinationIndex, 'gain', {
          hide: effect.destination !== 'hand',
        })
        gained++
      }
      if (gained) messages.push(logMessage(g, `${recipient.mageType} gains ${gained} Corruption(s) to ${effect.destination === 'hand' ? 'their hand' : `the ${effect.destination === 'deck_top' ? 'top' : 'bottom'} of their deck`}`,
        'log.cards.gainCorruption', { playerMageType: recipient.mageType, amount: gained, destination: effect.destination ?? 'deck_top' }))
      for (let index = 0; index < missed; index++) {
        messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, 2))
      }
      continue
    }

    if (effect.kind === 'gain_corruptions_collectively') {
      const remaining = resolution.remainingCorruptionGains ?? Math.max(0, Math.floor(effect.amount))
      if (remaining <= 0) {
        resolution.remainingCorruptionGains = undefined
        continue
      }
      resolution.remainingCorruptionGains = remaining
      // "The players collectively gain" means the players assign each
      // Corruption among themselves; a player's Breaches are irrelevant.
      const targets = g.players.map(player => ({ kind: 'player' as const, playerId: player.id }))
      if (targets.length === 1) {
        const recipient = getPlayer(g, targets[0]!.playerId)
        const corruptionDeck = getNemesisCardInstanceZone(g, 'corruption_deck')
        const corruptionId = corruptionDeck.cards[0]
        if (!corruptionId) messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, 2))
        else {
          const destination = effect.destination === 'hand'
            ? getPlayerCardInstanceZone(g, recipient.id, 'hand')
            : getPlayerCardInstanceZone(g, recipient.id, 'deck')
          const destinationIndex = effect.destination === 'deck_bottom' ? destination.cards.length
            : effect.destination === 'hand' ? destination.cards.length : 0
          moveCardBetweenZones(g, corruptionDeck, 0, destination, destinationIndex, 'gain', {
            hide: effect.destination !== 'hand',
          })
        }
        resolution.remainingCorruptionGains = remaining - 1
        addRemainingEffects(resolution, [effect])
        continue
      }
      const decision = createDecision(g, `Choose a player to gain a Corruption (${effect.amount - remaining + 1}/${effect.amount})`,
        'select_player_target', { targets }, resolution.sourceCardId,
        {
          key: 'engine.prompt.choosePlayerToGainCorruptionProgress',
          params: { current: effect.amount - remaining + 1, total: effect.amount },
        })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'gain_corruption_and_shuffle_discard') {
      const targets = getPlayerTargets(g, currentPlayerId, 'any_player')
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to gain a Corruption and shuffle their discard pile',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.prompt.choosePlayerToGainCorruptionAndShuffle' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const targetId = targets[0]?.playerId
      if (!targetId) {
        messages.push(logMessage(g, 'No player can gain a Corruption', 'log.extraA.noPlayerCorruption'))
        continue
      }
      resolution.effectPlayerId = targetId
      addRemainingEffects(resolution, [
        { kind: 'gain_corruptions', amount: 1, target: 'self', destination: 'deck_top' },
        { kind: 'shuffle_discard_into_deck', target: 'self' },
      ])
      continue
    }

    if (effect.kind === 'resolve_corruptions') {
      const owner = getPlayer(g, currentPlayerId)
      const drawnCounts = new Map<string, number>()
      if (effect.timing === 'end_main') {
        for (const cardId of owner.corruptionsDrawnThisTurn ?? []) {
          drawnCounts.set(cardId, (drawnCounts.get(cardId) ?? 0) + 1)
        }
      }
      const candidates = getCardChoices(g, owner.id, 'hand').filter(choice => {
        if (getCard(choice.cardId).type !== 'corruption') return false
        if (effect.timing === 'turn_start') return true
        const remainingCopies = drawnCounts.get(choice.cardId) ?? 0
        if (remainingCopies <= 0) return false
        drawnCounts.set(choice.cardId, remainingCopies - 1)
        return true
      })
      if (candidates.length === 0) {
        if (effect.timing === 'end_main') owner.corruptionsDrawnThisTurn = []
        continue
      }
      const decision = createDecision(g,
        effect.timing === 'turn_start'
          ? 'Choose a Corruption in hand to resolve before Casting'
          : 'Choose a Corruption drawn this turn to resolve',
        'select_cards', { source: 'hand', candidates, min: 1, max: 1 }, resolution.sourceCardId,
        {
          key: effect.timing === 'turn_start'
            ? 'engine.prompt.resolveCorruptionBeforeCasting'
            : 'engine.prompt.resolveCorruptionDrawnThisTurn',
        })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'destroy_source_corruption' || effect.kind === 'return_source_corruption') {
      const resolving = effect.kind === 'destroy_source_corruption' ? resolution.resolvingCorruption : undefined
      const cardId = resolving?.cardId ?? (effect.kind === 'destroy_source_corruption' ? resolution.sourceCardId : effect.cardId)
      if (resolving) {
        const source = {
          zoneId: `temporary:corruption:${resolving.playerId}`,
          zone: 'temporary' as const, ownerId: resolving.playerId, index: 0,
        }
        if (getCard(resolving.cardId).resolveInHandDestination === 'discard') {
          const owner = getPlayer(g, resolving.playerId)
          const discard = getPlayerCardInstanceZone(g, owner.id, 'discard')
          placeTemporaryCardInZone(g, resolving.instanceId, resolving.cardId, source,
            discard, 0, 'discard', true)
          messages.push(logMessage(g, `Discarded ${getCard(resolving.cardId).name}`,
            'log.cards.discard', { cards: resolving.cardId }))
        } else if ((g.nemesis.type === 'crooked_mask' || g.nemesis.type === 'crooked_mask_core') && g.nemesis.corruptionDeck) {
          if (shouldPlaceDestroyedCorruptionInDiscard(g)) {
            g.pendingCorruptionDiscards ??= []
            g.pendingCorruptionDiscards.push({ cardId: resolving.cardId, instanceId: resolving.instanceId })
          } else {
            const corruption = getNemesisCardInstanceZone(g, 'corruption_deck')
            placeTemporaryCardInZone(g, resolving.instanceId, resolving.cardId, source,
              corruption, corruption.cards.length, 'return', true)
            messages.push(logMessage(g, `Returned ${getCard(resolving.cardId).name} to the bottom of the Corruption deck`,
              'log.nemesisEffect.corruptionReturned', { targetCardId: resolving.cardId }))
          }
        } else {
          const owner = getPlayer(g, resolving.playerId)
          owner.destroyedCards.push(resolving.cardId)
          owner.destroyedCardInstanceIds ??= []
          owner.destroyedCardInstanceIds.push(resolving.instanceId)
          recordCardDestruction(g, resolving.instanceId, resolving.cardId, source, 'destroy')
        }
        resolution.resolvingCorruption = undefined
      } else if (cardId && getCard(cardId).type === 'corruption' && g.nemesis.corruptionDeck) {
        returnCorruptionToBottom(g, cardId)
        messages.push(logMessage(g, `Returned ${getCard(cardId).name} to the bottom of the Corruption deck`,
          'log.nemesisEffect.corruptionReturned', { targetCardId: cardId }))
      }
      continue
    }

    if (effect.kind === 'place_destroyed_corruption_in_discard') {
      const targets = getPlayerTargets(g, currentPlayerId, 'any_player')
      if (targets.length > 1) {
        const decision = createDecision(g,
          'Choose a player whose discard pile receives the destroyed Corruption',
          'select_player_target', { targets }, effect.cardId,
          { key: 'engine.prompt.choosePlayerForDestroyedCorruption' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const targetId = targets[0]?.playerId ?? currentPlayerId
      const target = getPlayer(g, targetId)
      const discard = getPlayerCardInstanceZone(g, targetId, 'discard')
      placeTemporaryCardInZone(g, effect.instanceId, effect.cardId, {
        zoneId: 'temporary:corruption_pending', zone: 'temporary', ownerId: null, index: 0,
      }, discard, 0, 'discard', true)
      messages.push(logMessage(g, `Placed ${getCard(effect.cardId).name} into ${target.mageType}'s discard pile`,
        'log.nemesisEffect.corruptionDiscarded',
        { targetCardId: effect.cardId, playerMageType: target.mageType }))
      continue
    }

    if (effect.kind === 'arm_turn_order_deck_reset') {
      if (resolution.sourceCardId) {
        g.nemesis.turnOrderDeckResetCardId = resolution.sourceCardId
        g.nemesis.turnOrderDeckResetCardInstanceId = g.nemesis.playArea.find(card =>
          card.cardId === resolution.sourceCardId,
        )?.instanceId ?? findCardInstanceId(g, resolution.sourceCardId)
        messages.push(logMessage(g, `${getCard(resolution.sourceCardId).name} waits beside the turn order deck`,
          'log.extraA.cardWaitsBesideTurnOrderDeck', { targetCardId: resolution.sourceCardId }))
      }
      continue
    }

    if (effect.kind === 'resolve_glinting_stinger') {
      const stinger = getSourceMinion(g, resolution.sourceCardId)
      if (!stinger) continue
      const tokens = Math.max(0, stinger.nemesisTokens ?? stinger.powerTokens ?? 0)
      stinger.nemesisTokens = tokens
      delete stinger.powerTokens
      if (tokens < 2) {
        stinger.nemesisTokens = tokens + 1
        messages.push(logMessage(g, `Glinting Stinger gains a Nemesis token (${stinger.nemesisTokens}/2)`,
          'log.extraA.stingerGainsNemesisToken', { targetCardId: stinger.cardId, count: stinger.nemesisTokens ?? 0 }))
        continue
      }
      const targets = g.players
        .filter(player => getExhaustBreachChoices(g, player.id).length > 0)
        .map(player => ({ kind: 'player' as const, playerId: player.id }))
      const selectedPlayerId = resolution.selectedActionPlayerId
      if (!selectedPlayerId && targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to destroy one of their Breaches', 'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.prompt.choosePlayerToDestroyBreach' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const targetId = selectedPlayerId ?? targets[0]?.playerId
      if (!targetId) continue
      const breaches = getExhaustBreachChoices(g, targetId)
      if (breaches.length === 0) {
        messages.push(logMessage(g, 'No Breach can be destroyed; Glinting Stinger keeps its two Nemesis tokens',
          'log.extraA.noBreachDestroyStingerKeepsTokens', { targetCardId: stinger.cardId }))
        resolution.selectedActionPlayerId = undefined
        continue
      }
      if (breaches.length === 1) {
        const destroyed = destroyExhaustedBreach(g, breaches[0]!)
        messages.push(destroyed)
        if (destroyed.includes('no longer available')) {
          resolution.selectedActionPlayerId = undefined
          continue
        }
        stinger.nemesisTokens = tokens - 2
        resolution.selectedActionPlayerId = undefined
        continue
      }
      // Remember a sole eligible player too: the select_breach answer is
      // validated against the selected player stored on the resolution.
      resolution.selectedActionPlayerId = targetId
      const decision = createDecision(g, `Choose a ${getPlayer(g, targetId).mageType} Breach to destroy`, 'select_breach', { candidates: breaches }, resolution.sourceCardId,
        { key: 'engine.prompt.chooseMageBreachToDestroy', params: { mage: getPlayer(g, targetId).mageType } })
      messages.push(...pauseEffect(g, resolution, { kind: 'destroy_breach' }, decision))
      return messages
    }

    if (effect.kind === 'destroy_breach') {
      const targetId = resolution.selectedActionPlayerId
      const candidates = targetId ? getExhaustBreachChoices(g, targetId) : []
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'The selected player has no Breach that can be destroyed',
          'log.extraA.selectedPlayerNoDestroyableBreach'))
        continue
      }
      if (candidates.length > 1) {
        const decision = createDecision(g, 'Choose a Breach to destroy', 'select_breach', { candidates }, resolution.sourceCardId,
          { key: 'engine.prompt.chooseBreachToDestroy' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const destroyed = destroyExhaustedBreach(g, candidates[0]!)
      messages.push(destroyed)
      if (destroyed.includes('no longer available')) {
        resolution.selectedActionPlayerId = undefined
        continue
      }
      const stinger = getSourceMinion(g, resolution.sourceCardId)
      if (stinger) stinger.nemesisTokens = Math.max(0, (stinger.nemesisTokens ?? 0) - 2)
      resolution.selectedActionPlayerId = undefined
      continue
    }

    if (effect.kind === 'destroy_breach_of_any_player') {
      const eligiblePlayers = g.players
        .filter(player => getExhaustBreachChoices(g, player.id).length > 0)
      if (eligiblePlayers.length === 0) {
        messages.push(logMessage(g, 'No Breach can be destroyed',
          'log.extraA.noBreachCanBeDestroyed'))
        resolution.selectedActionPlayerId = undefined
        continue
      }
      const selectedPlayerId = resolution.selectedActionPlayerId
      if (!selectedPlayerId && eligiblePlayers.length > 1) {
        const targets = eligiblePlayers.map(player => ({ kind: 'player' as const, playerId: player.id }))
        const decision = createDecision(g, 'Choose a player to destroy one of their Breaches',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.prompt.choosePlayerToDestroyBreach' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const targetId = selectedPlayerId ?? eligiblePlayers[0]?.id
      const candidates = targetId ? getExhaustBreachChoices(g, targetId) : []
      if (!targetId || candidates.length === 0) {
        messages.push(logMessage(g, 'No Breach can be destroyed',
          'log.extraA.noBreachCanBeDestroyed'))
        resolution.selectedActionPlayerId = undefined
        continue
      }
      // Remember a sole eligible player too: the select_breach answer is
      // validated against the selected player stored on the resolution.
      resolution.selectedActionPlayerId = targetId
      if (candidates.length > 1) {
        const decision = createDecision(g, `Choose a ${getPlayer(g, targetId).mageType} Breach to destroy`,
          'select_breach', { candidates }, resolution.sourceCardId,
          { key: 'engine.prompt.chooseMageBreachToDestroy', params: { mage: getPlayer(g, targetId).mageType } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const destroyed = destroyExhaustedBreach(g, candidates[0]!)
      messages.push(destroyed)
      resolution.selectedActionPlayerId = undefined
      continue
    }

    if (effect.kind === 'place_card_on_top_of_own_deck') {
      const candidates = getCardChoices(g, currentPlayerId, 'hand')
      if (candidates.length === 0) {
        messages.push(logMessage(g, `${p.mageType} has no card in hand to place on their deck`,
          'log.extraA.noHandCardToPlaceOnOwnDeck', { playerMageType: p.mageType }))
        continue
      }
      const decision = createDecision(g, 'Choose a card in hand to place on top of your deck', 'select_cards',
        { source: 'hand', candidates, min: 1, max: 1 }, resolution.sourceCardId,
        { key: 'engine.prompt.chooseHandCardToPlaceOnOwnDeck' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'place_source_card_on_player_discard_top') {
      const pendingCast = resolution.pendingSpellCast
      const ownerId = pendingCast && pendingCast.cardId === resolution.sourceCardId
        ? pendingCast.playerId
        : resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId
      const instanceId = pendingCast && pendingCast.cardId === resolution.sourceCardId
        ? pendingCast.instanceId
        : resolution.lastGainedCardInstanceId
      const location = instanceId ? findCardInstanceInPlayerZones(g, ownerId, instanceId) : undefined
      if (!location) {
        messages.push(logMessage(g, 'The source card is no longer available to place',
          'log.wave1.placeOnDiscardTop.unavailable'))
        resolution.placementRecipientPlayerId = undefined
        continue
      }
      let recipientId = resolution.placementRecipientPlayerId
      if (!recipientId) {
        const targets = getPlayerTargets(g, currentPlayerId, effect.target)
        if (targets.length > 1) {
          const decision = createDecision(g, "Choose a player whose discard pile receives the card",
            'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.wave1.placeOnDiscardTop.choosePlayer' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        recipientId = targets[0]?.playerId ?? currentPlayerId
      }
      resolution.placementRecipientPlayerId = undefined
      const cardId = location.zone.cards[location.index]!
      const recipient = getPlayer(g, recipientId)
      const destination = getPlayerCardInstanceZone(g, recipientId, 'discard')
      if (!(location.zone.ownerId === recipientId && location.zone.zone === 'discard' && location.index === 0)) {
        moveCardBetweenZones(g, location.zone, location.index, destination, 0, 'effect')
      }
      messages.push(logMessage(g, `Placed ${getCard(cardId).name} on top of ${recipient.mageType}'s discard pile`,
        'log.wave1.placeOnDiscardTop.placed', { targetCardId: cardId, playerMageType: recipient.mageType }))
      continue
    }

    if (effect.kind === 'place_hand_card_on_ally_deck') {
      let actorId = resolution.selectedActionPlayerId
      if (!actorId) {
        const targets = getPlayerTargets(g, currentPlayerId, 'any_player')
        if (targets.length > 1) {
          const decision = createDecision(g, 'Choose a player to place a card on an ally’s deck', 'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.prompt.choosePlayerToPlaceCardOnAllyDeck' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        actorId = targets[0]?.playerId
      }
      if (!actorId) continue
      const allies = getPlayerTargets(g, actorId, 'ally')
      if (allies.length === 0) {
        messages.push(logMessage(g, `${getPlayer(g, actorId).mageType} has no ally`,
          'log.extraA.playerHasNoAlly', { playerMageType: getPlayer(g, actorId).mageType }))
        resolution.selectedActionPlayerId = undefined
        continue
      }
      if (!resolution.placementRecipientPlayerId && allies.length > 1) {
        const decision = createDecision(g, `Choose an ally of ${getPlayer(g, actorId).mageType} to receive a card on top of their deck`, 'select_player_target', { targets: allies }, resolution.sourceCardId,
          { key: 'engine.prompt.chooseMageAllyToReceiveCardOnDeck', params: { mage: getPlayer(g, actorId).mageType } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      if (!resolution.placementRecipientPlayerId && allies.length === 1) {
        resolution.placementRecipientPlayerId = allies[0]!.playerId
      }
      resolution.effectPlayerId = actorId
      const candidates = getCardChoices(g, actorId, 'hand')
      if (candidates.length === 0) {
        messages.push(logMessage(g, `${getPlayer(g, actorId).mageType} has no card in hand to place`,
          'log.extraA.playerNoHandCardToPlace', { playerMageType: getPlayer(g, actorId).mageType }))
        resolution.selectedActionPlayerId = undefined
        resolution.placementRecipientPlayerId = undefined
        continue
      }
      const decision = createDecision(g, 'Choose a card in hand to place on top of an ally’s deck', 'select_cards',
        { source: 'hand', candidates, min: 1, max: 1, ownerId: actorId }, resolution.sourceCardId,
        { key: 'engine.prompt.chooseHandCardToPlaceOnAllyDeck' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'tempt_highest_crystals') {
      let targetId = resolution.selectedActionPlayerId
      if (!targetId) {
        const targets = getSelectedPlayerTargets(g, currentPlayerId, 'any_player', 'most_crystals')
        if (targets.length > 1) {
          const decision = createDecision(g, 'Choose a player with the most Crystals in hand', 'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.prompt.choosePlayerWithMostCrystals' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        targetId = targets[0]?.playerId
      }
      if (!targetId) continue
      const target = getPlayer(g, targetId)
      const crystalIndices = target.hand.flatMap((cardId, index) => {
        const card = getCard(cardId)
        return card.type === 'gem' && card.name.trim().toLowerCase() === 'crystal' ? [index] : []
      })
      const handZone = getPlayerCardInstanceZone(g, target.id, 'hand')
      const discardZone = getPlayerCardInstanceZone(g, target.id, 'discard')
      for (const index of crystalIndices.sort((a, b) => b - a)) {
        moveCardBetweenZones(g, handZone, index, discardZone, 0, 'discard')
      }
      resolution.effectPlayerId = target.id
      resolution.selectedActionPlayerId = undefined
      messages.push(logMessage(g, `${target.mageType} discards ${crystalIndices.length} Crystal(s)`,
        'log.cards.discardCrystals', { playerMageType: target.mageType, count: crystalIndices.length }))
      addRemainingEffects(resolution, [
        { kind: 'deal_player_damage', amount: 3, target: 'self' },
        { kind: 'gain_card_from_market', maxCost: 4 },
      ])
      continue
    }

    if (effect.kind === 'discard_nemesis_top_cards') {
      let tierThree = 0
      const discarded: string[] = []
      const deck = getNemesisCardInstanceZone(g, 'nemesis_deck')
      const discard = getNemesisCardInstanceZone(g, 'nemesis_discard')
      let extraCards = 0
      for (let index = 0; index < Math.max(0, effect.amount); index++) {
        const moved = moveCardBetweenZones(g, deck, 0, discard, 0, 'effect')
        const cardId = moved?.cardId
        if (!cardId || !moved) break
        discarded.push(cardId)
        if ((getCard(cardId) as NemesisCardDef).tier === 3) tierThree++
        if (effect.extraIfDiscardedType && getCard(cardId).type === effect.extraIfDiscardedType) {
          extraCards = Math.max(extraCards, Math.max(0, effect.extraAmount ?? 0))
        }
      }
      for (let index = 0; index < extraCards; index++) {
        const moved = moveCardBetweenZones(g, deck, 0, discard, 0, 'effect')
        const cardId = moved?.cardId
        if (!cardId || !moved) break
        discarded.push(cardId)
        if ((getCard(cardId) as NemesisCardDef).tier === 3) tierThree++
      }
      messages.push(discarded.length
        ? logMessage(g, `Discarded ${discarded.map(id => getCard(id).name).join(', ')} from the Nemesis deck`,
          'log.cards.discardNemesis', { cards: discarded.join(',') })
        : logMessage(g, 'The Nemesis deck has no cards to discard', 'log.extraA.nemesisDeckNothingToDiscard'))
      if (tierThree > 0) messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, tierThree * effect.graveholdDamagePerTierThree))
      continue
    }

    if (effect.kind === 'afflict_two_players_with_corruptions') {
      // Two different players each gain corruptions. With more than two players,
      // the players choose recipients one at a time and cannot repeat a player.
      const required = Math.min(g.players.length, 2)
      resolution.afflictPlayerIds ??= g.players.length <= required
        ? g.players.map(player => player.id)
        : []
      if (resolution.afflictPlayerIds.length < required) {
        const selected = new Set(resolution.afflictPlayerIds)
        const candidates = getPlayerTargets(g, currentPlayerId, 'any_player')
          .filter(target => !selected.has(target.playerId))
        const remaining = required - resolution.afflictPlayerIds.length
        if (candidates.length <= remaining) {
          resolution.afflictPlayerIds.push(...candidates.map(target => target.playerId))
          addRemainingEffects(resolution, [effect])
          continue
        }
        const decision = createDecision(g, 'Choose a different player to gain Corruption(s)',
          'select_player_target', { targets: candidates }, resolution.sourceCardId,
          {
            key: 'engine.prompt.chooseDifferentPlayerToGainCorruption',
            params: { current: resolution.afflictPlayerIds.length + 1, total: required },
          })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const recipients = resolution.afflictPlayerIds.map(playerId => getPlayer(g, playerId))
      resolution.afflictPlayerIds = undefined
      for (const recipient of recipients) {
        const requested = Math.max(0, effect.corruptionAmount)
        let gained = 0
        for (let index = 0; index < requested; index++) {
          const corruptionDeck = getNemesisCardInstanceZone(g, 'corruption_deck')
          const corruptionId = corruptionDeck.cards[0]
          if (!corruptionId) {
            messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, 2))
            continue
          }
          const deck = getPlayerCardInstanceZone(g, recipient.id, 'deck')
          moveCardBetweenZones(g, corruptionDeck, 0, deck, 0, 'gain', { hide: true })
          gained++
        }
        if (gained) messages.push(logMessage(g, `${recipient.mageType} gains ${gained} Corruption(s) on top of their deck`,
          'log.cards.gainCorruption', { playerMageType: recipient.mageType, amount: gained, destination: 'deck_top' }))
        messages.push(gainLife(g, { kind: 'player', playerId: recipient.id }, 1) ?? logMessage(g, `${recipient.mageType} gains no life`,
          'log.extraA.gainsNoLife', { playerMageType: recipient.mageType }))
      }
      continue
    }

    if (effect.kind === 'discard_noncorruptions_and_gain_corruptions') {
      let targetId = resolution.selectedActionPlayerId
      if (!targetId) {
        let targets = getPlayerTargets(g, currentPlayerId, 'any_player')
        if (effect.targetAvailability === 'full_or_max') {
          targets = retainFullyResolvableOrMaximumTargets(targets, effect.discardAmount, target =>
            getCardChoices(g, target.playerId, 'hand').filter(choice => getCard(choice.cardId).type !== 'corruption').length)
        }
        if (targets.length > 1) {
          const decision = createDecision(g, 'Choose a player to discard non-Corruption cards', 'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.prompt.choosePlayerToDiscardNonCorruption' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        targetId = targets[0]?.playerId
      }
      if (!targetId) continue
      resolution.effectPlayerId = targetId
      const target = getPlayer(g, targetId)
      const candidates = getCardChoices(g, targetId, 'hand').filter(choice => getCard(choice.cardId).type !== 'corruption')
      const amount = Math.min(Math.max(0, effect.discardAmount), candidates.length)
      if (amount > 0 && candidates.length > amount) {
        const decision = createDecision(g, `${target.mageType}: discard ${amount} non-Corruption card(s)`, 'select_cards',
          { source: 'hand', candidates, min: amount, max: amount, ownerId: targetId }, resolution.sourceCardId,
          { key: 'engine.prompt.mageDiscardNonCorruption', params: { mage: target.mageType, count: amount } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const discarded = discardSelectedCards(g, targetId, candidates.slice(0, amount))
      if (discarded.length) messages.push(logMessage(g, `${target.mageType} discards ${discarded.map(id => getCard(id).name).join(', ')}`,
        'log.cards.playerDiscard', { playerMageType: target.mageType, cards: discarded.join(',') }))
      resolution.selectedActionPlayerId = undefined
      addRemainingEffects(resolution, [{ kind: 'gain_corruptions', amount: effect.corruptionAmount, target: 'self', destination: effect.destination }])
      continue
    }

    if (effect.kind === 'discard_noncorruption_cards') {
      const candidates = getCardChoices(g, currentPlayerId, 'hand').filter(choice => getCard(choice.cardId).type !== 'corruption')
      const amount = Math.min(Math.max(0, effect.amount), candidates.length)
      if (amount === 0) {
        messages.push(logMessage(g, 'No non-Corruption cards are available to discard',
          'log.extraA.noNonCorruptionToDiscard'))
        continue
      }
      if (candidates.length > amount) {
        const decision = createDecision(g, `Discard ${amount} non-Corruption card(s)`, 'select_cards',
          { source: 'hand', candidates, min: amount, max: amount }, resolution.sourceCardId,
          { key: 'engine.prompt.discardNonCorruption', params: { count: amount } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const discarded = discardSelectedCards(g, currentPlayerId, candidates)
      messages.push(logMessage(g, `Discarded ${discarded.map(id => getCard(id).name).join(', ')}`,
        'log.cards.discard', { cards: discarded.join(',') }))
      continue
    }

    if (effect.kind === 'deal_player_damage_by_last_selected_cost') {
      const cost = resolution.lastSelectedCardCost ?? 0
      const amount = effect.reduceByCost
        ? Math.max(0, (effect.baseAmount ?? 0) - cost)
        : (effect.roundUp === false ? Math.floor(cost / effect.divisor) : Math.ceil(cost / Math.max(1, effect.divisor)))
      resolution.lastSelectedCardCost = undefined
      addRemainingEffects(resolution, [{ kind: 'deal_player_damage', amount, target: effect.target }])
      continue
    }

    if (effect.kind === 'gain_least_expensive_card') {
      addRemainingEffects(resolution, [
        {
          kind: 'gain_card_from_market', cardType: effect.cardType, leastExpensive: true,
          destination: effect.destination === 'hand' ? 'discard_top' : 'deck_top',
          ...(effect.withoutGainTriggers ? { withoutGainTriggers: true } : {}),
        },
        ...(effect.destination === 'hand' ? [{ kind: 'move_gained_card' as const, destination: 'hand' as const }] : []),
      ])
      continue
    }

    if (effect.kind === 'return_nemesis_turn_order_card') {
      const index = g.turnOrderDiscard.findIndex(cardId => cardId === 'nemesis')
      if (index < 0) messages.push(logMessage(g, 'No Nemesis turn order card is in the discard pile',
          'log.extraA.noNemesisTurnOrderCardInDiscard'))
      else {
        g.turnOrderDeck.unshift(g.turnOrderDiscard.splice(index, 1)[0]!)
        messages.push(logMessage(g, 'Placed a Nemesis turn order card on top of the deck',
          'log.extraA.nemesisTurnOrderCardPlacedOnDeck'))
      }
      continue
    }

    if (effect.kind === 'devouring_wave_discard_and_gain') {
      const candidates = getCollectiveCardChoices(g, 'hand').filter(item => getCard(item.choice.cardId).cost >= 2)
      const amount = Math.min(2, candidates.length)
      if (amount === 0) {
        messages.push(logMessage(g, 'No card costing 2 Aether or more is available to discard',
          'log.extraA.noCardCostingTwoAetherToDiscard'))
        continue
      }
      if (candidates.length > amount) {
        const decision = createDecision(g, `Choose ${amount} card(s) costing 2 Aether or more to discard`,
          'select_collective_cards', { candidates, min: amount, max: amount }, resolution.sourceCardId,
          { key: 'engine.prompt.chooseCardsCostingTwoAetherToDiscard', params: { count: amount } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const removed = discardCollectiveCards(g, candidates)
      const trinketDeck = getNemesisCardInstanceZone(g, 'trinket_deck')
      for (let index = 0; index < removed.length; index++) {
        const selected = candidates[index]
        const cardId = trinketDeck.cards[0]
        const instanceId = trinketDeck.instanceIds[0]
        if (selected && cardId) {
          const recipient = getPlayer(g, selected.playerId)
          const hand = getPlayerCardInstanceZone(g, recipient.id, 'hand')
          const moved = moveCardBetweenZones(g, trinketDeck, 0, hand, hand.cards.length, 'gain')
          if (moved) rememberOwnedTrinketInstance(recipient, instanceId ?? moved.instanceId)
        }
      }
      messages.push(logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}; each player gains a Trinket into hand`,
        'log.cards.discardAllTrinket', { cards: removed.join(',') }))
      continue
    }

    if (effect.kind === 'return_three_minions_from_nemesis_discard') {
      const nemesisDiscard = getNemesisCardInstanceZone(g, 'nemesis_discard')
      const selected = g.nemesis.discard.flatMap((cardId, index) => getCard(cardId).type === 'minion' ? [{ cardId, index }] : []).slice(0, 3)
      if (selected.length === 0) {
        messages.push(logMessage(g, 'No Minions are in the Nemesis discard pile',
          'log.extraA.noMinionsInNemesisDiscard'))
        continue
      }
      const removedByIndex = new Map<number, { cardId: string; instanceId: string; revealed: boolean }>()
      for (const item of [...selected].sort((left, right) => right.index - left.index)) {
        const removed = removeCardInstanceAt(g, nemesisDiscard.cards, nemesisDiscard.instanceIds, item.index)
        if (removed) removedByIndex.set(item.index, removed)
      }
      for (const item of selected) {
        const removed = removedByIndex.get(item.index)
        if (!removed) continue
        const definition = getCard(item.cardId) as NemesisCardDef
        const placedAt = (g.nemesis.cardInstanceCounter ?? 0) + 1
        g.nemesis.cardInstanceCounter = placedAt
        createCardInstance(g, item.cardId, true, removed.instanceId)
        g.nemesis.playArea.push({
          cardId: item.cardId, cardType: 'minion', placedAt, instanceId: removed.instanceId,
          enteredOnNemesisTurn: g.nemesis.nemesisTurnNumber, lifeTokens: definition.life ?? 0,
          ...(definition.displayRow ? { displayRow: definition.displayRow } : {}),
          ...(definition.nemesisTokens != null ? { nemesisTokens: definition.nemesisTokens } : {}),
        })
        recordCardMove(g, removed.instanceId, item.cardId,
          { zoneId: nemesisDiscard.zoneId, zone: 'nemesis_discard', ownerId: 'nemesis', index: item.index },
          { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: g.nemesis.playArea.length - 1 },
          'return')
      }
      messages.push(logMessage(g, `Returned ${selected.map(item => getCard(item.cardId).name).join(', ')} to play without resolving Persistent`,
        'log.nemesisEffect.minionsReturnToPlay', { cards: selected.map(item => item.cardId).join(',') }))
      continue
    }

    if (effect.kind === 'shuffle_hand_into_deck_and_draw') {
      let targetId = resolution.selectedActionPlayerId
      if (!targetId) {
        const targets = getPlayerTargets(g, currentPlayerId, 'any_player')
        if (targets.length > 1) {
          const decision = createDecision(g, 'Choose a player to shuffle their hand into their deck', 'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.prompt.choosePlayerToShuffleHandIntoDeck' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        targetId = targets[0]?.playerId
      }
      if (!targetId) continue
      const target = getPlayer(g, targetId)
      shufflePlayerHandIntoDeck(g, target)
      resolution.effectPlayerId = target.id
      resolution.selectedActionPlayerId = undefined
      messages.push(logMessage(g, `${target.mageType} shuffles their hand into their deck`,
        'log.extraA.shufflesHandIntoDeck', { playerMageType: target.mageType }))
      if (effect.amount > 0) {
        addRemainingEffects(resolution, [{
          kind: 'draw_cards_for_player', playerId: target.id, remaining: effect.amount, drawn: 0,
        }])
      } else {
        messages.push(logMessage(g, `${target.mageType} draws 0 card(s)`,
          'log.cards.draw', { playerMageType: target.mageType, count: 0 }))
      }
      continue
    }

    if (effect.kind === 'obliterate_most_open_breach_player') {
      let targetId = resolution.selectedActionPlayerId
      if (!targetId) {
        const targets = getSelectedPlayerTargets(g, currentPlayerId, 'any_player', 'most_opened_breaches')
        if (targets.length > 1) {
          const decision = createDecision(g, 'Choose a player with the most opened Breaches', 'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.prompt.choosePlayerWithMostOpenedBreaches' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        targetId = targets[0]?.playerId
      }
      if (!targetId) continue
      resolution.effectPlayerId = targetId
      resolution.selectedActionPlayerId = undefined
      addRemainingEffects(resolution, [{
        kind: 'choose_one', prompt: `${getPlayer(g, targetId).mageType}: destroy four cards in hand or suffer 4 damage`,
        promptKey: 'engine.prompt.obliterateChoice',
        promptParams: { mage: getPlayer(g, targetId).mageType },
        options: [
          { id: 'destroy', label: 'Destroy four cards in hand', labelKey: 'engine.prompt.obliterateDestroyFour', condition: { kind: 'zone_card_count', zone: 'hand', comparison: 'at_least', count: 4 }, effects: [{ kind: 'destroy_cards', source: 'hand', minAmount: 4, maxAmount: 4 }] },
          { id: 'damage', label: 'Suffer 4 damage', labelKey: 'engine.prompt.obliterateSufferFour', effects: [{ kind: 'deal_player_damage', amount: 4, target: 'self' }] },
        ],
      }])
      continue
    }

    if (effect.kind === 'resolve_bottom_nemesis_attack_twice') {
      let sourceIndex = -1
      for (let index = g.nemesis.discard.length - 1; index >= 0; index--) {
        if (getCard(g.nemesis.discard[index]!).type === 'attack') {
          sourceIndex = index
          break
        }
      }
      const attackId = sourceIndex < 0 ? undefined : g.nemesis.discard[sourceIndex]
      const attack = attackId ? getCard(attackId) as NemesisCardDef : undefined
      const effects = attack?.nemesisEffects?.filter(block => block.trigger === 'immediately').flatMap(block => block.effects) ?? []
      if (!attackId || effects.length === 0) {
        messages.push(logMessage(g, 'No Attack with an effect is in the Nemesis discard pile',
          'log.extraA.noAttackWithEffectInNemesisDiscard'))
        continue
      }
      const restore = captureEffectContext(resolution)
      addRemainingEffects(resolution, [
        { kind: 'restore_effect_context', sourceCardId: attackId },
        ...effects, ...effects,
        restore,
      ])
      messages.push(logMessage(g, `Resolving ${attack!.name} twice`,
        'log.extraA.resolvingAttackTwice', { targetCardId: attackId }))
      continue
    }

    if (effect.kind === 'look_at_top_card_may_destroy') {
      preparePlayerDeckForRevealWithInstances(g, p, 1)
      if (p.deck.length === 0) {
        messages.push(logMessage(g, `${p.mageType} has no card to reveal`,
          'log.extraA.playerNoCardToReveal', { playerMageType: p.mageType }))
        continue
      }
      const cardId = p.deck[0]!
      const choice = { zone: 'deck' as const, index: 0, cardId, cardName: getCard(cardId).name }
      const decision = createDecision(g, `Look at ${getCard(cardId).name} on top of your deck. You may destroy it.`,
        'select_cards', {
          source: 'deck', candidates: [choice], min: 0, max: 1, layout: 'simple', targetHighlight: 'choice',
        }, resolution.sourceCardId,
        { key: 'engine.prompt.lookAtTopCardMayDestroy', params: { card: cardId } })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'confirm_prepped_effect') {
      const decision = createDecision(g,
        effect.prompt,
        'confirm_prepped_effect',
        { cardId: effect.cardId, breachIndex: effect.breachIndex, spellIndex: effect.spellIndex },
        resolution.sourceCardId,
        { key: 'engine.target.resolveCard', params: { card: effect.cardId } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'await_card_motions') {
      const decision = createDecision(
        g, 'Waiting for card movement', 'await_card_motions', {}, resolution.sourceCardId,
      )
      const error = setPendingDecision(g, decision)
      if (error) {
        messages.push(error)
        continue
      }
      resolution.awaiting = effect
      g.pendingEffect = resolution
      return messages
    }

    if (effect.kind === 'confirm_player_card_effect') {
      const decision = createDecision(g,
        effect.prompt,
        'confirm_player_card_effect',
        { cardId: effect.cardId, playerId: effect.playerId, cardIndex: effect.cardIndex },
        resolution.sourceCardId,
        { key: 'engine.target.resolveCard', params: { card: effect.cardId } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'activate_ability') {
      const target = getPlayer(g, effect.mageId)
      const def = MAGES[target.mageType]
      if (!def || def.abilityEffects.length === 0) {
        messages.push(logMessage(g, 'This ability is not implemented yet',
          'log.extraA.abilityNotImplemented'))
        continue
      }
      const decision = createDecision(g,
        `Activate ${def.abilityName}?`,
        'choose_optional',
        {
          accept: { id: 'activate', label: 'Activate', labelKey: 'engine.option.activate' },
          skip: { id: 'skip', label: 'Skip', labelKey: 'engine.option.skip' },
        },
        resolution.sourceCardId,
        { key: 'engine.prompt.activateAbility', params: { ability: def.abilityName, abilityMage: target.mageType } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'flip_mage_form') {
      const targetId = effect.target === 'active'
        ? currentPlayerId
        : resolution.sourcePlayerId ?? currentPlayerId
      const target = getPlayer(g, targetId)
      target.mageFormSide = target.mageFormSide === 'giver' ? 'taker' : 'giver'
      messages.push(logMessage(g, `${target.mageType}'s Form changes to ${target.mageFormSide === 'giver' ? 'Giver' : 'Taker'}`,
        'log.extraA.mageFormChanges', { playerMageType: target.mageType, side: target.mageFormSide }))
      continue
    }

    if (effect.kind === 'resolve_mage_form_supply_gain') {
      if (!effect.formOwnerId || !effect.gainingPlayerId || !effect.gainedCardId || !effect.formCardId) {
        messages.push(logMessage(g, 'The Mage Form supply effect is missing its gain context',
          'log.extraA.mageFormMissingGainContext'))
        continue
      }
      const formOwner = getPlayer(g, effect.formOwnerId)
      const formOwnerName = getCard(effect.formCardId).name.replace(/'s Form Card$/i, '')
      const cardPreview = {
        cardId: effect.formCardId,
        mageType: formOwner.mageType,
        formSide: effect.formSide,
      }
      if (effect.step === 'offer') {
        const prompt = effect.formSide === 'giver'
          ? 'Use Giver Form to place the gained card on an ally’s deck?'
          : `Use Taker Form to place the gained card on ${formOwnerName}’s deck?`
        const decision = createDecision(g, prompt, 'choose_optional', {
          accept: { id: 'accept', label: 'Yes', labelKey: 'engine.option.yes' },
          skip: { id: 'skip', label: 'No', labelKey: 'engine.option.no' },
          cardPreview,
        }, effect.formCardId, effect.formSide === 'giver'
          ? { key: 'engine.mageChoice.formSupply.offerGiver' }
          : { key: 'engine.mageChoice.formSupply.offerTaker', params: { mage: formOwner.mageType } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      if (effect.step === 'choose_ally') {
        const targets = getPlayerTargets(g, effect.formOwnerId, 'ally')
        if (targets.length === 0) {
          messages.push(logMessage(g, 'No ally can receive the gained card', 'log.extraB.noAllyForGainedCard'))
          continue
        }
        if (targets.length === 1) {
          messages.push(...moveGainedSupplyCardToDeck(g, effect, targets[0]!.playerId))
          continue
        }
        const decision = createDecision(g,
          'Choose an ally whose deck will receive the gained card',
          'select_player_target', { targets, cardPreview }, effect.formCardId,
          { key: 'engine.mageChoice.formSupply.chooseAlly' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const recipientId = effect.formSide === 'giver' ? '' : effect.formOwnerId
      if (effect.formSide === 'taker' && recipientId) {
        messages.push(...moveGainedSupplyCardToDeck(g, effect, recipientId))
      }
      continue
    }

    if (effect.kind === 'reveal_firethorns') {
      if (!resolution.firethornPlayerIds) {
        const required = Math.min(g.players.length, Math.max(1, effect.playerCount ?? g.players.length))
        resolution.firethornPlayerIds = g.players.length <= required
          ? g.players.map(player => player.id)
          : []
      }
      const required = Math.min(g.players.length, Math.max(1, effect.playerCount ?? g.players.length))
      if (resolution.firethornPlayerIds.length < required) {
        const selected = new Set(resolution.firethornPlayerIds)
        const candidates = getPlayerTargets(g, currentPlayerId, 'any_player')
          .filter(target => !selected.has(target.playerId))
        const remaining = required - resolution.firethornPlayerIds.length
        if (candidates.length <= remaining) {
          resolution.firethornPlayerIds.push(...candidates.map(target => target.playerId))
          addRemainingEffects(resolution, [effect])
          continue
        }
        const decision = createDecision(g, 'Choose a player to reveal Firethorns', 'select_player_target',
          { targets: candidates }, resolution.sourceCardId,
          { key: 'engine.mageChoice.firethorns.choosePlayer' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const targetId = resolution.firethornPlayerIds[resolution.firethornPlayerIndex ?? 0]
      if (!targetId) {
        resolution.firethornPlayerIds = undefined
        resolution.firethornPlayerIndex = undefined
        resolution.firethornCurrentPlayerId = undefined
        continue
      }
      const target = getPlayer(g, targetId)
      const revealedCards = getCardChoices(g, target.id, 'deck_or_discard')
      const eligibleCount = revealedCards.filter(choice => getCard(choice.cardId).name.includes('Firethorn')).length
      const candidates = revealedCards.map(choice => {
        const eligible = getCard(choice.cardId).name.includes('Firethorn')
        return {
          ...choice,
          disabled: !eligible,
          disabledReason: eligible ? undefined : 'Only Firethorns can be selected.',
          disabledReasonKey: eligible ? undefined : 'engine.reason.firethornOnly',
        }
      })
      resolution.firethornCurrentPlayerId = target.id
      const decision = createDecision(g,
        eligibleCount > 0
          ? `${target.mageType}: choose up to two Firethorns from your deck or discard pile to put into your hand`
          : `${target.mageType}: no Firethorns are available in your deck or discard pile`,
        'select_cards', {
          source: 'deck_or_discard', candidates, min: 0, max: Math.min(2, eligibleCount),
          ownerId: target.id,
        }, resolution.sourceCardId,
        eligibleCount > 0
          ? { key: 'engine.mageChoice.firethorns.chooseCards', params: { mage: target.mageType } }
          : { key: 'engine.mageChoice.firethorns.noneAvailable', params: { mage: target.mageType } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'gain_trinkets') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No eligible player can gain Trinkets', 'log.extraB.noPlayerForTrinkets'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to gain Trinkets',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.mageChoice.gainTrinkets.choosePlayer' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const recipient = getPlayer(g, targets[0]!.playerId)
      resolution.effectPlayerId = recipient.id
      const trinketDeck = getNemesisCardInstanceZone(g, 'trinket_deck')
      const amount = Math.max(0, Math.floor(effect.amount))
      const gainedCards: string[] = []
      for (let index = 0; index < amount; index++) {
        const cardId = trinketDeck.cards[0]
        if (!cardId) break
        const instanceId = trinketDeck.instanceIds[0]
        const targetZone = effect.destination === 'deck_top'
          ? getPlayerCardInstanceZone(g, recipient.id, 'deck')
          : getPlayerCardInstanceZone(g, recipient.id, 'discard')
        const moved = moveCardBetweenZones(g, trinketDeck, 0, targetZone, 0, 'gain')
        if (!moved) break
        rememberOwnedTrinketInstance(recipient, instanceId ?? moved.instanceId)
        gainedCards.push(cardId)
      }
      const destination = effect.destination === 'deck_top' ? 'deck' : 'discard pile'
      if (gainedCards.length > 0) {
        messages.push(logMessage(g, `${recipient.mageType} gains ${gainedCards.length} of ${amount} Trinket${amount === 1 ? '' : 's'} to their ${destination}`,
          'log.cards.gainTrinket', { playerMageType: recipient.mageType, amount: gainedCards.length, requested: amount, destination }))
      }
      if (gainedCards.length < amount) messages.push(logMessage(g, 'The Trinket deck is empty', 'log.extraB.trinketDeckEmpty'))
      if (effect.putOneInHand && gainedCards.length > 0) {
        const source: 'discard' | 'deck' = effect.destination === 'deck_top' ? 'deck' : 'discard'
        const choices = [...new Set(gainedCards)]
        if (choices.length === 1) {
          const sourceZone = getPlayerCardInstanceZone(g, recipient.id, source)
          const index = sourceZone.cards.indexOf(choices[0]!)
          const handZone = getPlayerCardInstanceZone(g, recipient.id, 'hand')
          if (index >= 0) moveCardBetweenZones(g, sourceZone, index, handZone, handZone.cards.length, 'gain')
        } else {
          const chooseTrinket: CardEffect = {
            kind: 'choose_one',
            prompt: 'Choose a gained Trinket to put into your hand',
            promptKey: 'engine.mageChoice.gainTrinkets.chooseOnePrompt',
            options: choices.map(cardId => ({
              id: cardId,
              label: `Put ${getCard(cardId).name} into your hand`,
              labelKey: 'engine.mageChoice.gainTrinkets.chooseOneOption',
              labelParams: { card: cardId },
              cardId,
              effects: [{ kind: 'move_gained_trinket_to_hand', cardId, source }],
            })),
            layout: 'large-card-choice',
          }
          const decision = createDecision(g, chooseTrinket.prompt, 'choose_one', {
            options: chooseTrinket.options.map(option => ({
              id: option.id,
              label: option.label,
              labelKey: option.labelKey,
              labelParams: option.labelParams,
              cardId: option.cardId,
            })),
            layout: chooseTrinket.layout,
          }, resolution.sourceCardId, { key: 'engine.mageChoice.gainTrinkets.chooseOnePrompt' })
          messages.push(...pauseEffect(g, resolution, chooseTrinket, decision))
          return messages
        }
      }
      continue
    }

    if (effect.kind === 'move_gained_trinket_to_hand') {
      const owner = getPlayer(g, currentPlayerId)
      const source = effect.source === 'deck' ? owner.deck : owner.discard
      const index = source.indexOf(effect.cardId)
      if (index < 0) {
        messages.push(logMessage(g, 'The selected Trinket is no longer in its destination pile', 'log.extraB.selectedTrinketUnavailable'))
        continue
      }
      const sourceZone = getPlayerCardInstanceZone(g, owner.id, effect.source)
      const hand = getPlayerCardInstanceZone(g, owner.id, 'hand')
      moveCardBetweenZones(g, sourceZone, index, hand, hand.cards.length, 'gain')
      messages.push(logMessage(g, `${getCard(effect.cardId).name} is put into ${owner.mageType}'s hand`,
        'log.extraB.trinketPutIntoHand', { targetCardId: effect.cardId, playerMageType: owner.mageType }))
      continue
    }

    if (effect.kind === 'gain_specific_deck_top') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No eligible player can receive the Mage-specific card', 'log.extraB.noPlayerForMageSpecificCard'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to receive the Firethorn',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.mageChoice.mageSpecificCard.choosePlayer' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const deckOwner = getPlayer(g,
        resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const specificDeck = getPlayerCardInstanceZone(g, deckOwner.id, 'specific_deck')
      const cardId = specificDeck.cards[0]
      if (!cardId) {
        messages.push(logMessage(g, `${MAGES[deckOwner.mageType]?.specificDeckName ?? 'Mage-specific deck'} is empty`,
          'log.extraB.mageSpecificDeckEmpty', {
            deck: MAGES[deckOwner.mageType]?.specificDeckName ?? 'Mage-specific deck',
            playerMageType: deckOwner.mageType,
          }))
        continue
      }
      forgetSpecificDeckCard(deckOwner, cardId)
      const receiver = getPlayer(g, targets[0]!.playerId)
      const targetZone = effect.destination === 'deck_top'
        ? getPlayerCardInstanceZone(g, receiver.id, 'deck')
        : getPlayerCardInstanceZone(g, receiver.id, 'discard')
      moveCardBetweenZones(g, specificDeck, 0, targetZone, 0, 'gain')
      messages.push(logMessage(g, `${receiver.mageType} gains ${getCard(cardId).name} to their ${effect.destination === 'deck_top' ? 'deck' : 'discard pile'}`,
        'log.cards.gainCard', { playerMageType: receiver.mageType, targetCardId: cardId, destination: effect.destination === 'deck_top' ? 'deck' : 'discard' }))
      continue
    }

    if (effect.kind === 'gain_firethorn_top_for_five') {
      if (p.mageType !== 'inco') {
        messages.push(logMessage(g, 'Only Inco can gain a Firethorn from this deck', 'log.extraB.onlyIncoFirethorn'))
        continue
      }
      const cardId = p.specificDeck?.[0]
      if (!cardId) {
        messages.push(logMessage(g, 'The Firethorn deck is empty', 'log.extraB.firethornDeckEmpty'))
        continue
      }
      const card = getCard(cardId)
      const spendType: SpendType = card.type === 'gem' || card.type === 'spell' || card.type === 'relic'
        ? card.type
        : 'gain'
      const available = getSpendableAether(p, spendType)
      if (available < 5) {
        messages.push(logMessage(g, `Need 5 Aether, have ${available}`, 'log.extraB.needAether', { cost: 5, available }))
        continue
      }
      spendAether(p, 5, spendType)
      const specificDeck = getPlayerCardInstanceZone(g, p.id, 'specific_deck')
      const discard = getPlayerCardInstanceZone(g, p.id, 'discard')
      moveCardBetweenZones(g, specificDeck, 0, discard, 0, 'gain')
      forgetSpecificDeckCard(p, cardId)
      messages.push(logMessage(g, `Gained ${getCard(cardId).name} from the Firethorn deck for 5 Aether`,
        'log.cards.firethorn', { playerMageType: p.mageType, targetCardId: cardId, destination: 'discard', cost: 5 }))
      continue
    }

    if (effect.kind === 'move_specific_deck_top_to_bottom') {
      const deckOwner = getPlayer(g,
        resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const cardId = deckOwner.specificDeck?.[0]
      if (!cardId) {
        messages.push(logMessage(g, "Tressa's Vault is empty", 'log.extraB.tressaVaultEmpty'))
        continue
      }
      rememberSpecificDeckCard(g, deckOwner, cardId, 0)
      const specificDeck = getPlayerCardInstanceZone(g, deckOwner.id, 'specific_deck')
      moveCardBetweenZones(g, specificDeck, 0, specificDeck, specificDeck.cards.length, 'reorder')
      rememberSpecificDeckTop(g, deckOwner)
      messages.push(logMessage(g, `Put ${getCard(cardId).name} on the bottom of Tressa's Vault`,
        'log.extraB.putOnTressaVaultBottom', { targetCardId: cardId }))
      continue
    }

    if (effect.kind === 'cycle_specific_deck_with_in_play_treasure') {
      const owner = getPlayer(g,
        resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      resolution.effectPlayerId = owner.id
      const candidates = (owner.playerCardsInPlay ?? []).flatMap((cardId, index) => {
        const card = getCard(cardId)
        return card.type === 'treasure' && card.treasureLevel === 3
          ? [{ zone: 'player_cards_in_play' as const, index, cardId, cardName: card.name }]
          : []
      })
      if (!owner.specificDeck?.[0] || candidates.length === 0) {
        messages.push(logMessage(g, "No level-3 Treasure and Vault card are available to exchange", 'log.extraB.noExchangeForTressaVault'))
        continue
      }
      if (candidates.length > 1) {
        const decision = createDecision(g, 'Choose a level-3 Treasure to put on the bottom of Tressa\'s Vault',
          'select_cards', { source: 'player_cards_in_play', candidates, min: 1, max: 1 }, resolution.sourceCardId,
          { key: 'engine.mageChoice.tressaVault.chooseTreasure' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const chosen = candidates[0]!
      const incomingTop = owner.specificDeck![0]!
      rememberSpecificDeckCard(g, owner, incomingTop, 0)
      rememberSpecificDeckTop(g, owner)
      const specificDeck = getPlayerCardInstanceZone(g, owner.id, 'specific_deck')
      const inPlay = getPlayerCardInstanceZone(g, owner.id, 'player_cards_in_play')
      const returnedInstanceId = inPlay.instanceIds[chosen.index]
      const incoming = moveCardBetweenZones(g, specificDeck, 0, inPlay, inPlay.cards.length, 'effect')
      if (!incoming || !returnedInstanceId) {
        messages.push(logMessage(g, 'The level-3 Treasure or Vault card is no longer available', 'log.extraB.level3TreasureOrVaultUnavailable'))
        continue
      }
      const returnedIndex = inPlay.instanceIds.indexOf(returnedInstanceId)
      moveCardBetweenZones(g, inPlay, returnedIndex, specificDeck, specificDeck.cards.length, 'effect')
      rememberSpecificDeckCard(g, owner, chosen.cardId, specificDeck.cards.length - 1)
      rememberSpecificDeckTop(g, owner)
      addRemainingEffects(resolution, putPlayerCardIntoPlay(
        g, owner.id, incoming.cardId, resolution.sourcePlayerId ?? currentPlayerId,
        captureEffectContext(resolution), incoming.instanceId,
      ))
      messages.push(logMessage(g, `Exchanged ${chosen.cardName} for ${getCard(incoming.cardId).name} from Tressa's Vault`,
        'log.extraB.exchangedForTressaVault', { targetCardId: chosen.cardId, incomingCardId: incoming.cardId }))
      continue
    }

    if (effect.kind === 'reset_open_breach') {
      const candidates: BreachChoice[] = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target)
        .flatMap(target => getPlayer(g, target.playerId).breaches
          .filter(breach => isPresentBreach(breach) && breach.opened && effect.breachIndices.includes(breach.index))
          .map(breach => ({
            playerId: target.playerId, breachIndex: breach.index,
            playerName: getPlayer(g, target.playerId).mageType,
            focusCost: breach.focusCost, focusCount: breach.focusCount, focusToOpen: breach.focusToOpen,
          })))
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No opened III or IV ally breach is available to reset', 'log.extraB.noOpenedAllyBreachToReset'))
        continue
      }
      if (candidates.length > 1) {
        const decision = createDecision(g, 'Choose an opened ally Breach to reset',
          'select_breach', { candidates }, resolution.sourceCardId,
          { key: 'engine.mageChoice.resetBreach.choose' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const choice = candidates[0]!
      const breach = getPlayer(g, choice.playerId).breaches.find(item => item.index === choice.breachIndex)!
      resetBreachToStartingPosition(breach)
      resolution.effectPlayerId = choice.playerId
      messages.push(logMessage(g, `Reset ${choice.playerName}'s Breach ${toRoman(choice.breachIndex)} to its starting position`,
        'log.extraB.resetBreach', { playerMageType: choice.playerName, breach: toRoman(choice.breachIndex) }))
      continue
    }

    if (effect.kind === 'spend_aether') {
      const amount = Math.max(0, effect.amount)
      const available = getSpendableAether(p, 'general')
      if (available < amount) {
        messages.push(logMessage(g, `Need ${amount} Aether, have ${available}`, 'log.extraB.needAether', { cost: amount, available }))
      } else {
        spendAether(p, amount, 'general')
        messages.push(logMessage(g, `${p.mageType} spends ${amount} Aether`,
          'log.extraB.spendAether', { playerMageType: p.mageType, amount }))
      }
      continue
    }

    if (effect.kind === 'conditional') {
      addRemainingEffects(resolution,
        conditionMatches(g, currentPlayerId, effect.condition, resolution)
          ? effect.effects
          : effect.elseEffects ?? [],
      )
      continue
    }

    if (effect.kind === 'focus_breach') {
      const breachTargetPlayerId = effectTargetPlayerId(resolution, currentPlayerId, effect.target)
      let candidates = getBreachChoices(g, effect.target, breachTargetPlayerId)
      if (effect.selection === 'lowest_focus_cost' && candidates.length > 0) {
        const lowest = Math.min(...candidates.map(choice => choice.focusCost))
        candidates = candidates.filter(choice => choice.focusCost === lowest)
      }
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No eligible closed breach is available', 'log.extraB.noClosedBreach'))
        continue
      }
      if (candidates.length > 1) {
        const decision = createDecision(g,
          effect.target === 'self' ? 'Choose a closed breach to focus' : 'Choose a player breach to focus',
          'select_breach', { candidates }, resolution.sourceCardId,
          {
            key: effect.target === 'self'
              ? 'engine.mageChoice.focus.chooseSelf'
              : 'engine.mageChoice.focus.chooseAny',
          },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const beforeOpened = getPlayer(g, candidates[0]!.playerId).breaches.some(breach =>
        breach.index === candidates[0]!.breachIndex && breach.opened)
      messages.push(applyFreeBreachFocus(g, candidates[0]!))
      if (!beforeOpened && candidates[0]!.playerId && getPlayer(g, candidates[0]!.playerId).breaches
        .some(breach => breach.index === candidates[0]!.breachIndex && breach.opened)) {
        addRemainingEffects(resolution, collectBreachOpenedEffects(
          g, resolution.sourcePlayerId ?? currentPlayerId, captureEffectContext(resolution),
        ))
      }
      continue
    }

    if (effect.kind === 'focus_breach_all_players') {
      const playerIds = resolution.focusAllPlayerIds ?? g.players
        .filter(player => effect.target !== 'allies' ||
          isAlly(g, resolution.sourcePlayerId ?? currentPlayerId, player.id))
        .filter(player => conditionMatches(g, player.id, effect.condition, resolution))
        .map(player => player.id)
      resolution.focusAllPlayerIds = undefined
      let paused = false
      for (const [index, targetPlayerId] of playerIds.entries()) {
        const candidates = getBreachChoices(g, 'self', targetPlayerId)
        if (candidates.length === 0) continue
        if (candidates.length > 1) {
          resolution.focusAllPlayerIds = playerIds.slice(index + 1)
          const chooser = getPlayer(g, targetPlayerId)
          const decision = createDecision(g, `${chooser.mageType} chooses a Breach to focus`,
            'select_breach', { candidates }, resolution.sourceCardId,
            { key: 'engine.mageChoice.focus.chooseForPlayer', params: { mage: chooser.mageType } })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          paused = true
          break
        }
        const target = getPlayer(g, targetPlayerId).breaches.find(item => item.index === candidates[0]!.breachIndex)
        const wasOpened = target?.opened ?? false
        messages.push(applyFreeBreachFocus(g, candidates[0]!))
        if (!wasOpened && target?.opened) addRemainingEffects(resolution, collectBreachOpenedEffects(
          g, resolution.sourcePlayerId ?? currentPlayerId, captureEffectContext(resolution),
        ))
      }
      if (paused) return messages
      continue
    }

    if (effect.kind === 'reveal_top_cards') {
      resolution.revealTopPlayerIds ??= g.players.map(player => player.id)
      const playerId = resolution.revealTopPlayerIds.shift()
      if (!playerId) {
        resolution.revealTopPlayerIds = undefined
        resolution.revealedTopCard = undefined
        continue
      }
      const revealedPlayer = getPlayer(g, playerId)
      preparePlayerDeckForRevealWithInstances(g, revealedPlayer, 1)
      const cardId = revealedPlayer.deck[0]
      if (!cardId) {
        addRemainingEffects(resolution, [effect])
        continue
      }
      resolution.revealedTopCard = { playerId, cardId }
      const decision = createDecision(g,
        `${revealedPlayer.mageType} reveals ${getCard(cardId).name}: discard it or return it to the top?`,
        'choose_one',
        { options: [
          { id: 'discard', label: 'Discard the revealed card', labelKey: 'engine.mageChoice.revealTop.discard' },
          { id: 'keep', label: 'Return it to the top of the deck', labelKey: 'engine.mageChoice.revealTop.keep' },
        ] }, resolution.sourceCardId,
        { key: 'engine.mageChoice.revealTop.chooseDiscardOrTop', params: { mage: revealedPlayer.mageType, card: cardId } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'reveal_nemesis_top_cards_reorder') {
      const count = Math.min(Math.max(0, effect.amount), g.nemesis.deck.length)
      if (count <= 0) {
        messages.push(logMessage(g, 'The Nemesis deck has no cards to reveal',
          'log.wave1.scryingBolt.empty'))
        continue
      }
      if (count === 1) {
        messages.push(logMessage(g, `Revealed ${getCard(g.nemesis.deck[0]!).name} on top of the Nemesis deck`,
          'log.wave1.scryingBolt.revealed', { targetCardId: g.nemesis.deck[0]! }))
        continue
      }
      const topCards = g.nemesis.deck.slice(0, count)
      const options = topCards.map((cardId, index) => ({
        id: `top-${index}`,
        label: getCard(cardId).name,
        labelKey: 'engine.wave1.scryingBolt.putOnTop',
        labelParams: { card: getCard(cardId).name },
        cardId,
      }))
      const decision = createDecision(g, 'Choose which revealed card to put on top of the Nemesis deck',
        'choose_one', { options, layout: 'large-card-choice' }, resolution.sourceCardId,
        { key: 'engine.wave1.scryingBolt.reorderPrompt' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'conjure') {
      const targetContextPlayerId = effectTargetPlayerId(
        resolution, currentPlayerId, effect.target ?? 'self', effect.relativeToSource === true,
      )
      const targets = getEffectPlayerTargets(g, resolution, targetContextPlayerId,
        effect.target ?? 'self', undefined, effect.relativeToSource === true)
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No eligible player can Conjure', 'log.extraB.noPlayerForConjure'))
        continue
      }

      let conjurerId = resolution.conjureTargetPlayerId
      if (conjurerId) {
        if (!targets.some(target => target.playerId === conjurerId)) {
          resolution.conjureTargetPlayerId = undefined
          messages.push(logMessage(g, 'The selected Conjure recipient is no longer eligible', 'log.extraB.conjureRecipientUnavailable'))
          continue
        }
      } else if (targets.length > 1) {
        const prompt = effect.target === 'ally' ? 'Choose an ally to Conjure' : 'Choose a player to Conjure'
        const decision = createDecision(g, prompt, 'select_player_target', { targets }, resolution.sourceCardId, {
          key: effect.target === 'ally' ? 'engine.mageChoice.conjure.chooseAlly' : 'engine.mageChoice.conjure.choosePlayer',
        })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      } else {
        conjurerId = targets[0]!.playerId
      }

      resolution.conjureTargetPlayerId = undefined
      const owner = getPlayer(g, conjurerId!)
      preparePlayerDeckForRevealWithInstances(g, owner, 1)
      const deck = getPlayerCardInstanceZone(g, owner.id, 'deck')
      const removed = removeCardInstanceAt(g, deck.cards, deck.instanceIds, 0)
      if (!removed) {
        messages.push(logMessage(g, `${owner.mageType} has no card available to Conjure`,
          'log.extraB.noCardToConjure', { playerMageType: owner.mageType }))
        continue
      }
      markCardInstanceRevealed(g, removed.instanceId)
      const cardId = removed.cardId
      const candidates: BreachChoice[] = owner.breaches
        .filter(breach => canConjureToBreach(g, owner, breach, effect.breachEligibility, removed.cardId))
        .map(breach => ({
          playerId: owner.id,
          breachIndex: breach.index,
          playerName: owner.mageType,
          focusCost: breach.focusCost,
          focusCount: breach.focusCount,
          focusToOpen: breach.focusToOpen,
        }))
      resolution.conjuredCard = { playerId: owner.id, cardId, instanceId: removed.instanceId }
      recordCardTemporary(g, removed.instanceId, cardId,
        { zoneId: deck.zoneId, zone: 'deck', ownerId: owner.id, index: 0 },
        { zoneId: `temporary:conjure:${owner.id}`, zone: 'temporary', ownerId: owner.id, index: 0 })
      const prompt = owner.id === currentPlayerId
        ? `Conjure: look at ${getCard(cardId).name} from the top of your deck`
        : `${owner.mageType} Conjures: look at ${getCard(cardId).name} from the top of their deck`
      const decision = createDecision(g, prompt, 'select_conjure_breach', { cardId, candidates }, resolution.sourceCardId,
        owner.id === currentPlayerId
          ? { key: 'engine.mageChoice.conjure.ownCard', params: { card: cardId } }
          : { key: 'engine.mageChoice.conjure.allyCard', params: { mage: owner.mageType, card: cardId } })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'reveal_top_cards_for_discard') {
      const owner = getPlayer(g, currentPlayerId)
      preparePlayerDeckForRevealWithInstances(g, owner, effect.amount)
      const amount = Math.min(Math.max(0, effect.amount), owner.deck.length)
      if (amount === 0) {
        messages.push(logMessage(g, 'No cards are available to reveal', 'log.extraB.noCardsToReveal'))
        continue
      }
      const candidates = owner.deck.slice(0, amount).map((cardId, index) => ({
        zone: 'deck' as const, index, cardId, cardName: getCard(cardId).name,
      }))
      const revealedCardLabel = amount === 1 ? 'card' : 'cards'
      const prompt = effect.reorderRemaining
        ? `Reveal the top ${amount} ${revealedCardLabel}. Drag to reorder them, then select any to discard.`
        : `Reveal the top ${amount} ${revealedCardLabel} and choose any to discard`
      const decision = createDecision(g, prompt, 'select_cards', {
        source: 'deck', candidates, min: 0, max: amount,
        reorderable: effect.reorderRemaining === true,
      }, resolution.sourceCardId, {
        key: effect.reorderRemaining
          ? 'engine.mageChoice.revealForDiscard.reorderPrompt'
          : 'engine.mageChoice.revealForDiscard.prompt',
        params: { amount },
      })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'reveal_top_card_to_hand_if_spell') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target)
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No eligible player can reveal a card', 'log.extraB.noPlayerToReveal'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to reveal the top card of their deck',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.mageChoice.revealSpellTop.choosePlayer' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const revealMessages = pauseRevealTopCard(g, resolution, effect, targets[0]!.playerId)
      messages.push(...revealMessages)
      if (g.pendingDecision) return messages
      continue
    }

    if (effect.kind === 'move_source_card_to_hand') {
      const owner = getPlayer(g, resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const index = resolution.sourceCardId ? owner.discard.indexOf(resolution.sourceCardId) : -1
      if (index < 0 || !resolution.sourceCardId) {
        messages.push(logMessage(g, 'The source card is no longer in the discard pile', 'log.extraB.sourceCardNotInDiscard'))
        continue
      }
      const discard = getPlayerCardInstanceZone(g, owner.id, 'discard')
      const hand = getPlayerCardInstanceZone(g, owner.id, 'hand')
      moveCardBetweenZones(g, discard, index, hand, hand.cards.length, 'return')
      messages.push(logMessage(g, `Returned ${getCard(resolution.sourceCardId).name} to hand`,
        'log.extraB.returnedSourceCardToHand', { targetCardId: resolution.sourceCardId }))
      continue
    }

    if (effect.kind === 'destroy_market_card') {
      // The effect names its Supply pile directly. It must not depend on the
      // outer effect source, which may be Garnet Shard, Debug Tools, or
      // another nested effect that initiated this cast.
      const cardId = effect.cardId
      const pile = cardId ? g.market.piles.find(candidate => candidate.cardId === cardId) : undefined
      if (!pile || pile.remaining <= 0) {
        messages.push(logMessage(g, 'The supply pile has no card to destroy', 'log.extraB.emptySupplyPileToDestroy'))
        continue
      }
      pile.remaining--
      messages.push(logMessage(g, `Destroyed one ${getCard(cardId!).name} from its supply pile (${pile.remaining} remaining)`,
        'log.cards.destroySupply', { cards: cardId!, remaining: pile.remaining }))
      continue
    }

    if (effect.kind === 'grant_spell_damage_bonus') {
      const turnEffects = getPlayerTurnEffects(p)
      turnEffects.spellDamageBonuses ??= []
      turnEffects.spellDamageBonuses.push({
        amount: Math.max(0, effect.amount),
        maxCost: Math.max(0, effect.maxCost),
      })
      messages.push(logMessage(g, `${p.mageType}'s qualifying spells deal ${Math.max(0, effect.amount)} additional damage this turn`,
        'log.extraB.spellDamageBonus', { playerMageType: p.mageType, amount: Math.max(0, effect.amount) }))
      continue
    }

    if (effect.kind === 'cast_spell_from_hand') {
      const candidates = getCollectiveCardChoices(g, 'hand')
        .filter(item => isAlly(g, currentPlayerId, item.playerId) && getCard(item.choice.cardId).type === 'spell')
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No spell is available in an ally hand', 'log.extraB.noAllyHandSpell'))
        continue
      }
      const decision = createDecision(g, "Choose a spell from an ally's hand to cast twice",
        'select_collective_cards', { candidates, min: 1, max: 1 }, resolution.sourceCardId,
        { key: 'engine.mageChoice.cast.chooseAllySpell' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'cast_selected_spell_from_hand') {
      const owner = getPlayer(g, effect.playerId)
      const sourceHand = getPlayerCardInstanceZone(g, owner.id, 'hand')
      const index = effect.instanceId
        ? sourceHand.instanceIds.indexOf(effect.instanceId)
        : sourceHand.cards.indexOf(effect.cardId)
      if (index < 0 || sourceHand.cards[index] !== effect.cardId || getCard(effect.cardId).type !== 'spell') {
        messages.push(logMessage(g, 'The selected ally spell is no longer in hand', 'log.extraB.selectedAllySpellNotInHand'))
        continue
      }
      if (effect.repeatConfirmation && !effect.repeatConfirmed) {
        const candidate = { playerId: owner.id, choice: { zone: 'hand', cardId: effect.cardId, index } } as const
        const decision = createDecision(g, `Click ${getCard(effect.cardId).name} to cast it again`,
          'select_collective_cards', { candidates: [candidate], min: 1, max: 1, repeat: true }, resolution.sourceCardId,
          { key: 'engine.mageChoice.cast.clickToCastAgain', params: { card: effect.cardId } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      // The first cast in a repeated hand-spell effect is the explicit
      // "without discarding it" exception. The final cast is a normal cast,
      // so move the physical card to its owner's discard before resolving its
      // Cast text. This mirrors the timing used for spells cast from Breaches.
      const discardThisCast = effect.remaining <= 1
      let castInstanceId = sourceHand.instanceIds[index]
      if (discardThisCast) {
        const discard = getPlayerCardInstanceZone(g, owner.id, 'discard')
        const moved = moveCardBetweenZones(g, sourceHand, index, discard, 0, 'cast_spell')
        if (moved?.cardId !== effect.cardId) {
          messages.push(logMessage(g, 'The selected ally spell is no longer in hand', 'log.extraB.selectedAllySpellNotInHand'))
          continue
        }
        castInstanceId = moved.instanceId
      }
      const outerContext = captureEffectContext(resolution)
      const casterPlayerId = resolution.sourcePlayerId ?? currentPlayerId
      resolution.pendingSpellCast = {
        playerId: effect.playerId, casterPlayerId, breachIndex: -1, spellIndex: -1,
        cardId: effect.cardId, instanceId: castInstanceId, discard: false,
      }
      resolution.sourcePlayerId = casterPlayerId
      resolution.sourceCardOwnerId = effect.playerId
      resolution.sourceCardId = effect.cardId
      resolution.effectPlayerId = casterPlayerId
      resolution.spellDamageBonus = turnSpellDamageBonus(g, casterPlayerId, getCard(effect.cardId).cost)
      resolution.spellAdditionalDamageBonus = 0
      const caster = getPlayer(g, casterPlayerId)
      caster.spellsCastThisTurn = (caster.spellsCastThisTurn ?? 0) + 1
      if (getCard(effect.cardId).trackCastsThisTurn) {
        caster.cardCastCountsThisTurn ??= {}
        caster.cardCastCountsThisTurn[effect.cardId] = (caster.cardCastCountsThisTurn[effect.cardId] ?? 0) + 1
      }
      const spellContext = captureEffectContext(resolution)
      const castEffects = matchingBlocks(effect.cardId, owner.id, g, { kind: 'on_cast' }, undefined,
        casterPlayerId, undefined, casterPlayerId)
        .flatMap(block => contextualizeCardEffectBlock(
          block, effect.cardId, owner.id, casterPlayerId, spellContext,
        ))
      addRemainingEffects(resolution, [
        ...castEffects,
        { kind: 'resolve_spell_damage_bonus' },
        { kind: 'finalize_spell_cast' },
        outerContext,
        ...(effect.remaining > 1 ? [{
          kind: 'cast_selected_spell_from_hand',
          playerId: effect.playerId,
          cardId: effect.cardId,
          remaining: effect.remaining - 1,
          instanceId: effect.instanceId,
          repeatConfirmation: true,
        } satisfies CardEffect] : []),
      ])
      messages.push(logMessage(g, `Cast ${getCard(effect.cardId).name} from an ally's hand${discardThisCast ? '' : ' without discarding it'}`,
        discardThisCast ? 'log.cards.castAlly' : 'log.cards.castAllyKeep', { targetCardId: effect.cardId }))
      continue
    }

    if (effect.kind === 'gain_minion_life') {
      const minion = g.nemesis.playArea.find(card =>
        card.cardType === 'minion' && card.cardId === effect.minionCardId,
      )
      if (!minion) {
        messages.push(logMessage(g, `${getCard(effect.minionCardId).name} is not in play`,
          'log.extraB.minionNotInPlay', { targetCardId: effect.minionCardId }))
        continue
      }
      const amount = Math.max(0, Math.floor(effect.amount))
      minion.lifeTokens = Math.max(0, minion.lifeTokens ?? 0) + amount
      recordHealthChange(g, { kind: 'healing', targetId: `minion:${minion.placedAt}`, amount })
      messages.push(logMessage(g, `${getCard(minion.cardId).name} gains ${amount} life (${minion.lifeTokens})`,
        'log.nemesisEffect.minionLifeGained', { targetCardId: minion.cardId, amount, life: minion.lifeTokens }))
      continue
    }

    if (effect.kind === 'move_cards_to_nemesis_specific_deck') {
      const deckName = specificDeckName(g)
      const blocked = g.nemesis.playArea.some(card =>
        (getCard(card.cardId) as NemesisCardDef).blocksPlacementIntoSpecificDeck === true,
      )
      if (blocked) {
        messages.push(logMessage(g, `Cards cannot be placed into the ${deckName} right now`,
          'log.extraB.cardsCannotEnterSpecificDeck', { deck: deckName, deckOwner: g.nemesis.definitionId }))
        continue
      }
      const candidates = getCardChoices(g, currentPlayerId, effect.source).filter(choice =>
        (!effect.cardIds || effect.cardIds.includes(choice.cardId)) &&
        (!effect.cardNames || effect.cardNames.includes(getCard(choice.cardId).name)) &&
        (!effect.cardTypes || effect.cardTypes.includes(getCard(choice.cardId).type)),
      )
      const maximum = Math.min(Math.max(0, effect.maxAmount), candidates.length)
      const minimum = Math.min(Math.max(0, effect.minAmount), maximum)
      if (maximum === 0) {
        messages.push(logMessage(g, `No eligible card is available to place into the ${deckName}`,
          'log.extraB.noEligibleCardForSpecificDeck', { deck: deckName, deckOwner: g.nemesis.definitionId }))
        continue
      }
      if (minimum !== maximum || candidates.length > minimum || maximum > 1) {
        const decision = createDecision(
          g,
          minimum === maximum
            ? `Choose ${minimum} card(s) to place into the ${deckName}`
            : `Choose up to ${maximum} card(s) to place into the ${deckName}`,
          'select_cards',
          { source: effect.source, candidates, min: minimum, max: maximum },
          resolution.sourceCardId,
          { key: minimum === maximum ? 'engine.target.deckExact' : 'engine.target.deckLimit',
            params: { count: maximum, deck: deckName, deckOwner: g.nemesis.definitionId } },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const source = getPlayerCardInstanceZone(g, currentPlayerId, candidates[0]!.zone)
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const moved = moveCardBetweenZones(g, source, candidates[0]!.index, vortex, 0, 'effect', { reveal: true })
      if (moved) messages.push(logMessage(g, `Placed ${getCard(moved.cardId).name} into the ${deckName}`,
        'log.nemesisEffect.vortexPlaced', { targetCardId: moved.cardId, deck: deckName, deckOwner: g.nemesis.definitionId }))
      continue
    }

    if (effect.kind === 'expunge_nemesis_specific_deck') {
      if (!resolution.vortexExpungeStartPlayerId && g.players.length > 1) {
        const targets = g.players.map(player => ({ kind: 'player' as const, playerId: player.id }))
        const decision = createDecision(
          g, 'Choose which Mage receives the first Vortex card', 'select_player_target',
          { targets }, resolution.sourceCardId,
          { key: 'engine.target.vortex' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const startIndex = g.players.findIndex(player => player.id === resolution.vortexExpungeStartPlayerId)
      resolution.vortexExpungeStartPlayerId = undefined
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const shuffled = shuffle(vortex.cards.map((cardId, index) => ({
        cardId, instanceId: vortex.instanceIds[index]!,
      })), gameRandom(g))
      vortex.cards.splice(0, vortex.cards.length, ...shuffled.map(item => item.cardId))
      vortex.instanceIds.splice(0, vortex.instanceIds.length, ...shuffled.map(item => item.instanceId))
      resetCardInstancesAfterShuffle(g, vortex.instanceIds)
      vortex.cards.forEach((cardId, index) => recordCardShuffle(
        g, vortex.instanceIds[index]!, cardId,
        { zoneId: vortex.zoneId, zone: vortex.zone, ownerId: vortex.ownerId, index },
        'shuffle',
      ))

      const dealtCounts = new Map<string, number>()
      for (let dealt = 0; dealt < Math.max(0, effect.amount); dealt++) {
        const playerIndex = (Math.max(0, startIndex) + dealt) % g.players.length
        const recipient = g.players[playerIndex]!
        if (vortex.cards.length > 0) {
          const deck = getPlayerCardInstanceZone(g, recipient.id, 'deck')
          moveCardBetweenZones(g, vortex, 0, deck, 0, 'effect', { hide: true })
          dealtCounts.set(recipient.id, (dealtCounts.get(recipient.id) ?? 0) + 1)
        } else {
          messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, effect.fallbackGraveholdDamage))
        }
      }
      const firstMageType = getPlayer(g, g.players[Math.max(0, startIndex)]!.id).mageType
      messages.push(logMessage(g, `Oracle of Filth Expunges; cards were dealt starting with ${firstMageType}`,
        'log.nemesisEffect.vortexExpunge', { playerMageType: firstMageType }))
      const followUps: CardEffect[] = []
      for (let offset = 0; offset < g.players.length; offset++) {
        const recipient = g.players[(Math.max(0, startIndex) + offset) % g.players.length]!
        const count = dealtCounts.get(recipient.id) ?? 0
        if (count > 1) followUps.push({ kind: 'reorder_deck_top_cards', playerId: recipient.id, amount: count })
      }
      if (usesIncreasedDifficulty(g.nemesis.difficulty) && !g.gameOver) {
        followUps.push({
          kind: 'choose_one',
          prompt: 'Choose a character to gain 3 life', promptKey: 'engine.target.healThree',
          options: [
            { id: 'oracle', label: 'Oracle of Filth gains 3 life', labelKey: 'engine.target.healOracle',
              autoSelectIfSoleAvailable: true,
              effects: [{ kind: 'gain_life', amount: 3, target: 'nemesis' }] },
            { id: 'pupil', label: 'Pupil of Oblivion gains 3 life', labelKey: 'engine.target.healPupil',
              labelParams: { card: 'pupil_of_oblivion' },
              condition: { kind: 'minion_in_play_count', cardIds: ['pupil_of_oblivion'], comparison: 'at_least', count: 1 },
              autoSelectIfSoleAvailable: true,
              effects: [{ kind: 'gain_minion_life', minionCardId: 'pupil_of_oblivion', amount: 3 }] },
          ],
        })
      }
      if (followUps.length > 0) addRemainingEffects(resolution, followUps)
      continue
    }

    if (effect.kind === 'reorder_deck_top_cards') {
      const owner = getPlayer(g, effect.playerId)
      const amount = Math.min(Math.max(0, Math.floor(effect.amount)), owner.deck.length)
      if (amount <= 1) continue
      const topCards = owner.deck.slice(0, amount)
      if (topCards.every(cardId => cardId === topCards[0])) continue
      const candidates = topCards.map((cardId, index) => ({
        zone: 'deck' as const, index, cardId, cardName: getCard(cardId).name,
      }))
      resolution.effectPlayerId = owner.id
      const decision = createDecision(g,
        `Put the cards dealt to ${owner.mageType} on top of their deck in any order`,
        'select_cards',
        { source: 'deck', candidates, min: 0, max: 0, reorderable: true },
        resolution.sourceCardId,
        { key: 'engine.wave9.oracleOfFilth.orderVortexCards', params: { mage: owner.mageType } })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'gain_nemesis_specific_deck_cards') {
      if (effect.recipient === 'choose' && !resolution.selectedActionPlayerId) {
        const targets = g.players.map(player => ({ kind: 'player' as const, playerId: player.id }))
        const decision = createDecision(g, `Choose a player to gain cards from the ${specificDeckName(g)}`,
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.target.deckRecipient', params: { deck: specificDeckName(g), deckOwner: g.nemesis.definitionId } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const available = vortex.cards.map((cardId, index) => ({
        cardId, instanceId: vortex.instanceIds[index]!, index, cost: getCard(cardId).cost,
      }))
      const ordered = effect.selection === 'top'
        ? available
        : [...available].sort((left, right) => right.cost - left.cost || left.index - right.index)
      const count = Math.min(Math.max(0, effect.amount), ordered.length)
      for (let index = 0; index < count; index++) {
        const card = ordered[index]!
        const currentIndex = vortex.instanceIds.indexOf(card.instanceId)
        const recipientIndex = effect.recipient === 'alternate_players' ? index % g.players.length : 0
        const recipientId = effect.recipient === 'choose'
          ? resolution.selectedActionPlayerId!
          : effect.recipient === 'alternate_players'
            ? g.players[recipientIndex]!.id
            : currentPlayerId
        const destination = getPlayerCardInstanceZone(g, recipientId,
          effect.destination === 'deck_top' ? 'deck' : 'discard')
        moveCardBetweenZones(g, vortex, currentIndex, destination,
          effect.destination === 'deck_top' ? 0 : 0,
          'gain', effect.destination === 'deck_top' ? { hide: true } : { reveal: true })
      }
      if (effect.recipient === 'choose') {
        const recipient = getPlayer(g, resolution.selectedActionPlayerId!)
        resolution.effectPlayerId = recipient.id
        resolution.selectedActionPlayerId = undefined
        messages.push(logMessage(g, `${recipient.mageType} gains ${count} card(s) from the ${specificDeckName(g)}`,
          'log.cards.gainSpecific', { playerMageType: recipient.mageType, count, deckOwner: g.nemesis.definitionId, deck: specificDeckName(g) }))
      } else {
        messages.push(logMessage(g, `Players gain ${count} card(s) from the ${specificDeckName(g)}`,
          'log.cards.gainSpecific', { count, deckOwner: g.nemesis.definitionId, deck: specificDeckName(g) }))
      }
      continue
    }

    if (effect.kind === 'distribute_nemesis_specific_deck_cards') {
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const available = vortex.cards.map((cardId, index) => ({
        cardId, instanceId: vortex.instanceIds[index]!, index, cost: getCard(cardId).cost,
      }))
      const ordered = effect.selection === 'top'
        ? available
        : [...available].sort((left, right) => right.cost - left.cost || left.index - right.index)
      const cards = ordered.slice(0, Math.max(0, effect.amount)).map(({ cardId, instanceId }) => ({
        cardId, instanceId,
      }))
      if (cards.length === 0) {
        messages.push(logMessage(g, `No cards are available in the ${specificDeckName(g)} to distribute`,
          'log.extraB.noCardsToDistributeFromSpecificDeck', { deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }))
        continue
      }
      const decision = createDecision(
        g,
        `Distribute ${cards.length} card(s) from the ${specificDeckName(g)} among the players`,
        'distribute_cards',
        {
          source: 'nemesis_specific_deck',
          destination: effect.destination,
          cards,
          players: g.players.map(player => player.id),
        },
        resolution.sourceCardId,
        { key: 'engine.target.deckDistribute', params: { count: cards.length, deck: specificDeckName(g), deckOwner: g.nemesis.definitionId } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'destroy_nemesis_specific_deck_cards') {
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const destroyed: string[] = []
      for (let index = vortex.cards.length - 1; index >= 0; index--) {
        if (getCard(vortex.cards[index]!).cost > effect.maxCost) continue
        const cardId = destroyCardFromZone(g, vortex, index)
        if (cardId) destroyed.push(cardId)
      }
      messages.push(logMessage(g, `Destroyed ${destroyed.length} card(s) from the ${specificDeckName(g)}`,
        'log.cards.destroySpecific', { count: destroyed.length, deckOwner: g.nemesis.definitionId, deck: specificDeckName(g) }))
      continue
    }

    if (effect.kind === 'place_specific_deck_cards_under_source_minion') {
      const minion = getSourceMinion(g, resolution.sourceCardId)
      if (!minion) {
        messages.push(logMessage(g, 'The source Minion is no longer in play', 'log.extraB.sourceMinionNotInPlay'))
        continue
      }
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const stack = getNemesisCardStackZone(g, minion)
      const count = Math.min(Math.max(0, effect.amount), vortex.cards.length)
      for (let index = 0; index < count; index++) {
        moveCardBetweenZones(g, vortex, 0, stack, stack.cards.length, 'effect', { reveal: true })
      }
      messages.push(logMessage(g, `Placed ${count} card(s) under ${getCard(minion.cardId).name}`,
        'log.nemesisEffect.cardsPlacedUnderMinion', { count, targetCardId: minion.cardId }))
      continue
    }

    if (effect.kind === 'attach_bottom_nemesis_deck_card_under_source') {
      const activeInstanceId = g.nemesisResolution?.activeCardInstanceId
      const sourceCard = activeInstanceId
        ? g.nemesis.playArea.find(card => (card.instanceId ?? `${card.cardId}:${card.placedAt}`) === activeInstanceId)
        : undefined
      const deck = getNemesisCardInstanceZone(g, 'nemesis_deck')
      if (!sourceCard || deck.cards.length === 0) {
        const gameOver = checkGameOver(g)
        if (gameOver) {
          messages.push(gameOver)
          resolution.remainingEffects = []
        } else {
          messages.push(logMessage(g, 'No Nemesis deck card is available to place under the Prophecy', 'log.extraB.noNemesisDeckCardForProphecy'))
        }
        continue
      }
      const stack = getNemesisCardStackZone(g, sourceCard)
      const moved = moveCardBetweenZones(g, deck, deck.cards.length - 1, stack, 0, 'effect', { reveal: true })
      if (moved) {
        messages.push(logMessage(g, `Placed ${getCard(moved.cardId).name} face up under ${getCard(sourceCard.cardId).name}`,
          'log.nemesisEffect.prophecyCardPlaced', { targetCardId: moved.cardId, sourceCardId: sourceCard.cardId }))
      }
      const gameOver = deck.cards.length === 0 ? checkGameOver(g) : null
      if (gameOver) {
        messages.push(gameOver)
        resolution.remainingEffects = []
      }
      continue
    }

    if (effect.kind === 'move_top_nemesis_specific_deck_card_to_bottom') {
      const deck = getNemesisCardInstanceZone(g, 'strike_deck')
      if (deck.cards.length === 0) {
        messages.push(logMessage(g, `No card is available in the ${specificDeckName(g)}`,
          'log.extraB.noCardInSpecificDeck', { deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }))
        continue
      }
      const moved = moveCardBetweenZones(g, deck, 0, deck, deck.cards.length, 'return', { reveal: true })
      if (moved) {
        markCardInstanceRevealed(g, moved.instanceId)
        messages.push(logMessage(g, `Placed ${getCard(moved.cardId).name} on the bottom of the ${specificDeckName(g)}`,
          'log.nemesisEffect.prophecyDeckBottom', { targetCardId: moved.cardId, deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }))
      }
      continue
    }

    if (effect.kind === 'play_top_nemesis_specific_deck_card') {
      if (effect.shuffleDiscardFirst && !effect.drawAbilityResolved) {
        shuffleNemesisSpecificDeck(g)
      }
      const deck = getNemesisCardInstanceZone(g, 'strike_deck')
      let cardId: string | undefined = deck.cards[0]
      let instanceId: string | undefined = deck.instanceIds[0]
      if (effect.drawAbilityResolved && g.nemesisResolution?.drawnCardContextStack?.length) {
        const drawnContext = popNemesisDrawContext()
        if (!drawnContext) continue
        cardId = drawnContext.context.drawnCardId
        instanceId = drawnContext.context.drawnCardInstanceId
        if (drawnContext.cancelled) {
          const card = cardId ? getCard(cardId) as NemesisCardDef : undefined
          messages.push(logMessage(g,
            card?.returnToSpecificDeckOnDiscard
              ? `${card.name} was returned to the bottom of the ${specificDeckName(g)} before entering play`
              : `${card?.name ?? 'Nemesis card'} was discarded before entering play`,
            card?.returnToSpecificDeckOnDiscard
              ? 'log.extraB.cardReturnedToSpecificDeckBeforePlay'
              : 'log.extraB.cardDiscardedBeforePlay',
            card
              ? { targetCardId: card.id, deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }
              : { deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }))
          continue
        }
      }
      if (!cardId) {
        messages.push(logMessage(g, `No card is available in the ${specificDeckName(g)}`,
          'log.extraB.noCardInSpecificDeck', { deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }))
        continue
      }
      const definition = getCard(cardId) as NemesisCardDef
      if (definition.type !== 'attack' && definition.type !== 'minion' && definition.type !== 'power') {
        messages.push(logMessage(g, `${getCard(cardId).name} cannot be played as a Nemesis card`,
          'log.extraB.cannotPlayAsNemesisCard', { targetCardId: cardId }))
        continue
      }
      if (effect.checkDrawAbility && !effect.drawAbilityResolved && instanceId && g.nemesisResolution) {
        const abilityPlayer = nemesisDrawAbilityPlayer(definition.type)
        pushNemesisDrawContext(cardId, instanceId, 'strike_deck')
        addRemainingEffects(resolution, [
          ...(abilityPlayer ? [{ kind: 'activate_ability' as const, mageId: abilityPlayer.id }] : []),
          { ...effect, drawAbilityResolved: true },
        ])
        continue
      }
      const deckIndex = instanceId ? deck.instanceIds.indexOf(instanceId) : 0
      if (deckIndex < 0) {
        messages.push(logMessage(g, `${getCard(cardId).name} is no longer in the ${specificDeckName(g)}`,
          'log.extraB.cardNoLongerInSpecificDeck', { targetCardId: cardId, deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }))
        continue
      }
      const source = { zoneId: deck.zoneId, zone: 'strike_deck' as const, ownerId: 'nemesis', index: deckIndex }
      const removed = removeCardInstanceAt(g, deck.cards, deck.instanceIds, deckIndex)
      if (!removed) continue
      markCardInstanceRevealed(g, removed.instanceId)
      const previousNemesisContext = restoreCurrentNemesisCard()
      const previousEffectContext = restoreCurrentEffectContext()
      createNemesisCardInPlay(cardId, removed.instanceId, definition, true, source)
      if (resolution.trackPlacedMinions && definition.type === 'minion') {
        resolution.trackedPlacedMinionInstanceIds ??= []
        resolution.trackedPlacedMinionInstanceIds.push(removed.instanceId)
      }
      if (g.nemesisResolution) {
        g.nemesisResolution.activeCardInstanceId = removed.instanceId
        g.nemesisResolution.activeCardId = cardId
        g.nemesisResolution.activeTrigger = 'immediately'
        g.nemesisResolution.activeCardPendingDiscard = definition.type === 'attack'
      }
      resolution.sourcePlayerId = undefined
      resolution.sourceCardOwnerId = undefined
      resolution.sourceCardId = cardId
      resolution.effectPlayerId = undefined
      resolution.pendingSpellCast = undefined
      const followUps: CardEffect[] = [
        ...nemesisEffectsFor(definition, 'immediately'),
        ...(definition.type === 'power' && (effect.powerTokensToRemove ?? 0) > 0
          ? [{
              kind: 'remove_nemesis_power_token_from_card_instance' as const,
              instanceId: removed.instanceId,
              ignoreTurnProtection: true,
              protectAfterRemoval: effect.protectPowerTokensThisTurn,
            }]
          : []),
        ...(effect.afterPlay ?? []),
        ...(definition.type === 'attack' ? [{ kind: 'finish_active_nemesis_card' as const }] : []),
        previousNemesisContext,
        previousEffectContext,
      ]
      addRemainingEffects(resolution, followUps)
      messages.push(logMessage(g, `Played ${definition.name} from the ${specificDeckName(g)}`,
        'log.nemesisEffect.prophecyDeckPlayed', { targetCardId: cardId, deck: specificDeckName(g), deckOwner: g.nemesis.definitionId }))
      continue
    }

    if (effect.kind === 'play_card_under_source_nemesis_card') {
      const activeInstanceId = g.nemesisResolution?.activeCardInstanceId
      const sourceCard = activeInstanceId
        ? g.nemesis.playArea.find(card => (card.instanceId ?? `${card.cardId}:${card.placedAt}`) === activeInstanceId)
        : undefined
      if (!sourceCard?.underCards?.length) {
        messages.push(logMessage(g, 'No card remains under this Prophecy',
          'log.extraC.prophecyNoCardRemains'))
        continue
      }
      const stack = getNemesisCardStackZone(g, sourceCard)
      let instanceId: string | undefined = stack.instanceIds[0]
      let cardId: string | undefined = stack.cards[0]
      if (effect.drawAbilityResolved && g.nemesisResolution?.drawnCardContextStack?.length) {
        const drawnContext = popNemesisDrawContext()
        if (!drawnContext) continue
        cardId = drawnContext.context.drawnCardId
        instanceId = drawnContext.context.drawnCardInstanceId
        if (drawnContext.cancelled) {
          messages.push(logMessage(g, `${cardId ? getCard(cardId).name : 'Nemesis card'} was discarded before entering play`,
            'log.extraC.prophecyCardDiscardedBeforePlay', cardId ? { targetCardId: cardId } : {}))
          continue
        }
      }
      if (!cardId || !instanceId) continue
      const definition = getCard(cardId) as NemesisCardDef
      if (definition.type !== 'attack' && definition.type !== 'minion' && definition.type !== 'power') {
        messages.push(logMessage(g, `${definition.name} cannot be played as a Nemesis card`,
          'log.extraC.prophecyCardCannotBePlayed', { targetCardId: cardId }))
        continue
      }
      if (!effect.drawAbilityResolved && g.nemesisResolution) {
        const abilityPlayer = nemesisDrawAbilityPlayer(definition.type)
        pushNemesisDrawContext(cardId, instanceId, 'nemesis_card_stack', sourceCard.instanceId)
        addRemainingEffects(resolution, [
          ...(abilityPlayer ? [{ kind: 'activate_ability' as const, mageId: abilityPlayer.id }] : []),
          { kind: 'play_card_under_source_nemesis_card', drawAbilityResolved: true },
        ])
        continue
      }
      const sourceIndex = stack.instanceIds.indexOf(instanceId)
      if (sourceIndex < 0) {
        messages.push(logMessage(g, `${definition.name} is no longer under ${getCard(sourceCard.cardId).name}`,
          'log.extraC.prophecyCardNotUnderSource', { targetCardId: cardId, sourceCardId: sourceCard.cardId }))
        continue
      }
      const source = { zoneId: stack.zoneId, zone: 'nemesis_card_stack' as const, ownerId: 'nemesis', index: sourceIndex }
      const removed = removeCardInstanceAt(g, stack.cards, stack.instanceIds, sourceIndex)
      if (!removed) continue
      markCardInstanceRevealed(g, removed.instanceId)
      const previousNemesisContext = restoreCurrentNemesisCard()
      const previousEffectContext = restoreCurrentEffectContext()
      createNemesisCardInPlay(removed.cardId, removed.instanceId, definition, true, source)
      if (g.nemesisResolution) {
        g.nemesisResolution.activeCardInstanceId = removed.instanceId
        g.nemesisResolution.activeCardId = removed.cardId
        g.nemesisResolution.activeTrigger = 'immediately'
        g.nemesisResolution.activeCardPendingDiscard = definition.type === 'attack'
      }
      resolution.sourcePlayerId = undefined
      resolution.sourceCardOwnerId = undefined
      resolution.sourceCardId = removed.cardId
      resolution.effectPlayerId = undefined
      resolution.pendingSpellCast = undefined
      addRemainingEffects(resolution, [
        ...nemesisEffectsFor(definition, 'immediately'),
        ...(definition.type === 'attack' ? [{ kind: 'finish_active_nemesis_card' as const }] : []),
        previousNemesisContext,
        previousEffectContext,
      ])
      messages.push(logMessage(g, `Played ${definition.name} from underneath ${getCard(sourceCard.cardId).name}`,
        'log.nemesisEffect.prophecyPlayedUnder', { targetCardId: removed.cardId, sourceCardId: sourceCard.cardId }))
      continue
    }

    if (effect.kind === 'gain_nemesis_power_token') {
      const activeInstanceId = g.nemesisResolution?.activeCardInstanceId
      const card = effect.cardId
        ? g.nemesis.playArea.find(candidate => candidate.cardType === 'power' && candidate.cardId === effect.cardId)
        : activeInstanceId
          ? g.nemesis.playArea.find(candidate => candidate.cardType === 'power' &&
            (candidate.instanceId ?? `${candidate.cardId}:${candidate.placedAt}`) === activeInstanceId)
          : undefined
      if (!card) {
        messages.push(logMessage(g, 'No Power in play can gain a Power token',
          'log.wave9.terrorInBrass.noPowerTokenTarget'))
        continue
      }
      const amount = Math.max(0, Math.floor(effect.amount ?? 1))
      card.powerTokens = Math.max(0, (card.powerTokens ?? 0) + amount)
      messages.push(logMessage(g, `${getCard(card.cardId).name} gains ${amount} Power token(s) (${card.powerTokens} total)`,
        'log.wave9.terrorInBrass.extraPowerToken',
        { targetCardId: card.cardId, amount, count: card.powerTokens }))
      continue
    }

    if (effect.kind === 'remove_nemesis_power_token') {
      const candidates = g.nemesis.playArea.filter(card => card.cardType === 'power' &&
        (card.powerTokens ?? 0) > 0 &&
        card.powerTokenLossBlockedOnTurn !== g.nemesis.nemesisTurnNumber)
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No Power in play can lose a Power token',
          'log.extraC.noPowerCanLoseToken'))
        continue
      }
      const options = candidates.map(card => ({
        id: card.instanceId ?? `${card.cardId}:${card.placedAt}`,
        label: `${getCard(card.cardId).name} (${card.powerTokens} Power token${card.powerTokens === 1 ? '' : 's'})`,
        labelKey: 'engine.target.powerCount', labelParams: { card: card.cardId, count: card.powerTokens! },
        cardId: card.cardId,
        effects: [{
          kind: 'remove_nemesis_power_token_from_card_instance' as const,
          instanceId: card.instanceId ?? `${card.cardId}:${card.placedAt}`,
        }],
      }))
      if (options.length === 1) addRemainingEffects(resolution, options[0]!.effects)
      else addRemainingEffects(resolution, [{
        kind: 'choose_one', prompt: 'Choose a Power to lose 1 Power token',
        promptKey: 'engine.target.removePower', options,
      }])
      continue
    }

    if (effect.kind === 'remove_nemesis_power_token_from_card_instance') {
      const card = g.nemesis.playArea.find(candidate =>
        candidate.cardType === 'power' &&
        (candidate.instanceId ?? `${candidate.cardId}:${candidate.placedAt}`) === effect.instanceId,
      )
      if (!card || (card.powerTokens ?? 0) <= 0) {
        messages.push(logMessage(g, 'The selected Power can no longer lose a Power token',
          'log.extraC.selectedPowerCannotLoseToken'))
        continue
      }
      if (!effect.ignoreTurnProtection && card.powerTokenLossBlockedOnTurn === g.nemesis.nemesisTurnNumber) {
        messages.push(logMessage(g, `${getCard(card.cardId).name} cannot lose another Power token this turn`,
          'log.extraC.powerTokenLossBlocked', { targetCardId: card.cardId }))
        continue
      }
      card.powerTokens = Math.max(0, (card.powerTokens ?? 0) - 1)
      if (effect.protectAfterRemoval) card.powerTokenLossBlockedOnTurn = g.nemesis.nemesisTurnNumber
      messages.push(logMessage(g, `${getCard(card.cardId).name} loses 1 Power token (${card.powerTokens} remaining)`,
        'log.nemesisEffect.powerTokenLost', { targetCardId: card.cardId, remaining: card.powerTokens }))
      if (card.powerTokens === 0) {
        const previousNemesisContext = restoreCurrentNemesisCard()
        const previousEffectContext = restoreCurrentEffectContext()
        const afterPowerTokenRemoved = activeNemesisRules(g)?.afterPowerTokenRemoved?.(g, card) ?? []
        if (g.nemesisResolution) {
          g.nemesisResolution.activeCardInstanceId = effect.instanceId
          g.nemesisResolution.activeCardId = card.cardId
          g.nemesisResolution.activeTrigger = 'power_resolved'
          g.nemesisResolution.activeCardPendingDiscard = true
        }
        resolution.sourcePlayerId = undefined
        resolution.sourceCardOwnerId = undefined
        resolution.sourceCardId = card.cardId
        resolution.effectPlayerId = undefined
        resolution.pendingSpellCast = undefined
        addRemainingEffects(resolution, [
          ...nemesisEffectsFor(getCard(card.cardId) as NemesisCardDef, 'power_resolved'),
          { kind: 'finish_active_nemesis_card' },
          ...afterPowerTokenRemoved,
          previousNemesisContext,
          previousEffectContext,
        ])
      }
      continue
    }

    if (effect.kind === 'finish_active_nemesis_card') {
      if (g.nemesisResolution) discardCompletedNemesisCard(g, g.nemesisResolution)
      continue
    }

    if (effect.kind === 'play_set_aside_nemesis_card') {
      const setAside = g.nemesis.setAsideCards ??= []
      const setAsideIndex = setAside.findIndex(card => card.cardId === effect.cardId)
      if (setAsideIndex < 0) {
        messages.push(logMessage(g, `${getCard(effect.cardId).name} is not set aside`,
          'log.extraC.setAsideCardMissing', { targetCardId: effect.cardId }))
        continue
      }
      const card = setAside.splice(setAsideIndex, 1)[0]!
      const definition = getCard(effect.cardId) as NemesisCardDef
      const instanceId = card.instanceId ?? `${card.cardId}:${card.placedAt}`
      const previousNemesisContext = restoreCurrentNemesisCard()
      const previousEffectContext = restoreCurrentEffectContext()
      createNemesisCardInPlay(effect.cardId, instanceId, definition, false, {
        zoneId: 'nemesis:set_aside',
        zone: 'nemesis_set_aside',
        ownerId: 'nemesis',
        index: setAsideIndex,
      })
      if (g.nemesisResolution) {
        g.nemesisResolution.activeCardInstanceId = instanceId
        g.nemesisResolution.activeCardId = effect.cardId
        g.nemesisResolution.activeTrigger = 'immediately'
        g.nemesisResolution.activeCardPendingDiscard = definition.type === 'attack'
      }
      resolution.sourcePlayerId = undefined
      resolution.sourceCardOwnerId = undefined
      resolution.sourceCardId = effect.cardId
      resolution.effectPlayerId = undefined
      resolution.pendingSpellCast = undefined
      addRemainingEffects(resolution, [
        ...nemesisEffectsFor(definition, 'immediately'),
        ...(definition.type === 'attack' ? [{ kind: 'finish_active_nemesis_card' as const }] : []),
        previousNemesisContext,
        previousEffectContext,
      ])
      messages.push(logMessage(g, `Returned ${definition.name} from beside the mat to play`,
        'log.extraC.setAsideCardReturned', { targetCardId: effect.cardId }))
      continue
    }

    if (effect.kind === 'place_sub_board_token') {
      const subBoard = activeNemesisRules(g)?.subBoard
      if (!subBoard || subBoard.id === '') {
        messages.push(logMessage(g, 'That sub-board space cannot receive a token',
          'log.extraC.subBoardSpaceCannotReceiveToken'))
        continue
      }
      const placedAmount = effect.amount === undefined
        ? 1
        : Math.max(0, Math.floor(amountValue(g, currentPlayerId, effect.amount, resolution.sourceCardId, resolution)))
      const maxLife = activeNemesisRules(g)?.subBoardTokenMaxLife?.(g, effect.tokenId) ?? 0
      const overflow = effect.overflow ?? []
      const followUps: CardEffect[] = []
      for (let index = 0; index < placedAmount; index++) {
        let regionId: string | undefined
        if (effect.regionId === 'next_available') {
          regionId = nextAvailableSubBoardRegion(g, effect.tokenId, subBoard.tokenRoute?.(effect.tokenId))
          if (!regionId) {
            followUps.push(...overflow.map(candidate => ({ ...candidate })))
            continue
          }
        } else {
          regionId = effect.regionId
          if (getSubBoardTokens(g).some(token => token.tokenId === effect.tokenId && token.regionId === regionId)) {
            messages.push(logMessage(g, 'That sub-board space is already occupied',
              'log.extraC.subBoardSpaceOccupied'))
            break
          }
        }
        if (subBoard.canPlaceToken && !subBoard.canPlaceToken(g,
          resolution.sourcePlayerId ?? resolution.effectPlayerId ?? currentPlayerId,
          effect.tokenId, regionId)) {
          messages.push(logMessage(g, 'That sub-board space cannot receive a token',
            'log.extraC.subBoardSpaceCannotReceiveToken'))
          continue
        }
        addSubBoardToken(g, effect.tokenId, regionId, placedAmount === 1 ? effect.instanceId : undefined, maxLife)
        syncSubBoardTokenLife(g, tokenId => activeNemesisRules(g)?.subBoardTokenMaxLife?.(g, tokenId))
        messages.push(logMessage(g, `Placed a token on ${regionId}`,
          'log.nemesisEffect.subBoardTokenPlaced', { region: regionId }))
        followUps.push(
          ...(subBoard.afterTokenPlaced?.(g, effect.tokenId, regionId) ?? []),
          ...(subBoard.effectsForRegion?.(g, effect.tokenId, regionId) ?? []),
        )
      }
      if (followUps.length > 0) addRemainingEffects(resolution, followUps)
      continue
    }

    if (effect.kind === 'move_sub_board_token') {
      const moved = moveSubBoardToken(g, effect.tokenId, effect.regionId, effect.instanceId)
      if (moved) messages.push(logMessage(g, `Moved ${effect.tokenId} token to ${effect.regionId}`,
        'log.nemesisEffect.subBoardTokenMoved', { token: effect.tokenId, region: effect.regionId }))
      else messages.push(logMessage(g, `No ${effect.tokenId} token is available to move`,
        'log.extraC.subBoardTokenUnavailableToMove', { token: effect.tokenId }))
      continue
    }

    if (effect.kind === 'advance_sub_board_token') {
      const subBoard = activeNemesisRules(g)?.subBoard
      const route = subBoard?.tokenRoute?.(effect.tokenId)
      const token = [...getSubBoardTokens(g)].reverse().find(candidate => candidate.tokenId === effect.tokenId)
      const currentIndex = token && route ? route.indexOf(token.regionId) : -1
      const wraps = !!route && currentIndex >= route.length - 1
      if (!token || !route || currentIndex < 0 || (wraps && !subBoard?.cycleRoute)) {
        messages.push(logMessage(g, `The ${effect.tokenId} token cannot advance on this route`,
          'log.extraC.subBoardTokenCannotAdvance', { token: effect.tokenId }))
        continue
      }
      const nextRegionId = wraps ? route[0]! : route[currentIndex + 1]!
      moveSubBoardToken(g, effect.tokenId, nextRegionId, token.instanceId)
      messages.push(logMessage(g, `Advanced ${effect.tokenId} token to ${nextRegionId}`,
        'log.nemesisEffect.subBoardTokenAdvanced', { token: effect.tokenId, region: nextRegionId }))
      addRemainingEffects(resolution, [
        ...(subBoard?.effectsForRegion?.(g, effect.tokenId, nextRegionId) ?? []),
        ...(subBoard?.returnToStartAtRouteEnd && currentIndex + 1 === route.length - 1 && route[0]
          ? [{ kind: 'move_sub_board_token' as const, tokenId: effect.tokenId, regionId: route[0], instanceId: token.instanceId }]
          : []),
      ])
      continue
    }

    if (effect.kind === 'resolve_sub_board_space') {
      const subBoard = activeNemesisRules(g)?.subBoard
      const regionId = effect.regionId ?? [...getSubBoardTokens(g)].reverse()
        .find(token => token.tokenId === effect.tokenId)?.regionId
      if (regionId) addRemainingEffects(resolution, subBoard?.effectsForRegion?.(g, effect.tokenId, regionId) ?? [])
      continue
    }

    if (effect.kind === 'remove_sub_board_tokens') {
      if (!effect.preserveRemovedCount) resolution.lastRemovedSubBoardTokenCount = 0
      const candidates = getSubBoardTokens(g).filter(token => token.tokenId === effect.tokenId &&
        (!effect.regionIds || effect.regionIds.includes(token.regionId)))
      if (effect.amount === 'all') {
        for (const candidate of [...candidates]) removeSubBoardToken(g, candidate.instanceId)
        if (candidates.length > 0) {
          resolution.lastRemovedSubBoardTokenCount =
            (resolution.lastRemovedSubBoardTokenCount ?? 0) + candidates.length
          messages.push(logMessage(g, `Removed ${candidates.length} ${effect.tokenId} token(s)`,
            'log.nemesisEffect.subBoardTokensRemoved', { count: candidates.length, token: effect.tokenId }))
        }
        continue
      }
      if (effect.amount === 'half_rounded_up') {
        const count = Math.ceil(candidates.length / 2)
        if (count === 0) continue
        const regionOrder = (regionId: string): [string, number] => {
          const match = /^(.*?)(\d+)$/.exec(regionId)
          return match ? [match[1]!, Number(match[2])] : [regionId, 0]
        }
        const ordered = [...candidates].sort((left, right) => {
          const [leftPrefix, leftNumber] = regionOrder(left.regionId)
          const [rightPrefix, rightNumber] = regionOrder(right.regionId)
          return rightPrefix.localeCompare(leftPrefix) || rightNumber - leftNumber
        })
        for (const candidate of ordered.slice(0, count)) removeSubBoardToken(g, candidate.instanceId)
        resolution.lastRemovedSubBoardTokenCount =
          (resolution.lastRemovedSubBoardTokenCount ?? 0) + count
        messages.push(logMessage(g, `Removed ${count} ${effect.tokenId} token(s)`,
          'log.nemesisEffect.subBoardTokensRemoved', { count, token: effect.tokenId }))
        continue
      }
      const remaining = Math.max(0, Math.floor(effect.amount))
      if (remaining === 0 || candidates.length === 0) {
        if (remaining > 0) messages.push(logMessage(g, `No ${effect.tokenId} tokens are available to remove`,
          'log.extraC.subBoardTokenUnavailableToRemove', { token: effect.tokenId }))
        continue
      }
      const nextRemoval: CardEffect[] = remaining > 1
        ? [{ ...effect, amount: remaining - 1, preserveRemovedCount: true }]
        : []
      const selectableTokens = effect.selectByRegion
        ? [...new Map(candidates.map(candidate => [candidate.regionId, candidate])).values()]
        : candidates
      const options = selectableTokens.map(candidate => ({
        id: effect.selectByRegion ? candidate.regionId : candidate.instanceId,
        label: effect.selectByRegion ? `Armor Chart ${candidate.regionId}` : `Remove token from ${candidate.regionId}`,
        ...(effect.selectByRegion ? { regionId: candidate.regionId } : {}),
        effects: [
          { kind: 'remove_sub_board_token_instance' as const, instanceId: candidate.instanceId },
          ...nextRemoval,
        ],
      }))
      if (options.length === 1) addRemainingEffects(resolution, options[0]!.effects)
      else {
        const prompt = effect.selectByRegion
          ? `Choose an Armor Chart space to remove a ${effect.tokenId} token from`
          : `Choose a ${effect.tokenId} token to remove`
        const choiceEffect: CardEffect = {
          kind: 'choose_one',
          prompt,
          options,
          ...(effect.selectByRegion ? { layout: 'sub-board-region-choice' as const } : {}),
        }
        const decision = createDecision(g,
          prompt,
          'choose_one',
          {
            options: options.map(({ id, label, regionId }, index) => ({
              id, label, regionId,
              labelKey: effect.selectByRegion ? 'engine.target.armorSpace' : 'engine.target.removeFrom',
              labelParams: { region: selectableTokens[index]!.regionId },
            })),
            ...(effect.selectByRegion ? { layout: 'sub-board-region-choice' } : {}),
          },
          resolution.sourceCardId,
          { key: effect.selectByRegion ? 'engine.target.armor' : 'engine.target.removeToken', params: { token: effect.tokenId } },
        )
        messages.push(...pauseEffect(g, resolution, choiceEffect, decision))
        return messages
      }
      continue
    }

    if (effect.kind === 'remove_sub_board_token_instance') {
      const removed = removeSubBoardToken(g, effect.instanceId)
      if (removed) {
        resolution.lastRemovedSubBoardTokenCount = (resolution.lastRemovedSubBoardTokenCount ?? 0) + 1
        messages.push(logMessage(g, `Removed ${removed.tokenId} token from ${removed.regionId}`,
          'log.nemesisEffect.subBoardTokenRemoved', { token: removed.tokenId, region: removed.regionId }))
      }
      continue
    }

    if (effect.kind === 'heal_sub_board_tokens') {
      const rules = activeNemesisRules(g)
      const tokens = getSubBoardTokens(g).filter(token =>
        token.tokenId === effect.tokenId && token.lifeTokens !== undefined)
      let healed = 0
      for (const token of tokens) {
        const maxLife = rules?.subBoardTokenMaxLife?.(g, token.tokenId) ?? token.maxLifeTokens ?? token.lifeTokens ?? 0
        if (maxLife > 0) token.maxLifeTokens = maxLife
        const before = Math.max(0, token.lifeTokens ?? 0)
        const cap = maxLife > 0 ? maxLife : before
        const healedTo = effect.amount === 'full'
          ? cap
          : Math.min(cap, before + Math.max(0, Math.floor(effect.amount)))
        if (healedTo > before) {
          token.lifeTokens = healedTo
          healed += healedTo - before
          recordHealthChange(g, { kind: 'healing', targetId: `sub-board:${token.instanceId}`, amount: healedTo - before })
        }
      }
      messages.push(logMessage(g, `Healed ${healed} ${effect.tokenId} token life`,
        'log.nemesisEffect.subBoardTokensHealed', { count: healed, token: effect.tokenId }))
      continue
    }


    if (effect.kind === 'resolve_player_damage_to_target') {
      const target = effect.target
      const actorId = resolution.sourcePlayerId ?? resolution.effectPlayerId
      const distribution = activeNemesisRules(g)?.subBoardTokenDamageDistribution
      if (distribution && !effect.skipSpread && target.kind === 'sub_board_token' &&
        target.tokenId === distribution.tokenId &&
        actorId && resolution.spreadTokenDamageTargetId !== target.id) {
        const token = getSubBoardTokens(g).find(candidate => candidate.instanceId === target.instanceId)
        const matchingTokens = getSubBoardTokens(g).filter(candidate =>
          candidate.tokenId === distribution.tokenId && (candidate.lifeTokens ?? 0) > 0)
        if (token && (token.lifeTokens ?? 0) > 0 && effect.amount >= 2 && matchingTokens.length >= 2) {
          resolution.spreadTokenDamageTargetId = target.id
          addRemainingEffects(resolution, [
            {
              kind: 'choose_optional',
              prompt: `Suffer ${distribution.cost} damage to distribute the damage among ${distribution.tokenId}s?`,
              promptKey: 'engine.queen.distributeHuskDamage.prompt',
              promptParams: { amount: effect.amount, cost: distribution.cost, token: distribution.tokenId },
              effects: [{
                kind: 'distribute_sub_board_token_damage',
                playerId: actorId,
                amount: effect.amount,
              }],
            },
            {
              kind: 'conditional',
              condition: { kind: 'last_optional_accepted' },
              effects: [],
              elseEffects: [{
                kind: 'resolve_player_damage_to_target',
                target,
                amount: effect.amount,
                skipSpread: true,
              }],
            },
          ])
          continue
        }
      }
      if (resolution.spreadTokenDamageTargetId === target.id) resolution.spreadTokenDamageTargetId = undefined
      messages.push(dealNemesisTargetDamage(g, resolution, target, effect.amount))
      continue
    }

    if (effect.kind === 'distribute_sub_board_token_damage') {
      const distribution = activeNemesisRules(g)?.subBoardTokenDamageDistribution
      if (!distribution) continue
      resolution.spreadTokenDamageTargetId = undefined
      const player = getPlayer(g, effect.playerId)
      const pendingBefore = resolution.remainingEffects.length
      messages.push(sufferPlayerDamageWithTriggers(g, player.id, distribution.cost, resolution))
      const triggeredCount = resolution.remainingEffects.length - pendingBefore
      const excess = Math.max(0, -player.hp)
      const death = checkPlayerDeath(g, player.id, true)
      if (death) {
        messages.push(death)
        queuePlayerExhaustion(resolution, player.id, excess)
      }
      const gameOver = checkGameOver(g)
      if (gameOver) {
        messages.push(gameOver)
        resolution.remainingEffects = []
        continue
      }
      // Suffer-damage triggers and any lethal exhaustion resolve before the distribution continues.
      resolution.remainingEffects.splice(triggeredCount + (death ? 1 : 0), 0, {
        kind: 'deal_damage_divided',
        amount: effect.amount,
        target: 'sub_board_token',
        skipSpellDamageBonus: true,
        suppressSubBoardSpread: true,
      })
      continue
    }

    if (effect.kind === 'move_cast_spell_to_nemesis_specific_deck') {
      const pending = resolution.pendingSpellCast
      if (!pending?.instanceId) {
        messages.push(logMessage(g, 'The cast spell copy could not be identified',
          'log.extraC.vortexCastSpellUnidentified'))
        continue
      }
      const blocked = g.nemesis.playArea.some(card =>
        (getCard(card.cardId) as NemesisCardDef).blocksPlacementIntoSpecificDeck === true,
      )
      if (blocked) {
        messages.push(logMessage(g, 'The cast spell stays in its current zone because cards cannot enter the Vortex',
          'log.extraC.vortexCastSpellBlocked'))
        continue
      }
      const owner = getPlayer(g, pending.playerId)
      const sources = [
        getPlayerCardInstanceZone(g, owner.id, 'discard'),
        getPlayerCardInstanceZone(g, owner.id, 'hand'),
        ...owner.breaches.map(breach => getBreachCardInstanceZone(g, owner.id, breach.index)),
      ]
      const source = sources.find(zone => zone.instanceIds.includes(pending.instanceId!))
      if (!source) {
        messages.push(logMessage(g, 'The cast spell is no longer available to place into the Vortex',
          'log.extraC.vortexCastSpellUnavailable'))
        continue
      }
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const index = source.instanceIds.indexOf(pending.instanceId)
      moveCardBetweenZones(g, source, index, vortex, 0, 'effect', { reveal: true })
      messages.push(logMessage(g, `Placed ${getCard(pending.cardId).name} into the Vortex`,
        'log.nemesisEffect.vortexCastSpellPlaced', { targetCardId: pending.cardId }))
      continue
    }

    if (effect.kind === 'gain_nemesis_counter' || effect.kind === 'lose_nemesis_counter') {
      const amount = Math.max(0, effect.amount)
      const before = g.nemesis.counters[effect.counter] ?? 0
      const after = effect.kind === 'gain_nemesis_counter'
        ? before + amount
        : Math.max(0, before - amount)
      g.nemesis.counters[effect.counter] = after
      messages.push(logMessage(g, `${g.nemesis.name} ${effect.kind === 'gain_nemesis_counter' ? 'gains' : 'loses'} ${Math.abs(after - before)} ${effect.counter} (${after})`,
        effect.kind === 'gain_nemesis_counter' ? 'log.nemesisEffect.counterGain' : 'log.nemesisEffect.counterLose',
        { nemesisType: g.nemesis.type, amount: Math.abs(after - before), counter: effect.counter, total: after }))
      continue
    }

    if (effect.kind === 'exile_market_card_from_most_expensive_pile') {
      const candidates = marketPileChoices(g).filter(candidate => candidate.remaining > 0)
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No supply card is available to Exile',
          'log.extraC.noSupplyCardToExile'))
        continue
      }
      const highestCost = Math.max(...candidates.map(candidate => getCard(candidate.cardId).cost))
      const highestCostCandidates = candidates.filter(candidate => getCard(candidate.cardId).cost === highestCost)
      if (highestCostCandidates.length > 1) {
        const decision = createDecision(g, 'Choose a most expensive supply pile to Exile from',
          'select_market_pile', { candidates: highestCostCandidates, emphasis: 'required' }, resolution.sourceCardId,
          { key: 'engine.target.exile' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const choice = highestCostCandidates[0]!
      const pile = g.market.piles[choice.pileIndex]!
      pile.remaining--
      createCardInZone(g, getNemesisCardInstanceZone(g, 'strike_deck'), choice.cardId, 0, 'effect', true,
        { zoneId: `supply:${choice.pileIndex}`, zone: 'supply', ownerId: null, index: 0 })
      messages.push(logMessage(g, `Exiled ${choice.cardName} from the supply`,
        'log.nemesisEffect.exileSupply', { targetCardId: choice.cardId }))
      continue
    }

    if (effect.kind === 'summon_finality_from_specific_discard') {
      const finalityPile = getNemesisCardInstanceZone(g, 'strike_discard')
      if (finalityPile.cards.length === 0) {
        messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, 10))
        continue
      }
      const removed = removeCardInstanceAt(g, finalityPile.cards, finalityPile.instanceIds, 0)
      if (!removed) continue
      const definition = getCard(removed.cardId) as NemesisCardDef
      const placedAt = (g.nemesis.cardInstanceCounter ?? 0) + 1
      g.nemesis.cardInstanceCounter = placedAt
      const lifeBonus = usesIncreasedDifficulty(g.nemesis.difficulty)
        ? definition.increasedDifficultyLifeBonus ?? 0
        : 0
      createCardInstance(g, removed.cardId, true, removed.instanceId)
      g.nemesis.playArea.push({
        cardId: removed.cardId,
        cardType: 'minion',
        placedAt,
        instanceId: removed.instanceId,
        enteredOnNemesisTurn: g.nemesis.nemesisTurnNumber,
        lifeTokens: (definition.life ?? 0) + lifeBonus,
      })
      recordCardMove(g, removed.instanceId, removed.cardId,
        { zoneId: finalityPile.zoneId, zone: finalityPile.zone, ownerId: finalityPile.ownerId, index: 0 },
        { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: g.nemesis.playArea.length - 1 },
        'effect')
      messages.push(logMessage(g, `Finality enters play with ${(definition.life ?? 0) + lifeBonus} life`,
        'log.nemesisEffect.finalityEntersPlay', { targetCardId: removed.cardId, life: (definition.life ?? 0) + lifeBonus }))
      continue
    }

    if (effect.kind === 'unleash') {
      if (effect.trackPlacedMinions) {
        resolution.trackPlacedMinions = true
        resolution.trackedPlacedMinionInstanceIds ??= []
      }
      const rules = activeNemesisRules(g)
      const dynamicEffects = rules?.unleashEffectsFor
      const configured = rules?.unleashEffects
      if (dynamicEffects) {
        const count = Math.max(0, effect.amount ?? 1)
        if (count > 0) {
          if (suppressedDynamicUnleashLogs > 0) {
            suppressedDynamicUnleashLogs--
          } else {
            logNemesisResult(rules?.unleashLog?.(g, count))
            if (count > 1) suppressedDynamicUnleashLogs = count - 1
          }
          addRemainingEffects(resolution, [
            ...dynamicEffects(g),
            ...(count > 1 ? [{ kind: 'unleash' as const, amount: count - 1 }] : []),
          ])
        }
      } else if (configured && configured.length > 0) {
        // An amount means the Nemesis performs its complete Unleash effect
        // that many times. Repeat the whole configured sequence so non-counter
        // effects (for example Prince of Gluttons' Devour) are not collapsed.
        const count = Math.max(0, effect.amount ?? 1)
        const expanded = Array.from({ length: count }, () => configured).flat()
        addRemainingEffects(resolution, expanded)
      } else {
        const counter = 'unleash'
        const amount = Math.max(0, effect.amount ?? 1)
        g.nemesis.counters[counter] = (g.nemesis.counters[counter] ?? 0) + amount
        messages.push(logMessage(g, `${g.nemesis.name} unleashes (${counter}: ${g.nemesis.counters[counter]})`,
          'log.nemesisEffect.unleash', { nemesisType: g.nemesis.type, counter, count: g.nemesis.counters[counter] }))
      }
      continue
    }

    if (effect.kind === 'exhaust_player') {
      const exhausted = getPlayer(g, effect.playerId)
      // The damage handler marks the Mage exhausted before queueing this
      // continuation. Keep the marker idempotent for loaded/older saves.
      exhausted.exhausted = true
      exhausted.hp = 0
      addRemainingEffects(resolution, [
        { kind: 'unleash', amount: 2 },
        {
          kind: 'destroy_exhausted_breach',
          playerId: effect.playerId,
          overflowDamage: Math.max(0, effect.overflowDamage),
        },
        {
          kind: 'finish_exhaustion',
          playerId: effect.playerId,
          overflowDamage: Math.max(0, effect.overflowDamage),
        },
      ])
      messages.push(logMessage(g, `${exhausted.mageType} exhaustion sequence: Nemesis unleashes twice`,
        'log.extraC.exhaustionSequenceUnleashTwice', { playerMageType: exhausted.mageType }))
      continue
    }

    if (effect.kind === 'destroy_exhausted_breach') {
      const candidates = getExhaustBreachChoices(g, effect.playerId)
      if (candidates.length === 0) {
        messages.push(logMessage(g, `${getPlayer(g, effect.playerId).mageType} has no Breach available to destroy`,
          'log.extraC.exhaustionNoBreachToDestroy', { playerMageType: getPlayer(g, effect.playerId).mageType }))
        continue
      }
      if (candidates.length > 1) {
        const decision = createDecision(g,
          'Choose a Breach to destroy for exhaustion',
          'select_exhaust_breach',
          { candidates },
          resolution.sourceCardId,
          { key: 'engine.target.exhaust' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      messages.push(destroyExhaustedBreach(g, candidates[0]!))
      continue
    }

    if (effect.kind === 'finish_exhaustion') {
      const exhausted = getPlayer(g, effect.playerId)
      exhausted.charge = 0
      messages.push(logMessage(g, `${exhausted.mageType} charge is reset to 0`,
        'log.effect.reset', { playerMageType: exhausted.mageType }))
      const overflow = Math.max(0, effect.overflowDamage)
      if (overflow > 0) {
        messages.push(dealDamage(
          g,
          { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' },
          overflow * 2,
        ))
      }
      const gameOver = checkGameOver(g)
      if (gameOver) {
        messages.push(gameOver)
        resolution.remainingEffects = []
      }
      continue
    }

    if (effect.kind === 'resolve_strike') {
      const strikeId = resolution.revealedStrikeCardId ?? drawStrikeCard(g)
      if (!strikeId) {
        messages.push(logMessage(g, 'No Strike card is available',
          'log.extraC.noStrikeCardAvailable'))
        continue
      }
      if (!resolution.revealedStrikeCardId) {
        resolution.revealedStrikeCardId = strikeId
        const decision = createDecision(g,
          `Strike card drawn: ${getCard(strikeId).name}`,
          'confirm_nemesis_draw',
          { cardId: strikeId, source: 'specific_deck' },
          resolution.sourceCardId,
          { key: 'engine.target.strike', params: { card: strikeId } },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      resolution.revealedStrikeCardId = undefined
      const strike = getCard(strikeId)
      messages.push(logMessage(g, `Resolve Strike: ${strike.name}`,
        'log.nemesisEffect.resolveStrike', { targetCardId: strikeId }))
      const nemesisDefinition = getNemesisDefinition(g.nemesis.definitionId)
      const strikeAfterResolve = nemesisDefinition
        ? (activeNemesisRules(g)?.strikeAfterResolve?.(g, nemesisDefinition, strikeId)
          ?? [{ kind: 'return_strike_card', cardId: strikeId } as CardEffect])
        : [{ kind: 'return_strike_card', cardId: strikeId } as CardEffect]
      const nextStrike: CardEffect[] = [
        ...(strike.effects?.flatMap(block => block.effects) ?? []),
        ...strikeAfterResolve,
      ]
      const remaining = Math.max(0, (effect.count ?? 1) - 1)
      if (remaining > 0) nextStrike.push({ kind: 'resolve_strike', count: remaining })
      addRemainingEffects(resolution, nextStrike)
      continue
    }

    if (effect.kind === 'return_strike_card') {
      returnStrikeCardToDeck(g, effect.cardId, resolution.revealedStrikeCardInstanceId)
      resolution.revealedStrikeCardId = undefined
      resolution.revealedStrikeCardInstanceId = undefined
      messages.push(logMessage(g, `Returned Strike ${getCard(effect.cardId).name} to the Strike deck`,
        'log.nemesisEffect.returnStrike', { targetCardId: effect.cardId }))
      continue
    }

    if (effect.kind === 'discard_current_nemesis_card') {
      const resolutionState = g.nemesisResolution
      const cardId = resolutionState?.drawnCardId
      if (!cardId || resolutionState.drawnCardProcessed) {
        messages.push(logMessage(g, 'No Nemesis card is waiting for a pre-resolution response',
          'log.extraC.noNemesisCardAwaitingResponse'))
        continue
      }
      resolutionState.drawnCardCancelled = true
      const instanceId = resolutionState.drawnCardInstanceId
        ?? createCardInstance(g, cardId, true).instanceId
      const discard = getNemesisCardInstanceZone(g, 'nemesis_discard')
      if (resolutionState.drawnCardSourceZone === 'nemesis_card_stack') {
        const parent = g.nemesis.playArea.find(card =>
          (card.instanceId ?? `${card.cardId}:${card.placedAt}`) === resolutionState.drawnCardSourceParentInstanceId,
        )
        const stack = parent ? getNemesisCardStackZone(g, parent) : undefined
        const index = stack?.instanceIds.indexOf(instanceId) ?? -1
        if (!stack || index < 0) {
          messages.push(logMessage(g, 'The revealed Nemesis card is no longer under its Prophecy',
            'log.extraC.revealedNemesisCardNotUnderProphecy'))
          continue
        }
        moveCardBetweenZones(g, stack, index, discard, 0, 'effect', { reveal: true })
      } else if (resolutionState.drawnCardSourceZone === 'strike_deck') {
        const deck = getNemesisCardInstanceZone(g, 'strike_deck')
        const index = deck.instanceIds.indexOf(instanceId)
        if (index < 0) {
          messages.push(logMessage(g, `The revealed ${specificDeckName(g)} card is no longer available`,
            'log.extraC.revealedSpecificDeckCardUnavailable', { deckOwner: g.nemesis.definitionId, deck: specificDeckName(g) }))
          continue
        }
        const definition = getCard(cardId) as NemesisCardDef
        if (definition.returnToSpecificDeckOnDiscard) {
          moveCardBetweenZones(g, deck, index, deck, deck.cards.length, 'return', { reveal: true })
          markCardInstanceRevealed(g, instanceId)
        } else {
          moveCardBetweenZones(g, deck, index, discard, 0, 'effect', { reveal: true })
        }
      } else {
        // A normal draw is temporarily represented by NemesisResolutionState,
        // so cancellation inserts it directly into the Nemesis discard pile.
        insertCardInstanceAt(g, g.nemesis.discard, g.nemesis.discardInstanceIds ??= [], {
          cardId, instanceId, revealed: true,
        }, 0, true)
      }
      if (resolutionState.drawnCardSourceZone) resolutionState.drawnCardProcessed = true
      messages.push(logMessage(g, `Discarded revealed Nemesis card: ${getCard(cardId).name}`,
        'log.extraC.revealedNemesisCardDiscarded', { targetCardId: cardId }))
      continue
    }

    if (effect.kind === 'gain_aether') {
      const amount = Math.max(0, effect.amount)
      p.bonusAether += amount
      messages.push(logMessage(g, `${p.mageType} gains ${amount} Aether`,
        'log.cards.aether', { playerMageType: p.mageType, amount }))
      continue
    }

    if (effect.kind === 'lose_unspent_aether') {
      const unspent = getUnspentAether(p)
      // Preserve Aether already spent this turn; only the remaining portion
      // is lost. Conditional pools retain their spent ledger so later cost
      // checks cannot make previously spent Aether available again.
      p.bonusAether = Math.min(p.bonusAether, p.regularAetherSpent)
      for (const [condition, earned] of Object.entries(p.conditionalAetherEarned ?? {})) {
        p.conditionalAetherEarned[condition] = Math.min(earned, p.condAetherSpent?.[condition] ?? 0)
      }
      p.aetherTokens = 0
      messages.push(logMessage(g, `${p.mageType} loses ${unspent} unspent Aether`,
        'log.extraC.unspentAetherLost', { playerMageType: p.mageType, amount: unspent }))
      continue
    }

    if (effect.kind === 'gain_knowledge') {
      const recipient = effect.target === 'breach_owner' && resolution.pendingSpellCast
        ? getPlayer(g, resolution.pendingSpellCast.playerId)
        : p
      ensurePlayerCollections(recipient)
      const amount = Math.max(0, effect.amount)
      recipient.knowledge = (recipient.knowledge ?? 0) + amount
      messages.push(logMessage(g, `${recipient.mageType} gains ${amount} Knowledge (${recipient.knowledge})`,
        'log.extraC.knowledgeGained', { playerMageType: recipient.mageType, amount, knowledge: recipient.knowledge ?? 0 }))
      continue
    }

    if (effect.kind === 'lose_knowledge') {
      ensurePlayerCollections(p)
      const amount = Math.min(Math.max(0, effect.amount), p.knowledge ?? 0)
      p.knowledge = (p.knowledge ?? 0) - amount
      messages.push(logMessage(g, `${p.mageType} loses ${amount} Knowledge (${p.knowledge})`,
        'log.extraC.knowledgeLost', { playerMageType: p.mageType, amount, knowledge: p.knowledge ?? 0 }))
      continue
    }

    if (effect.kind === 'gain_doom') {
      const doomOwner = getDoomOwner(g)
      if (!doomOwner) {
        messages.push(logMessage(g, 'No Mage tracks Doom',
          'log.extraC.noMageTracksDoom'))
        continue
      }
      ensurePlayerCollections(doomOwner)
      const amount = Math.max(0, Math.floor(effect.amount))
      const before = doomOwner.doomTokens ?? 0
      doomOwner.doomTokens = Math.min(5, before + amount)
      const gained = doomOwner.doomTokens - before
      messages.push(logMessage(g, `${doomOwner.mageType} gains ${gained} Doom (${doomOwner.doomTokens})`,
        'log.extraC.doomGained', { playerMageType: doomOwner.mageType, amount: gained, doom: doomOwner.doomTokens ?? 0 }))
      if (gained > 0 && doomOwner.doomTokens >= 5) {
        addRemainingEffects(resolution, [
          { kind: 'deal_damage_to_each_enemy', amount: 10 },
          { kind: 'deal_player_damage', amount: 10, target: 'doom_owner' },
          { kind: 'lose_doom', amount: 'all' },
        ])
      }
      continue
    }

    if (effect.kind === 'lose_doom') {
      const doomOwner = getDoomOwner(g)
      if (!doomOwner) {
        resolution.lastDoomLost = 0
        messages.push(logMessage(g, 'No Mage tracks Doom',
          'log.extraC.noMageTracksDoom'))
        continue
      }
      ensurePlayerCollections(doomOwner)
      const current = doomOwner.doomTokens ?? 0
      const amount = effect.amount === 'all'
        ? current
        : Math.min(current, Math.max(0, Math.floor(effect.amount)))
      doomOwner.doomTokens = current - amount
      resolution.lastDoomLost = amount
      messages.push(logMessage(g, `${doomOwner.mageType} loses ${amount} Doom (${doomOwner.doomTokens})`,
        'log.extraC.doomLost', { playerMageType: doomOwner.mageType, amount, doom: doomOwner.doomTokens ?? 0 }))
      continue
    }

    if (effect.kind === 'repeat_effect') {
      const count = Math.max(0, Math.floor(resolution.lastDoomLost ?? 0))
      const repeated = Array.from({ length: count }, () => effect.effects).flat()
      addRemainingEffects(resolution, repeated)
      continue
    }

    if (effect.kind === 'deal_damage_to_each_enemy') {
      const amount = Math.max(0, effect.amount)
      const minions = getDamageTargets(g, 'minion')
      for (const minion of minions) messages.push(dealDamage(g, minion, amount))
      const before = g.nemesis.hp
      damageNemesis(g, amount)
      messages.push(logMessage(g, `Nemesis takes ${before - g.nemesis.hp} damage (${g.nemesis.hp}/${g.nemesis.maxHp})`,
        'log.extraC.nemesisDamage', { nemesisType: g.nemesis.type, amount: before - g.nemesis.hp, hp: g.nemesis.hp, max: g.nemesis.maxHp }))
      continue
    }

    if (effect.kind === 'install_breach_upgrade') {
      const owner = effect.player === 'source' && resolution.sourcePlayerId
        ? getPlayer(g, resolution.sourcePlayerId)
        : p
      ensurePlayerCollections(owner)
      const breach = owner.breaches.find(item => item.index === effect.breachIndex)
      const candidates = (owner.specificDeck ?? []).flatMap((cardId, index) => {
        const card = getCard(cardId)
        if (card.type !== effect.cardType) return []
        return [{
          zone: 'specific_deck' as const,
          index,
          cardId,
          cardName: card.name,
          disabled: card.cost > (owner.knowledge ?? 0),
        }]
      })
      if (!breach || !isPresentBreach(breach) || candidates.length === 0 || candidates.every(choice => choice.disabled)) {
        messages.push(logMessage(g, 'No affordable Breach Upgrade is available to install',
          'log.extraC.noAffordableBreachUpgrade'))
        continue
      }
      const decision = createDecision(g,
        'Choose a Breach Upgrade to install',
        'select_cards',
        { source: 'specific_deck', candidates, min: 1, max: 1, ownerId: owner.id },
        resolution.sourceCardId,
        { key: 'engine.target.upgrade' },
      )
      messages.push(...pauseEffect(g, resolution,
        { kind: 'select_breach_upgrade_card', breachIndex: effect.breachIndex, ownerId: owner.id },
        decision,
      ))
      return messages
    }

    if (effect.kind === 'install_breach_upgrade_card') {
      const owner = getPlayer(g, effect.ownerId)
      ensurePlayerCollections(owner)
      const cardIndex = (owner.specificDeck ?? []).indexOf(effect.cardId)
      const card = getCard(effect.cardId)
      const breach = owner.breaches.find(item => item.index === effect.breachIndex)
      if (cardIndex < 0 || card.type !== 'breach_upgrade' || !breach || !isPresentBreach(breach) ||
        (owner.knowledge ?? 0) < card.cost) {
        messages.push(logMessage(g, 'The selected Breach Upgrade is no longer available or affordable',
          'log.extraC.selectedBreachUpgradeUnavailableOrAffordable'))
        continue
      }
      owner.knowledge = (owner.knowledge ?? 0) - card.cost
      owner.specificDeckInstanceIds = ensureCardInstanceZone(g, owner.specificDeck!, owner.specificDeckInstanceIds)
      owner.specificDeck!.splice(cardIndex, 1)
      owner.specificDeckInstanceIds.splice(cardIndex, 1)
      breach.installedUpgrades ??= []
      breach.installedUpgrades.push(card.id)
      resolution.effectPlayerId = owner.id
      const actorPlayerId = resolution.sourcePlayerId ?? currentPlayerId
      const restoreContext = captureEffectContext(resolution)
      const installationEffects = matchingBlocks(card.id, owner.id, g,
        { kind: 'on_breach_upgrade_installed' }, undefined, owner.id, undefined, actorPlayerId)
        .flatMap(block => contextualizeCardEffectBlock(
          block, card.id, owner.id, actorPlayerId, restoreContext,
        ))
      if (installationEffects.length > 0) addRemainingEffects(resolution, installationEffects)
      messages.push(logMessage(g, `${owner.mageType} installs ${card.name} on Breach ${toRoman(breach.index)} for ${card.cost} Knowledge`,
        'log.extraC.breachUpgradeInstalled', { playerMageType: owner.mageType, targetCardId: effect.cardId, breach: toRoman(breach.index), cost: card.cost }))
      continue
    }

    if (effect.kind === 'increase_breach_prep_limit') {
      const breach = p.breaches.find(item => item.index === effect.breachIndex)
      if (!breach || !isPresentBreach(breach)) {
        messages.push(logMessage(g, `Breach ${toRoman(effect.breachIndex)} is unavailable for an upgrade`,
          'log.extraC.breachUnavailableForUpgrade', { breach: toRoman(effect.breachIndex) }))
        continue
      }
      breach.prepSpellLimitBonus = (breach.prepSpellLimitBonus ?? 0) + Math.max(0, effect.amount)
      messages.push(logMessage(g, `Breach ${toRoman(breach.index)} can hold ${1 + breach.prepSpellLimitBonus} spell(s)`,
        'log.extraC.breachPrepLimitIncreased', { breach: toRoman(breach.index), count: 1 + (breach.prepSpellLimitBonus ?? 0) }))
      continue
    }

    if (effect.kind === 'increase_breach_damage_bonus') {
      const breach = p.breaches.find(item => item.index === effect.breachIndex)
      if (!breach || !isPresentBreach(breach)) {
        messages.push(logMessage(g, `Breach ${toRoman(effect.breachIndex)} is unavailable for an upgrade`,
          'log.extraC.breachUnavailableForUpgrade', { breach: toRoman(effect.breachIndex) }))
        continue
      }
      breach.damageBonus += Math.max(0, effect.amount)
      messages.push(logMessage(g, `Breach ${toRoman(breach.index)} gains +${Math.max(0, effect.amount)} spell damage`,
        'log.extraC.breachDamageBonusIncreased', { breach: toRoman(breach.index), amount: Math.max(0, effect.amount) }))
      continue
    }

    if (effect.kind === 'gain_aether_token') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No eligible player can gain an Aether token',
          'log.extraC.noEligibleAetherTokenRecipient'))
        continue
      }
      const amount = Math.max(1, effect.amount ?? 1)
      if (targets.length > 1) {
        const decision = createDecision(g,
          amount === 1 ? 'Choose a player to gain an Aether token' : `Choose a player to gain ${amount} Aether tokens`,
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.target.aether', params: { count: amount } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]!.playerId)
      ensurePlayerCollections(target)
      target.aetherTokens = (target.aetherTokens ?? 0) + amount
      messages.push(logMessage(g, `${target.mageType} gains ${amount} Aether token${amount === 1 ? '' : 's'}`,
        'log.cards.aetherToken', { playerMageType: target.mageType, amount }))
      continue
    }

    if (effect.kind === 'return_trinket_to_deck') {
      const owner = getPlayer(g, resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const cardId = resolution.sourceCardId
      const playedIndex = cardId ? owner.playedThisTurn.lastIndexOf(cardId) : -1
      if (!cardId || playedIndex < 0 || !getCard(cardId).mechanics?.includes('trinket')) {
        messages.push(logMessage(g, 'The played Trinket is no longer available to return',
          'log.extraC.playedTrinketUnavailableToReturn'))
        continue
      }
      const played = getPlayerCardInstanceZone(g, owner.id, 'played_this_turn')
      const trinketDeck = getNemesisCardInstanceZone(g, 'trinket_deck')
      const returnedInstanceId = played.instanceIds[playedIndex]
      if (returnedInstanceId) {
        const ownedIndex = owner.trinketInstanceIds?.indexOf(returnedInstanceId) ?? -1
        if (ownedIndex >= 0) owner.trinketInstanceIds!.splice(ownedIndex, 1)
      }
      moveCardBetweenZones(g, played, playedIndex, trinketDeck, trinketDeck.cards.length, 'return')
      messages.push(logMessage(g, `Returned ${getCard(cardId).name} to the bottom of the Trinket deck`,
        'log.extraC.trinketReturnedToDeck', { targetCardId: cardId }))
      continue
    }

    if (effect.kind === 'gain_pulse_token' || effect.kind === 'lose_pulse_token') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      const action = effect.kind === 'gain_pulse_token' ? 'gain' : 'lose'
      if (targets.length === 0) {
        messages.push(logMessage(g, `No eligible player can ${action} Pulse tokens`,
          'log.extraC.noEligiblePulseTarget', { action }))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g,
          `Choose a player to ${action} Pulse tokens`,
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: effect.kind === 'gain_pulse_token' ? 'engine.target.gainPulse' : 'engine.target.losePulse' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]!.playerId)
      const amount = effect.kind === 'gain_pulse_token'
        ? Math.max(0, Math.floor(effect.amount ?? 1))
        : Math.floor(amountValue(g, currentPlayerId, effect.amount, resolution.sourceCardId, resolution))
      if (effect.kind === 'gain_pulse_token') {
        const gained = gainPulseTokens(target, amount)
        messages.push(logMessage(g, gained > 0
          ? `${target.mageType} gains ${gained} Pulse token${gained === 1 ? '' : 's'} (${target.pulseTokens}/${MAX_PULSE_TOKENS})`
          : `${target.mageType} cannot gain more Pulse tokens (${MAX_PULSE_TOKENS}/${MAX_PULSE_TOKENS})`,
          gained > 0 ? 'log.extraC.pulseGained' : 'log.extraC.pulseGainCapped',
          { playerMageType: target.mageType, amount: gained, tokens: target.pulseTokens ?? 0, max: MAX_PULSE_TOKENS }))
      } else {
        const lost = losePulseTokens(target, amount)
        messages.push(logMessage(g, lost > 0
          ? `${target.mageType} loses ${lost} Pulse token${lost === 1 ? '' : 's'} (${target.pulseTokens}/${MAX_PULSE_TOKENS})`
          : `${target.mageType} does not have enough Pulse tokens`,
          lost > 0 ? 'log.extraC.pulseLost' : 'log.extraC.pulseInsufficient',
          { playerMageType: target.mageType, amount: lost, tokens: target.pulseTokens ?? 0, max: MAX_PULSE_TOKENS }))
      }
      continue
    }

    if (effect.kind === 'gain_charge') {
      const amount = Math.max(0, effect.amount)
      const targets = effect.target === 'breach_owner' && resolution.pendingSpellCast
        ? [getPlayer(g, resolution.pendingSpellCast.playerId)]
        : effect.target === 'self'
          ? [p]
          : effect.target === 'any_player'
            ? g.players
          : effect.target === 'each_ally'
            ? getEffectPlayerTargets(g, resolution, currentPlayerId, 'ally')
              .map(target => getPlayer(g, target.playerId))
              .filter(target => conditionMatches(g, target.id, effect.condition, resolution))
          : effect.target === 'ally'
            ? getSelectedPlayerTargets(g, resolution.sourcePlayerId ?? currentPlayerId, 'ally').map(target => getPlayer(g, target.playerId))
            : g.players.filter(player => isAlly(g, resolution.sourcePlayerId ?? currentPlayerId, player.id))
      if (effect.target === 'ally' && targets.length > 1) {
        const decision = createDecision(g, 'Choose an ally to gain charge', 'select_player_target',
          { targets: targets.map(target => ({ kind: 'player' as const, playerId: target.id })) }, resolution.sourceCardId,
          { key: 'engine.target.allyCharge' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      if (effect.target === 'any_player' && targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to gain charge', 'select_player_target',
          { targets: targets.map(target => ({ kind: 'player' as const, playerId: target.id })) }, resolution.sourceCardId,
          { key: 'engine.target.charge' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      if (effect.target === 'ally' && effect.continueAsTarget && targets.length === 1) {
        resolution.effectPlayerId = targets[0]!.id
      }
      let remaining = amount
      for (const target of targets) {
        const gained = gainPlayerCharge(g, target, remaining)
        remaining -= gained
        if (gained > 0) {
          messages.push(chargeLog(g, target, gained))
        }
        if (remaining === 0) break
      }
      if (remaining > 0) messages.push(logMessage(g, `${remaining} charge cannot be gained`,
        'log.effect.capped', { amount: remaining }))
      continue
    }

    if (effect.kind === 'allocate_charge') {
      const total = Math.max(0, Math.floor(effect.amount))
      const sourceId = resolution.sourcePlayerId ?? currentPlayerId
      if (g.players.length === 1) {
        // True solo keeps the existing ally rule: the sole Mage is their own ally
        // and receives the charge automatically up to their threshold.
        const targets = g.players.filter(player => isAlly(g, sourceId, player.id))
        let remaining = total
        for (const target of targets) {
          const gained = gainPlayerCharge(g, target, remaining)
          remaining -= gained
          if (gained > 0) messages.push(chargeLog(g, target, gained))
          if (remaining === 0) break
        }
        if (remaining > 0) messages.push(logMessage(g, `${remaining} charge cannot be gained`,
          'log.effect.capped', { amount: remaining }))
        continue
      }
      let allocated = Math.min(total, Math.max(0, Math.floor(effect.allocated ?? 0)))
      if (effect.recipientId) {
        const recipient = g.players.find(player => player.id === effect.recipientId)
        if (!recipient || !isAlly(g, sourceId, recipient.id) ||
          allocated >= total || recipient.charge >= recipient.chargeThreshold) {
          messages.push(logMessage(g, 'Invalid collective charge allocation choice',
            'log.decisionError.invalidChoice'))
          continue
        }
        const gained = gainPlayerCharge(g, recipient, 1)
        if (gained > 0) {
          allocated += gained
          messages.push(chargeLog(g, recipient, gained))
        }
      }
      const remaining = total - allocated
      const eligibleAllies = g.players.filter(player =>
        isAlly(g, sourceId, player.id) && player.charge < player.chargeThreshold)
      if (remaining <= 0 || eligibleAllies.length === 0) continue
      const prompt = `Allocate up to ${total} charge among allies (${allocated}/${total} allocated)`
      const promptKey = 'engine.xaxos.metaphysicalLink.prompt'
      const promptParams = { allocated, remaining, total }
      const options: CardEffectOption[] = [
        ...eligibleAllies.map(ally => ({
          id: `charge:${ally.id}`,
          label: `Give 1 charge to ${ally.mageType}`,
          labelKey: 'engine.xaxos.metaphysicalLink.giveCharge',
          labelParams: { mage: ally.mageType, allocated, remaining, total },
          effects: [{
            kind: 'allocate_charge' as const, amount: total, allocated, recipientId: ally.id,
          }],
        })),
        {
          id: 'finish',
          label: allocated === 0
            ? `Finish without allocating charge (0/${total})`
            : `Finish allocating charge (${allocated}/${total})`,
          labelKey: 'engine.xaxos.metaphysicalLink.finish',
          labelParams: { allocated, remaining, total },
          effects: [],
        },
      ]
      const allocationChoice: CardEffect = {
        kind: 'choose_one',
        prompt,
        promptKey,
        promptParams,
        options,
      }
      const decision = createDecision(g, prompt, 'choose_one', {
        ownerId: sourceId,
        options: options.map(option => ({
          id: option.id,
          label: option.label,
          labelKey: option.labelKey,
          labelParams: option.labelParams,
        })),
      }, resolution.sourceCardId, { key: promptKey, params: promptParams })
      messages.push(...pauseEffect(g, resolution, allocationChoice, decision))
      return messages
    }

    if (effect.kind === 'prevent_damage_this_turn') {
      g.damagePrevention = true
      messages.push(logMessage(g, 'Players and Gravehold are protected from damage this turn',
        'log.extraC.damagePreventedThisTurn'))
      continue
    }

    if (effect.kind === 'lose_all_charge') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target, effect.selection)
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to lose all charge',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.target.loseAll' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]?.playerId ?? currentPlayerId)
      const lost = target.charge
      target.charge = 0
      messages.push(logMessage(g, `${target.mageType} loses ${lost} charge`,
        'log.effect.lost', { playerMageType: target.mageType, amount: lost }))
      continue
    }

    if (effect.kind === 'return_last_discarded_minion') {
      const index = g.nemesis.discard.findIndex(cardId => getCard(cardId).type === 'minion')
      if (index < 0) {
        messages.push(logMessage(g, 'No discarded Minion is available to return',
          'log.extraC.noDiscardedMinionToReturn'))
        continue
      }
      const removed = removeCardInstanceAt(g, g.nemesis.discard, g.nemesis.discardInstanceIds ??= [], index)
      if (!removed) continue
      const cardId = removed.cardId
      const definition = getCard(cardId) as NemesisCardDef
      const placedAt = (g.nemesis.cardInstanceCounter ?? 0) + 1
      g.nemesis.cardInstanceCounter = placedAt
      createCardInstance(g, cardId, true, removed.instanceId)
      const sourceIndex = index
      g.nemesis.playArea.push({
        cardId, cardType: 'minion', placedAt, instanceId: removed.instanceId,
        enteredOnNemesisTurn: g.nemesis.nemesisTurnNumber,
        lifeTokens: definition.life ?? 0,
        ...(definition.displayRow ? { displayRow: definition.displayRow } : {}),
        ...(definition.nemesisTokens != null ? { nemesisTokens: definition.nemesisTokens } : {}),
      })
      recordCardMove(g, removed.instanceId, cardId,
        { zoneId: 'nemesis:nemesis_discard', zone: 'nemesis_discard', ownerId: 'nemesis', index: sourceIndex },
        { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: g.nemesis.playArea.length - 1 },
        'return')
      messages.push(logMessage(g, `Returned Minion ${definition.name} to play`,
        'log.nemesisEffect.minionReturnsToPlay', { targetCardId: cardId }))
      continue
    }

    if (effect.kind === 'shuffle_nemesis_turn_order_cards') {
      const cards = g.turnOrderDiscard.filter(cardId => cardId === 'nemesis')
      if (cards.length === 0) {
        messages.push(logMessage(g, 'No Nemesis turn-order cards are in the discard pile',
          'log.extraC.noNemesisTurnOrderCardsInDiscard'))
        continue
      }
      g.turnOrderDiscard = g.turnOrderDiscard.filter(cardId => cardId !== 'nemesis')
      g.turnOrderDeck = shuffle([...g.turnOrderDeck, ...cards], gameRandom(g))
      messages.push(logMessage(g, `Shuffled ${cards.length} Nemesis turn-order card(s) into the deck`,
        'log.extraC.nemesisTurnOrderCardsShuffled', { count: cards.length }))
      continue
    }

    if (effect.kind === 'reveal_turn_order_deck') {
      // Treat this as a reveal of the next available Turn Order deck. If the
      // current round is exhausted, recycle and shuffle the discard first so
      // the player can arrange the complete next round.
      replenishTurnOrderDeckForReveal(g, 1)
      if (g.turnOrderDeck.length === 0) {
        messages.push(logMessage(g, 'Turn order deck is empty',
          'log.extraC.turnOrderDeckEmpty'))
        continue
      }
      const cards = g.turnOrderDeck.map((cardId, index) => ({ index, cardId }))
      const decision = createDecision(g,
        'Reveal the turn order deck and choose its order',
        'reorder_turn_order',
        { cards },
        resolution.sourceCardId,
        { key: 'engine.target.reorder' },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'shuffle_turn_order_card') {
      // "Their turn order card" refers to the player whose main phase is
      // currently resolving, not to the owner of a Treasure that granted the
      // action.  Effects such as Lash explicitly target any player instead.
      const cards = getPlayerTurnOrderCards(g)
        .filter(card => effect.target !== 'self' || card.cardId === currentPlayerId || card.cardId === 'wild')
      if (cards.length === 0) {
        messages.push(logMessage(g, 'No player turn order card is available in the discard pile',
          'log.extraC.noPlayerTurnOrderCardInDiscard'))
        continue
      }
      const decision = createDecision(g,
        'Choose a player turn order card to shuffle back into the deck',
        'select_turn_order_card',
        { cards },
        resolution.sourceCardId,
        { key: 'engine.target.shuffle' },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'reveal_turn_order_card') {
      replenishTurnOrderDeckForReveal(g, 1)
      const top = g.turnOrderDeck[0]
      if (!top) {
        messages.push(logMessage(g, 'Turn order deck is empty',
          'log.extraC.turnOrderDeckEmpty'))
        continue
      }
      const decision = effect.returnChoice
        ? createDecision(g, 'Place the revealed turn order card on top or bottom?',
          'choose_turn_order_position', { cardId: top }, resolution.sourceCardId,
          { key: 'engine.target.position' })
        : createDecision(g,
          `Reveal ${top === 'nemesis' ? 'Nemesis' : 'Player'} turn order card and continue?`,
          'confirm_turn_order_reveal',
          { cardId: top },
          resolution.sourceCardId,
          { key: top === 'nemesis' ? 'engine.target.revealNemesis' : 'engine.target.revealPlayer' },
        )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'place_revealed_turn_order_card') {
      const top = g.turnOrderDeck[0]
      if (!top) {
        messages.push(logMessage(g, 'The revealed turn order card is no longer available',
          'log.extraC.revealedTurnOrderCardUnavailable'))
        continue
      }
      const decision = createDecision(g, 'Place the revealed turn order card on top or bottom?',
        'choose_turn_order_position', { cardId: top }, resolution.sourceCardId,
        { key: 'engine.target.position' },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'gain_conditional_aether') {
      const amount = Math.max(0, effect.amount)
      const recipient = effect.target === 'source' && resolution.sourcePlayerId
        ? getPlayer(g, resolution.sourcePlayerId)
        : p
      ensurePlayerCollections(recipient)
      recipient.conditionalAetherEarned[effect.condition] =
        (recipient.conditionalAetherEarned[effect.condition] ?? 0) + amount
      messages.push(logMessage(g, `${recipient.mageType} gains ${amount} conditional Aether for ${effect.condition}`,
        'log.cards.conditionalAether', { playerMageType: recipient.mageType, amount, condition: effect.condition }))
      continue
    }

    if (effect.kind === 'gain_charge_per_hand_card') {
      const actor = getPlayer(g, resolution.sourcePlayerId ?? currentPlayerId)
      const allies = getEffectPlayerTargets(g, resolution, currentPlayerId, 'ally').map(target => getPlayer(g, target.playerId))
      let sourceGained = 0
      for (const ally of allies) {
        const amount = ally.hand.filter(cardId => getCard(cardId).cost >= effect.minCost).length
        sourceGained += amount
        const gained = gainPlayerCharge(g, ally, amount)
        if (gained > 0) messages.push(chargeLog(g, ally, gained))
      }
      const gainedBySource = gainPlayerCharge(g, actor, sourceGained)
      if (gainedBySource > 0) messages.push(chargeLog(g, actor, gainedBySource))
      continue
    }

    if (effect.kind === 'attach_relic') {
      const candidates: BreachChoice[] = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target)
        .flatMap(target => getPlayer(g, target.playerId).breaches
          .filter(breach => isPresentBreach(breach) && !breach.attachedRelic)
          .map(breach => ({
            playerId: target.playerId, breachIndex: breach.index,
            playerName: getPlayer(g, target.playerId).mageType,
            focusCost: breach.focusCost, focusCount: breach.focusCount, focusToOpen: breach.focusToOpen,
          })))
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No Breach without an attached relic is available',
          'log.extraD.noBreachWithoutRelic'))
        if (resolution.sourceCardInHandPendingPlay) {
          resolution.remainingEffects = []
          resolution.sourceCardInHandPendingPlay = false
        }
        continue
      }
      // Attachment is always an explicit board choice, even when only one
      // Breach is currently eligible. This keeps the target visible and lets
      // the player confirm the placement instead of silently auto-attaching.
      const decision = createDecision(g, 'Choose a Breach to attach this relic to', 'select_breach', { candidates, action: 'attach' }, resolution.sourceCardId,
        { key: 'engine.target.attach' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'draw_and_discard_cards') {
      if (!effect.resumeAfterDraw) {
        const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
        if (targets.length === 0) {
          messages.push(logMessage(g, 'No eligible ally is available', 'log.extraD.noEligibleAlly'))
          continue
        }
        if (targets.length > 1) {
          const decision = createDecision(g, 'Choose an ally to draw and discard cards', 'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.target.drawDiscard' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        const target = getPlayer(g, targets[0]!.playerId)
        resolution.effectPlayerId = target.id
        const resumedEffect: CardEffect = {
          ...effect, drawAmount: 0, target: 'self', resumeAfterDraw: true,
        }
        addRemainingEffects(resolution, [
          ...(effect.drawAmount > 0 ? [{
            kind: 'draw_cards_for_player' as const,
            playerId: target.id, remaining: effect.drawAmount, drawn: 0,
          }] : []),
          resumedEffect,
        ])
        continue
      }

      const target = getPlayer(g, resolution.effectPlayerId ?? currentPlayerId)
      const candidates = getCardChoices(g, target.id, 'hand').map(choice => ({
        ...choice, highlight: 'required' as const,
      }))
      const max = Math.min(Math.max(0, effect.discardAmount), candidates.length)
      if (max === 0) {
        messages.push(logMessage(g, `${target.mageType} has no card to discard`,
          'log.extraD.noCardToDiscard', { playerMageType: target.mageType }))
        continue
      }
      const decision = createDecision(g, `Choose ${max} card(s) from hand to discard`, 'select_cards', {
        source: 'hand', candidates, min: max, max,
      }, resolution.sourceCardId,
      { key: 'engine.prompt.chooseCardsFromHandToDiscard', params: { count: max } })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'resolve_recall') {
      const recallActorId = resolution.sourcePlayerId ?? currentPlayerId
      const candidates = availableRecallChoices(g, effect.ignoreOncePerTurn === true, recallActorId)
      if (candidates.length === 0 || effect.maxTimes <= 0) continue
      const decision = createDecision(g, 'Choose a Recall effect to resolve', 'select_collective_cards', { candidates, min: 0, max: 1 }, resolution.sourceCardId,
        { key: 'engine.target.recall' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'choose_token_amount') {
      const available = effect.token === 'pulse' ? Math.max(0, p.pulseTokens ?? 0) : 0
      const maxAmount = Math.min(available, Math.max(0, Math.floor(effect.maxAmount ?? available)))
      const minAmount = Math.min(maxAmount, Math.max(0, Math.floor(effect.minAmount ?? 0)))
      if (maxAmount === 0 && minAmount === 0) {
        resolution.lastChosenTokenAmount = 0
        addRemainingEffects(resolution, effect.effects)
        continue
      }
      const decision = createDecision(g, effect.prompt, 'choose_token_amount', {
        token: effect.token, minAmount, maxAmount, available, summary: effect.summary,
        layout: effect.layout,
      }, resolution.sourceCardId,
      effect.promptKey ? { key: effect.promptKey, params: effect.promptParams } : undefined)
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'deal_damage_divided') {
      const targets = getDamageTargets(g, effect.target, resolution.sourceCardId, { resolution, divided: true })
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No valid damage target', 'log.extraD.noValidDamageTarget'))
        continue
      }
      if (hasDeferredAdditionalDamage(effect) &&
        resolution.lastSelectedCardCount === undefined &&
        resolution.lastOptionalAccepted === undefined) {
        resolution.lastSelectedCardCount = 0
        resolution.lastSelectedCardCost = 0
        resolution.lastOptionalAccepted = false
        deferDamageUntilPrerequisitesResolve(effect)
        continue
      }
      const amount = Math.floor(damageEffectAmountValue(
        g, currentPlayerId, effect.amount, effect.additionalDamage, resolution.sourceCardId, resolution,
      ))
      // A divided-damage effect is one pool. Apply cast-wide damage modifiers
      // once before targets receive their individual points.
      const damagePool = Math.floor(effect.skipSpellDamageBonus ? amount : applySpellDamageBonus(resolution, amount))
      if (damagePool <= 0) continue
      if (targets.length === 1 && effect.target !== 'all_players') {
        addRemainingEffects(resolution, [{
          kind: 'resolve_player_damage_to_target',
          target: targets[0]!,
          amount: damagePool,
          skipSpread: effect.suppressSubBoardSpread === true,
        }])
        continue
      }
      const playerDamageAllocation = effect.target === 'all_players'
      const allocationMinimums = playerDamageAllocation
        ? {}
        : getDamageAllocationMinimums(g, effect.target, targets, resolution.sourceCardId, resolution)
      resolution.dividedDamageAllocation = {
        total: damagePool,
        remaining: playerDamageAllocation ? damagePool : 0,
        target: effect.target,
        amounts: playerDamageAllocation ? {} : automaticallyAllocateDamage(g, targets, damagePool, allocationMinimums),
        ...(effect.suppressSubBoardSpread ? { suppressSubBoardSpread: true } : {}),
      }
      const decision = createDecision(g,
        playerDamageAllocation
          ? `Allocate ${damagePool} damage among the players`
          : `Review the ${damagePool} assigned damage, then click the Spell again to resolve`,
        'allocate_divided_damage', { targets, total: damagePool }, resolution.sourceCardId,
        { key: playerDamageAllocation ? 'engine.prompt.allocateDamage' : 'engine.prompt.reviewDamage',
          params: { count: damagePool } })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'deal_damage') {
      // Some card texts ask for an optional choice before adding its value as
      // "additional damage". Defer this damage instance until that choice has
      // resolved so the base and bonus remain one event (and one target choice).
      if (hasDeferredAdditionalDamage(effect) &&
        resolution.lastSelectedCardCount === undefined &&
        resolution.lastOptionalAccepted === undefined) {
        resolution.lastSelectedCardCount = 0
        resolution.lastSelectedCardCost = 0
        resolution.lastOptionalAccepted = false
        deferDamageUntilPrerequisitesResolve(effect)
        continue
      }
      const amount = damageEffectAmountValue(
        g, currentPlayerId, effect.amount, effect.additionalDamage, resolution.sourceCardId, resolution,
      )
      let targets = getDamageTargets(g, effect.target, resolution.sourceCardId, { resolution })
      if (effect.excludeLastDamageTarget && resolution.lastDamageTargetId) {
        targets = targets.filter(target => target.id !== resolution.lastDamageTargetId)
      }
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No valid damage target', 'log.extraD.noValidDamageTarget'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a damage target', 'select_damage_target',
          { targets }, resolution.sourceCardId, { key: 'engine.prompt.damageTarget' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
    if (resolution.remainingEffects.some(next => next.kind === 'deal_damage' && next.excludeLastDamageTarget)) {
        resolution.lastDamageTargetId = targets[0]!.id
      }
      addRemainingEffects(resolution, [{
        kind: 'resolve_player_damage_to_target',
        target: targets[0]!,
        amount: applySpellDamageBonus(resolution, amount),
      }])
      continue
    }

    if (effect.kind === 'deal_damage_from_last_selection' || effect.kind === 'deal_damage_from_last_selection_cost') {
      const count = resolution.lastSelectedCardCount ?? 0
      const amount = effect.kind === 'deal_damage_from_last_selection'
        ? Math.max(0, (effect.base ?? 0) + count * effect.amountPerCard)
        : Math.max(0, (effect.base ?? 0) + (resolution.lastSelectedCardCost ?? 0))
      const targets = getDamageTargets(g, effect.target, resolution.sourceCardId, { resolution })
      resolution.lastSelectedCardCount = undefined
      resolution.lastSelectedCardCost = undefined
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No valid damage target', 'log.extraD.noValidDamageTarget'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a damage target', 'select_damage_target',
          { targets }, resolution.sourceCardId, { key: 'engine.prompt.damageTarget' })
        messages.push(...pauseEffect(g, resolution, { kind: 'deal_damage', amount, target: effect.target }, decision))
        return messages
      }
      addRemainingEffects(resolution, [{
        kind: 'resolve_player_damage_to_target',
        target: targets[0]!,
        amount: applySpellDamageBonus(resolution, amount),
      }])
      continue
    }

    if (effect.kind === 'deal_player_damage') {
      let targets = effect.target === 'doom_owner'
        ? getSelectedDamagePlayerTargets(g, currentPlayerId, effect.target, effect.selection)
        : getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target, effect.selection)
      if (effect.preferTargetWithCardNamesInHand?.length) {
        const eligibleTargets = targets.filter(target => getPlayer(g, target.playerId).hand.some(cardId =>
          effect.preferTargetWithCardNamesInHand!.includes(getCard(cardId).name),
        ))
        if (eligibleTargets.length > 0) targets = eligibleTargets
      }
      if (effect.preferTargetWithCardTypesInHand?.length) {
        const eligibleTargets = targets.filter(target => getPlayer(g, target.playerId).hand.some(cardId =>
          effect.preferTargetWithCardTypesInHand!.includes(getCard(cardId).type),
        ))
        if (eligibleTargets.length > 0) targets = eligibleTargets
      }
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No valid player damage target', 'log.extraD.noValidPlayerDamageTarget'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to suffer damage', 'select_player_target',
          {
            targets,
            damageAmounts: Object.fromEntries(targets.map(target => [
              target.playerId,
              amountValue(g, target.playerId, effect.amount, resolution.sourceCardId),
            ])),
          }, resolution.sourceCardId,
          { key: 'engine.prompt.choosePlayerToSufferDamage' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]!.playerId)
      resolution.effectPlayerId = target.id
      // Amounts such as Bleed Static's per_prepped_spell are based on the
      // player who was selected, not the player controlling the Nemesis
      // resolution.
      const damage = amountValue(g, target.id, effect.amount, resolution.sourceCardId)
      messages.push(sufferPlayerDamageWithTriggers(g, target.id, damage, resolution))
      const excess = Math.max(0, -target.hp)
      const death = checkPlayerDeath(g, target.id, true)
      if (death) {
        messages.push(death)
        queuePlayerExhaustion(resolution, target.id, excess)
      } else if (target.exhausted) {
        const gameOver = checkGameOver(g)
        if (gameOver) {
          messages.push(gameOver)
          resolution.remainingEffects = []
        }
      }
      continue
    }

    if (effect.kind === 'deal_player_damage_all') {
      for (const target of g.players) {
        if (g.gameOver) break
        const damage = amountValue(g, target.id, effect.amount, resolution.sourceCardId)
        messages.push(sufferPlayerDamageWithTriggers(g, target.id, damage, resolution))
        const excess = Math.max(0, -target.hp)
        const death = checkPlayerDeath(g, target.id, true)
        if (death) {
          messages.push(death)
          queuePlayerExhaustion(resolution, target.id, excess)
        }
        const gameOver = checkGameOver(g)
        if (gameOver) {
          messages.push(gameOver)
          resolution.remainingEffects = []
        }
      }
      continue
    }

    if (effect.kind === 'draw_cards') {
      const targetContextPlayerId = effect.relativeToSpellCaster
        ? resolution.pendingSpellCast?.casterPlayerId ?? resolution.sourcePlayerId ?? currentPlayerId
        : effect.relativeToSource
          ? resolution.sourcePlayerId ?? currentPlayerId
          : currentPlayerId
      if (effect.target === 'each_ally') {
        const allies = getPlayerTargets(g, targetContextPlayerId, 'ally')
        addRemainingEffects(resolution, allies.map(({ playerId }) => ({
          kind: 'draw_cards_for_player', playerId, remaining: effect.amount, drawn: 0,
        })))
        continue
      }
      const targets = getEffectPlayerTargets(g, resolution, targetContextPlayerId, effect.target ?? 'self', effect.selection,
        effect.relativeToSource === true || effect.relativeToSpellCaster === true)
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No valid player target', 'log.extraD.noValidPlayerTarget'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to draw cards', 'select_player_target',
          { targets }, resolution.sourceCardId,
          { key: 'engine.target.draw' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]!.playerId)
      resolution.effectPlayerId = effect.relativeToSource
        ? resolution.sourcePlayerId ?? target.id
        : target.id
      if (effect.amount > 0) {
        addRemainingEffects(resolution, [{
          kind: 'draw_cards_for_player', playerId: target.id, remaining: effect.amount, drawn: 0,
        }])
      } else {
        messages.push(logMessage(g, `${target.mageType} draws 0 card(s)`,
          'log.cards.draw', { playerMageType: target.mageType, count: 0 }))
      }
      continue
    }

    if (effect.kind === 'draw_cards_for_player') {
      const target = getPlayer(g, effect.playerId)
      if (effect.remaining <= 0) {
        messages.push(logMessage(g, `${target.mageType} draws ${effect.drawn} card(s)`,
          'log.cards.draw', { playerMageType: target.mageType, count: effect.drawn }))
        continue
      }
      const drawn = drawCardsForPlayer(g, target.id, 1)
      const totalDrawn = effect.drawn + drawn
      if (drawn > 0 && effect.remaining > 1) {
        addRemainingEffects(resolution, [{
          kind: 'draw_cards_for_player', playerId: target.id,
          remaining: effect.remaining - 1, drawn: totalDrawn,
        }])
      } else {
        messages.push(logMessage(g, `${target.mageType} draws ${totalDrawn} card(s)`,
          'log.cards.draw', { playerMageType: target.mageType, count: totalDrawn }))
      }
      continue
    }

    if (effect.kind === 'gain_life') {
      const targets = getLifeTargets(g,
        effectTargetPlayerId(resolution, currentPlayerId, effect.target === 'ally' ? 'ally' : 'self'),
        effect.target)
      if (targets.length === 0) {
        messages.push(logMessage(g, 'No valid life target', 'log.extraD.noValidLifeTarget'))
        continue
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a life target', 'select_life_target',
          { targets }, resolution.sourceCardId,
          { key: 'engine.target.life' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const lifeTarget = targets[0]!
      const message = gainLife(g, lifeTarget, effect.amount)
      if (message) messages.push(message)
      if (effect.continueAsTarget && lifeTarget.kind === 'player') {
        resolution.effectPlayerId = lifeTarget.playerId
      }
      if (lifeTarget.kind === 'nemesis') {
        const gameOver = checkGameOver(g)
        if (gameOver) {
          messages.push(gameOver)
          resolution.remainingEffects = []
          return messages
        }
      }
      continue
    }

    if (effect.kind === 'lose_charge') {
      let targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      if (effect.targetAvailability === 'full_or_max') {
        targets = retainFullyResolvableOrMaximumTargets(targets, effect.amount, target =>
          getPlayer(g, target.playerId).charge)
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to lose charge', 'select_player_target',
          { targets }, resolution.sourceCardId,
          { key: 'engine.target.loseCharge' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]?.playerId ?? currentPlayerId)
      const amount = Math.min(Math.max(0, effect.amount), target.charge)
      target.charge -= amount
      messages.push(logMessage(g, `${target.mageType} loses ${amount} charge (${target.charge}/${target.chargeThreshold})`,
        'log.effect.lost', { playerMageType: target.mageType, amount, charge: target.charge, threshold: target.chargeThreshold }))
      continue
    }

    if (effect.kind === 'play_card_from_hand') {
      const selectedId = resolution.selectedCardId
      const selectedInstanceId = resolution.selectedCardInstanceId
      const candidates = getCardChoices(g, currentPlayerId, 'hand')
        .filter(choice => getCard(choice.cardId).type === effect.cardType)
      if (!selectedId) {
        if (candidates.length === 0) {
          messages.push(logMessage(g, `No ${effect.cardType} card is available in hand`,
            'log.extraD.noCardTypeInHand', { cardType: effect.cardType }))
          continue
        }
        const decision = createDecision(g, `Choose a ${effect.cardType} to play`, 'select_cards',
          { source: 'hand', candidates, min: 1, max: 1 }, resolution.sourceCardId,
          { key: 'engine.target.gem' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      resolution.selectedCardId = undefined
      resolution.selectedCardInstanceId = undefined
      const player = getPlayer(g, currentPlayerId)
      const hand = getPlayerCardInstanceZone(g, player.id, 'hand')
      const handIndex = selectedInstanceId
        ? hand.instanceIds.indexOf(selectedInstanceId)
        : hand.cards.indexOf(selectedId)
      if (handIndex < 0 || hand.cards[handIndex] !== selectedId || getCard(selectedId).type !== effect.cardType) {
        messages.push(logMessage(g, 'The selected card is no longer available', 'log.extraD.selectedCardUnavailable'))
        continue
      }
      const played = getPlayerCardInstanceZone(g, player.id, 'played_this_turn')
      const moved = moveCardBetweenZones(g, hand, handIndex, played, played.cards.length, 'play')
      if (!moved) {
        messages.push(logMessage(g, 'The selected card is no longer available', 'log.extraD.selectedCardUnavailable'))
        continue
      }
      const times = Math.max(1, effect.times)
      const instances: CardEffect[] = []
      for (let index = 0; index < times; index++) {
        instances.push({
          kind: 'play_card_instance', cardId: selectedId,
          destroyAfter: effect.destroy && index === times - 1,
          recordPlay: index === 0,
          playerId: player.id,
          instanceId: moved.instanceId,
        })
      }
      addRemainingEffects(resolution, instances)
      continue
    }

    if (effect.kind === 'play_card_instance') {
      const card = getCard(effect.cardId)
      const owner = getPlayer(g, effect.playerId ?? currentPlayerId)
      const playedZone = getPlayerCardInstanceZone(g, owner.id, 'played_this_turn')
      if (effect.instanceId && !playedZone.instanceIds.some((instanceId, index) =>
        instanceId === effect.instanceId && playedZone.cards[index] === effect.cardId)) {
        messages.push(logMessage(g, `${card.name} left play; its remaining play and destroy effects are skipped`,
          'log.extraD.cardLeftPlay', { targetCardId: effect.cardId }))
        continue
      }
      // Keep the physical card in the played area while its nested on-play
      // effects are resolving. This matters when the replay pauses for a
      // choice (for example Burning Opal) before Unstable Prism destroys it.
      ensurePlayerCollections(owner)
      owner.cardPlayCountsThisTurn[effect.cardId] = (owner.cardPlayCountsThisTurn[effect.cardId] ?? 0) + 1
      const restoreContext = captureEffectContext(resolution)
      const nested = matchingBlocks(effect.cardId, currentPlayerId, g, { kind: 'on_play' }, undefined,
        currentPlayerId, undefined, currentPlayerId).flatMap(block =>
        contextualizeCardEffectBlock(block, effect.cardId, currentPlayerId, currentPlayerId, restoreContext))
      if (effect.destroyAfter) nested.push({
        kind: 'destroy_played_card', cardId: effect.cardId, playerId: owner.id, instanceId: effect.instanceId,
      })
      addRemainingEffects(resolution, nested)
      messages.push(logMessage(g, `Played ${card.name}`,
        'log.cards.play', { targetCardId: effect.cardId }))
      continue
    }

    if (effect.kind === 'destroy_played_card') {
      const owner = getPlayer(g,
        effect.playerId ?? resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const played = getPlayerCardInstanceZone(g, owner.id, 'played_this_turn')
      const index = effect.instanceId
        ? played.instanceIds.findIndex((instanceId, cardIndex) =>
          instanceId === effect.instanceId && played.cards[cardIndex] === effect.cardId)
        : [...owner.playedThisTurn].lastIndexOf(effect.cardId)
      if (index < 0) {
        messages.push(logMessage(g, 'Played card is no longer available to destroy', 'log.extraD.playedCardUnavailableToDestroy'))
        continue
      }
      const destroyed = destroyCardFromZone(g, played, index)
      if (destroyed) {
        const triggerEffects = destroyedCardTriggerEffects(
          [{ cardId: destroyed, destroyedByPlayerId: owner.id }],
          undefined,
          captureEffectContext(resolution),
        )
        if (triggerEffects.length > 0) addRemainingEffects(resolution, triggerEffects)
      }
      messages.push(getCard(effect.cardId).returnToSwapZoneOnDestroy
        ? logMessage(g, `${getCard(effect.cardId).name} returns to the Swap zone`,
          'log.extraD.cardReturnsToSwapZone', { targetCardId: effect.cardId })
        : logMessage(g, `Destroyed ${getCard(effect.cardId).name}`,
          'log.cards.destroy', { cards: effect.cardId }))
      continue
    }

    if (effect.kind === 'destroy_player_card_in_play') {
      // The active player controls the action, but the Treasure remains in its
      // owner's Player cards in play area and must be destroyed there.
      const owner = getPlayer(g,
        effect.playerId ?? resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const inPlay = getPlayerCardInstanceZone(g, owner.id, 'player_cards_in_play')
      const index = inPlay.cards.lastIndexOf(effect.cardId)
      if (index < 0) {
        messages.push(logMessage(g, `${getCard(effect.cardId).name} is no longer in Player cards in play`,
          'log.extraD.cardNotInPlay', { targetCardId: effect.cardId }))
        continue
      }
      const destroyed = destroyCardFromZone(g, inPlay, index)
      if (destroyed) {
        const triggerEffects = destroyedCardTriggerEffects(
          [{ cardId: destroyed, destroyedByPlayerId: owner.id }],
          undefined,
          captureEffectContext(resolution),
        )
        if (triggerEffects.length > 0) addRemainingEffects(resolution, triggerEffects)
      }
      messages.push(logMessage(g, `Destroyed ${getCard(effect.cardId).name} from Player cards in play`,
        'log.cards.destroyInPlay', { cards: effect.cardId }))
      continue
    }

    if (effect.kind === 'gain_card') {
      let marketPileIndex: number | undefined
      const fromSpecificPile = effect.source === 'specific'
      if (effect.source === 'market') {
        marketPileIndex = g.market.piles.findIndex(pile => pile.cardId === effect.cardId && pile.remaining > 0)
        if (marketPileIndex === -1) {
          messages.push(logMessage(g, `Cannot gain ${getCard(effect.cardId).name}: market pile is empty`,
            'log.extraD.cannotGainMarketPileEmpty', { targetCardId: effect.cardId }))
          continue
        }
      }
      if (fromSpecificPile && g.nemesis.strikeDeck[0] !== effect.cardId) {
        messages.push(logMessage(g, `Cannot gain ${getCard(effect.cardId).name}: it is not on top of the specific pile`,
          'log.extraD.cannotGainNotTopOfSpecificPile', { targetCardId: effect.cardId }))
        continue
      }
      const destination = effect.destination ?? 'discard_top'
      const message = gainCard(g, currentPlayerId, effect.cardId, destination, marketPileIndex, false, fromSpecificPile)
      if (message) {
        resolution.lastGainedCardId = effect.cardId
        resolution.lastGainedCardOwnerId = currentPlayerId
        const gainedZone = getPlayerCardInstanceZone(g, currentPlayerId, destination === 'deck_top' ? 'deck' : 'discard')
        resolution.lastGainedCardInstanceId = gainedZone.instanceIds[0]
        const restoreContext = captureEffectContext(resolution)
        const followups = matchingBlocks(effect.cardId, currentPlayerId, g, { kind: 'on_gain' }, undefined,
          currentPlayerId, undefined, currentPlayerId).flatMap(block =>
          contextualizeCardEffectBlock(block, effect.cardId, currentPlayerId, currentPlayerId, restoreContext))
        const supplyGainEffects = marketPileIndex === undefined
          ? []
          : getSupplyPileGainEffects(
              g, marketPileIndex, currentPlayerId, effect.cardId, destination, restoreContext,
            )
        addRemainingEffects(resolution, [...followups, ...supplyGainEffects])
        messages.push(message)
      }
      continue
    }

    if (effect.kind === 'swap_for') {
      const sourceCardId = resolution.sourceCardId
      if (!sourceCardId) {
        messages.push(logMessage(g, 'No card is available to swap', 'log.extraD.noCardToSwap'))
        continue
      }
      const played = getPlayerCardInstanceZone(g, p.id, 'played_this_turn')
      const discard = getPlayerCardInstanceZone(g, p.id, 'discard')
      const swapZone = getPlayerCardInstanceZone(g, p.id, 'swap_zone')
      const playedIndex = played.cards.lastIndexOf(sourceCardId)
      const discardIndex = playedIndex >= 0 ? -1 : discard.cards.indexOf(sourceCardId)
      const sourceZone = playedIndex >= 0 ? played : discard
      const sourceIndex = playedIndex >= 0 ? playedIndex : discardIndex
      const incoming = sourceIndex < 0
        ? undefined
        : moveCardBetweenZones(g, sourceZone, sourceIndex, swapZone, swapZone.cards.length, 'swap')
      if (!incoming) {
        messages.push(logMessage(g, `${getCard(sourceCardId).name} is no longer available to swap`,
          'log.extraD.cardUnavailableToSwap', { targetCardId: sourceCardId }))
        continue
      }
      ensurePlayerCollections(p)
      const targetIndex = swapZone.cards.indexOf(effect.cardId)
      if (targetIndex < 0) {
        messages.push(logMessage(g, `${getCard(incoming.cardId).name} enters the Swap zone; ${getCard(effect.cardId).name} is unavailable`,
          'log.extraD.swapIncomingTargetUnavailable', { targetCardId: incoming.cardId, otherCardId: effect.cardId }))
        continue
      }
      const movedOut = moveCardBetweenZones(g, swapZone, targetIndex, discard, 0, 'swap')
      if (!movedOut) continue
      messages.push(logMessage(g, `Swapped ${getCard(incoming.cardId).name} for ${getCard(movedOut.cardId).name}`,
        'log.extraD.swappedCards', { targetCardId: incoming.cardId, otherCardId: movedOut.cardId }))
      continue
    }

    if (effect.kind === 'move_cards_to_swap_zone') {
      const candidates = getCardChoices(g, currentPlayerId, effect.source)
        .filter(choice => cardNameMatchesAny(choice.cardId, effect.nameIncludes))
      const max = Math.min(Math.max(0, effect.maxAmount), candidates.length)
      const min = Math.min(Math.max(0, effect.minAmount), max)
      if (max === 0) {
        messages.push(logMessage(g, 'No matching card is available to move to the Swap zone', 'log.extraD.noMatchingCardToMoveToSwap'))
        continue
      }
      const decision = createDecision(g,
        `Choose up to ${max} Crystal or Spark card(s) for the Swap zone`,
        'select_cards', { source: effect.source, candidates, min, max }, resolution.sourceCardId,
        { key: 'engine.action.chooseSwapZoneCards', params: { count: max } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'gain_card_from_swap_zone') {
      const candidates = getCardChoices(g, currentPlayerId, 'swap_zone')
        .filter(choice => cardNameMatchesAny(choice.cardId, effect.nameIncludes))
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No Crystal or Spark card is available in the Swap zone', 'log.extraD.noCrystalOrSparkInSwapZone'))
        continue
      }
      if (candidates.length === 1) {
        const cardId = gainSwapZoneCard(g, p, candidates[0]!)
        if (cardId) messages.push(logMessage(g, `Gained ${getCard(cardId).name} from the Swap zone`,
          'log.cards.swap', { targetCardId: cardId }))
        continue
      }
      const decision = createDecision(g,
        'Choose a Crystal or Spark card from the Swap zone to gain',
        'select_cards', { source: 'swap_zone', candidates, min: 1, max: 1 }, resolution.sourceCardId,
        { key: 'engine.action.chooseSwapZoneCardToGain' },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'reveal_specific_deck') {
      const owner = getPlayer(g,
        resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      ensurePlayerCollections(owner)
      const revealed = owner.specificDeck!.slice(0, 2)
      if (revealed.length === 0) {
        messages.push(logMessage(g, 'No cards are available in the Mage-specific deck', 'log.extraD.noCardsInSpecificDeck'))
        continue
      }
      const deckInstanceIds = ensureCardInstanceZone(g, owner.specificDeck!, owner.specificDeckInstanceIds)
      owner.specificDeckInstanceIds = deckInstanceIds
      const revealedInstanceIds = deckInstanceIds.slice(0, revealed.length)
      // Record each seen physical card independently, even when the deck has
      // multiple copies with the same printed ID.
      revealed.forEach((cardId, index) => services.rememberSpecificDeckCard(g, owner, cardId, index))
      if (effect.mode === 'put_one_into_play') {
        resolution.specificDeckReveal = {
          playerId: owner.id,
          cards: revealed,
          instanceIds: revealedInstanceIds,
          mode: effect.mode,
        }
        const candidates = revealed.map((cardId, index) => ({
          zone: 'specific_deck' as const,
          index,
          cardId,
          cardName: getCard(cardId).name,
        }))
        const decision = createDecision(g,
          'Choose one revealed card to put into play. Return the other to the bottom of the deck.',
          'select_cards', {
            source: 'specific_deck', candidates, min: 1, max: 1,
            layout: effect.choiceLayout ?? 'simple',
          },
          resolution.sourceCardId,
          { key: 'engine.action.revealSpecificDeckPutIntoPlay' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }

      owner.specificDeck!.splice(0, revealed.length)
      owner.specificDeckInstanceIds!.splice(0, revealed.length)
      resolution.specificDeckReveal = {
        playerId: owner.id,
        cards: revealed,
        instanceIds: revealedInstanceIds,
        mode: effect.mode,
        cardSlots: revealed.map((_, index) => index),
      }
      const decision = createDecision(g,
        'Choose a revealed card to return to the top or bottom of the Mage-specific deck',
        'place_specific_deck_card',
        { cards: revealed.map((cardId, index) => ({ cardId, cardName: getCard(cardId).name, slot: index })) },
        resolution.sourceCardId,
        { key: 'engine.action.placeSpecificDeckCard' },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'devour_market_cards') {
      const amount = amountValue(g, currentPlayerId, effect.amount, resolution.sourceCardId)
      if (amount === 0) {
        messages.push(logMessage(g, 'No cards are Devoured', 'log.extraD.noCardsDevoured'))
        continue
      }
      if (effect.pile === 'choose') {
        const candidates = marketPileChoices(g, effect.cardType).filter(candidate => candidate.remaining > 0)
        if (candidates.length === 0) {
          messages.push(logMessage(g, 'No non-empty matching supply pile can be Devoured', 'log.extraD.noNonEmptyMatchingSupplyPileToDevour'))
          continue
        }
        const decision = createDecision(g, 'Choose a supply pile to Devour', 'select_market_pile',
          { candidates }, resolution.sourceCardId,
          { key: 'engine.action.chooseDevourSupplyPile' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const candidates = fixedDevourMarketPiles(g, effect.pile, effect.cardType)
      if (candidates.length > 1) {
        const decisionText = effect.pile === 'least_expensive'
          ? {
            prompt: 'Choose a least expensive supply pile to Devour',
            key: 'engine.action.chooseLeastExpensiveDevourSupplyPile',
          }
          : effect.pile === 'second_most_expensive'
            ? {
              prompt: 'Choose the second most expensive supply pile to Devour',
              key: 'engine.action.chooseSecondMostExpensiveDevourSupplyPile',
            }
            : {
              prompt: 'Choose the most expensive supply pile to Devour',
              key: 'engine.action.chooseMostExpensiveDevourSupplyPile',
            }
        const decision = createDecision(g, decisionText.prompt, 'select_market_pile',
          { candidates, emphasis: 'required' }, resolution.sourceCardId,
          { key: decisionText.key },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = candidates[0]
      if (!target) {
        messages.push(logMessage(g, 'No matching supply pile can be Devoured', 'log.extraD.noMatchingSupplyPileToDevour'))
        continue
      }
      messages.push(...devourMarketPile(g, target.pileIndex, amount))
      continue
    }

    if (effect.kind === 'set_source_minion_life') {
      const minion = getSourceMinion(g, resolution.sourceCardId)
      if (!minion) {
        messages.push(logMessage(g, 'No source Minion is in play', 'log.extraD.noSourceMinionInPlay'))
        continue
      }
      const before = Math.max(0, minion.lifeTokens ?? 0)
      const subBoardCount = effect.amountPerSubBoardToken
        ? getSubBoardTokens(g).filter(token => token.tokenId === effect.amountPerSubBoardToken!.tokenId).length
        : 0
      minion.lifeTokens = Math.max(
        0,
        effect.base + emptyMarketPileCount(g) * effect.amountPerEmptyMarketPile +
          subBoardCount * (effect.amountPerSubBoardToken?.amountPerToken ?? 0),
      )
      recordHealthChange(g, {
        kind: 'healing',
        targetId: `minion:${minion.placedAt}`,
        amount: Math.max(0, minion.lifeTokens - before),
      })
      messages.push(logMessage(g, `${getCard(minion.cardId).name} gains ${minion.lifeTokens} life`,
        'log.nemesisEffect.minionLifeSet', { targetCardId: minion.cardId, amount: minion.lifeTokens }))
      continue
    }

    if (effect.kind === 'move_gained_card') {
      const gained = resolution.lastGainedCardId
      if (gained && p.discard[0] === gained) {
        const discard = getPlayerCardInstanceZone(g, p.id, 'discard')
        if (effect.destination === 'hand') {
          const hand = getPlayerCardInstanceZone(g, p.id, 'hand')
          moveCardBetweenZones(g, discard, 0, hand, hand.cards.length, 'gain')
          messages.push(logMessage(g, `Moved ${getCard(gained).name} to hand`,
            'log.extraD.movedGainedCardToHand', { targetCardId: gained }))
        } else {
          const deck = getPlayerCardInstanceZone(g, p.id, 'deck')
          moveCardBetweenZones(g, discard, 0, deck, 0, 'gain')
          messages.push(logMessage(g, `Moved ${getCard(gained).name} to the top of the deck`,
            'log.extraD.movedGainedCardToDeckTop', { targetCardId: gained }))
        }
      } else {
        messages.push(logMessage(g, 'No newly gained card is available to move', 'log.extraD.noNewlyGainedCardToMove'))
      }
      continue
    }

    if (effect.kind === 'set_next_to_supply_pile') {
      const candidates = marketPileChoices(g, effect.cardType)
        .filter(candidate => candidate.remaining > 0)
        .filter(candidate => !effect.cardTypes || effect.cardTypes.includes(getCard(candidate.cardId).type as 'gem' | 'relic' | 'spell'))
        .filter(candidate => effect.minCost === undefined || getCard(candidate.cardId).cost >= effect.minCost)
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No matching supply pile is available', 'log.extraD.noMatchingSupplyPile'))
        continue
      }
      const decision = createDecision(g, 'Choose a supply pile for this Treasure', 'select_market_pile',
        { candidates }, resolution.sourceCardId,
        { key: 'engine.action.chooseSupplyPileForTreasure' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'gain_card_from_market') {
      const maxCost = effect.bonusOverLastSelection === undefined
        ? effect.maxCost
        : Math.max(0, (resolution.lastSelectedCardCost ?? 0) + effect.bonusOverLastSelection)
      let candidates = marketPileChoices(g, effect.cardType).filter(candidate =>
        candidate.remaining > 0 && (maxCost === undefined ||
          getMarketCardCost(g, candidate.pileIndex, currentPlayerId) <= maxCost))
      if (effect.leastExpensive && candidates.length > 0) {
        const leastCost = Math.min(...candidates.map(candidate =>
          getMarketCardCost(g, candidate.pileIndex, currentPlayerId)))
        candidates = candidates.filter(candidate =>
          getMarketCardCost(g, candidate.pileIndex, currentPlayerId) === leastCost)
      }
      if (candidates.length === 0) {
        messages.push(maxCost === undefined
          ? logMessage(g, `No ${effect.cardType ? `${effect.cardType} ` : ''}supply card is available`,
            'log.extraD.noSupplyCardAvailable', { type: effect.cardType ?? '' })
          : logMessage(g, `No ${effect.cardType ? `${effect.cardType} ` : ''}supply card costing ${maxCost} Aether or less is available`,
            'log.extraD.noAffordableSupplyCardAvailable', { type: effect.cardType ?? '', maxCost }))
        continue
      }
      const prompt = effect.withoutGainTriggers
        ? `Choose a ${effect.cardType ? `${effect.cardType} ` : ''}supply card${effect.leastExpensive ? ' from the least expensive pile' : ''} to place into your hand`
        : maxCost === undefined
          ? `Choose a ${effect.cardType ? `${effect.cardType} ` : ''}supply card${effect.leastExpensive ? ' from the least expensive pile' : ''} to gain`
          : `Choose a ${effect.cardType ? `${effect.cardType} ` : ''}supply card costing ${maxCost} Aether or less${effect.leastExpensive ? ' from the least expensive pile' : ''} to gain`
      const decision = createDecision(g,
        prompt,
        'select_market_pile', { candidates, ...(effect.leastExpensive ? { emphasis: 'required' as const } : {}) }, resolution.sourceCardId,
        effect.withoutGainTriggers
          ? {
            key: effect.leastExpensive ? 'engine.action.chooseLeastExpensiveSupplyCardToPlace' : 'engine.action.chooseSupplyCardToPlace',
            params: { type: effect.cardType ?? '' },
          }
          : maxCost === undefined
            ? {
              key: effect.leastExpensive ? 'engine.action.chooseLeastExpensiveSupplyCard' : 'engine.action.chooseSupplyCard',
              params: { type: effect.cardType ?? '' },
            }
            : {
              key: effect.leastExpensive ? 'engine.action.chooseLeastExpensiveAffordableSupplyCard' : 'engine.action.chooseAffordableSupplyCard',
              params: { type: effect.cardType ?? '', maxCost },
            })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'gain_power_token') {
      const owner = getPlayer(g, effect.playerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const index = findPlayerCardInPlayIndex(owner, effect.cardId)
      if (index < 0) {
        messages.push(logMessage(g, `${getCard(effect.cardId).name} is not in Player cards in play`,
          'log.extraD.cardNotInPlayerCardsInPlay', { targetCardId: effect.cardId }))
        continue
      }
      owner.playerCardPowerTokens![index] = (owner.playerCardPowerTokens![index] ?? 0) + 1
      messages.push(logMessage(g, `${getCard(effect.cardId).name} gains a Power token (${owner.playerCardPowerTokens![index]})`,
        'log.extraD.cardGainsPowerToken', { targetCardId: effect.cardId, count: owner.playerCardPowerTokens![index]! }))
      continue
    }

    if (effect.kind === 'destroy_cards_equal_to_power_tokens') {
      // Power tokens belong to the Treasure owner, while "their hand or
      // discard pile" refers to the player taking this main-phase action.
      const tokenOwner = getPlayer(g, effect.playerId ?? resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const target = getPlayer(g, effect.playerId ?? currentPlayerId)
      const count = playerCardPowerTokenCount(tokenOwner, effect.cardId)
      if (count <= 0) {
        messages.push(logMessage(g, 'No cards are required for this Power-token cost', 'log.extraD.noCardsRequiredForPowerTokenCost'))
        continue
      }
      const candidates = getCardChoices(g, target.id, 'hand_or_discard')
        .filter(choice => getCard(choice.cardId).cannotBeDestroyed !== true)
      const amount = Math.min(count, candidates.length)
      if (amount < count) {
        messages.push(logMessage(g, `Not enough cards are available to destroy (${amount}/${count})`,
          'log.extraD.notEnoughCardsToDestroy', { amount, count }))
        continue
      }
      const decision = createDecision(g, `Destroy ${count} card(s) from hand or discard`,
        'select_cards', { source: 'hand_or_discard', candidates, min: count, max: count }, resolution.sourceCardId,
        { key: 'engine.action.destroyCardsFromHandOrDiscard', params: { count } })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'cast_any_number_prepped_spells') {
      // Runic Flute casts for the player taking the current turn, not for the
      // Mage who owns the Treasure. The transient spell-cast context is
      // cleared after each spell, so fall back to the active turn owner when
      // the iterative choice is opened again.
      const castingPlayerId = resolution.effectPlayerId ?? resolution.sourcePlayerId ?? currentPlayerId
      const candidates = getPreppedSpellChoices(g).filter(choice => choice.playerId === castingPlayerId)
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No prepped spell is available to cast', 'log.extraD.noPreppedSpellToCast'))
        continue
      }
      const decision = createDecision(g, 'Choose a prepped spell to cast, or skip',
        'select_prepped_spell', { candidates, allowSkip: true }, resolution.sourceCardId,
        { key: 'engine.action.choosePreppedSpellOrSkip' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'cast_specific_prepped_spell') {
      resolution.selectedPreppedSpell = effect.choice
      addRemainingEffects(resolution, [{ kind: 'cast_prepped_spell', source: 'selected_prepped_spell' }])
      continue
    }

    if (effect.kind === 'discard_top_card') {
      let targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target)
      if (effect.targetAvailability === 'full_or_max') {
        targets = retainFullyResolvableOrMaximumTargets(targets, 1, target =>
          getPlayer(g, target.playerId).deck.length > 0 ? 1 : 0)
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to discard the top card of their deck',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.action.choosePlayerDiscardTopCard' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]?.playerId ?? currentPlayerId)
      if (target.deck.length === 0) {
        messages.push(logMessage(g, `${target.mageType} has no card to discard from the top of their deck`,
          'log.extraD.noCardToDiscardFromDeckTop', { playerMageType: target.mageType }))
        continue
      }
      const deck = getPlayerCardInstanceZone(g, target.id, 'deck')
      const discard = getPlayerCardInstanceZone(g, target.id, 'discard')
      const moved = moveCardBetweenZones(g, deck, 0, discard, 0, 'discard', { reveal: true })
      messages.push(moved
        ? logMessage(g, `${target.mageType} discards ${getCard(moved.cardId).name} from the top of their deck`,
          'log.cards.discardDeck', { playerMageType: target.mageType, cards: moved.cardId })
        : logMessage(g, `${target.mageType} has no card to discard from the top of their deck`,
          'log.extraD.noCardToDiscardFromDeckTop', { playerMageType: target.mageType }))
      continue
    }

    if (effect.kind === 'exile_cards') {
      let targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      const eligibleFor = (playerId: string) => getCardChoices(g, playerId, effect.source).filter(choice => {
        const card = getCard(choice.cardId)
        return card.cannotBeExiled !== true &&
          (!effect.cardType || card.type === effect.cardType) &&
          (!effect.cardTypes || effect.cardTypes.includes(card.type)) &&
          card.cost >= (effect.minCost ?? 0) &&
          (!effect.discardTopOnly || choice.zone !== 'discard' || choice.index === 0)
      })
      if (effect.targetAvailability === 'full_or_max') {
        targets = retainFullyResolvableOrMaximumTargets(targets, effect.amount, target =>
          eligibleFor(target.playerId).length)
      }
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to Exile cards from',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.action.choosePlayerToExile' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const targetId = targets[0]?.playerId ?? currentPlayerId
      resolution.effectPlayerId = targetId
      let candidates = eligibleFor(targetId)
      if (effect.mostExpensive && candidates.length > 0) {
        const highestCost = Math.max(...candidates.map(choice => getCard(choice.cardId).cost))
        candidates = candidates.filter(choice => getCard(choice.cardId).cost === highestCost)
      }
      const amount = Math.min(Math.max(0, Math.floor(effect.amount)), candidates.length)
      if (amount === 0) {
        resolution.lastSelectedCardCount = 0
        resolution.lastSelectedCardCost = 0
        messages.push(logMessage(g, 'No eligible cards are available to Exile',
          'log.extraE.noEligibleCardsToExile'))
        continue
      }
      if (candidates.length > amount || amount > 1) {
        const decision = createDecision(g, `Choose ${amount} card(s) to Exile`, 'select_cards',
          { source: effect.source, candidates, min: amount, max: amount }, resolution.sourceCardId,
          { key: 'engine.action.chooseCardsToExile', params: { count: amount } })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const selected = candidates.slice(0, amount)
      const exiled = getNemesisCardInstanceZone(g, 'strike_deck')
      const moved: string[] = []
      for (const choice of selected) {
        const source = getPlayerCardInstanceZone(g, targetId, choice.zone)
        const card = moveCardBetweenZones(g, source, choice.index, exiled, 0, 'effect', { reveal: true })
        if (card) moved.push(card.cardId)
      }
      resolution.lastSelectedCardCount = moved.length
      resolution.lastSelectedCardCost = moved.length > 0
        ? Math.max(...moved.map(cardId => getCard(cardId).cost)) : 0
      messages.push(moved.length > 0
        ? logMessage(g, `Exiled ${moved.map(cardId => getCard(cardId).name).join(', ')}`,
          'log.nemesisEffect.exiled', { cards: moved.join(',') })
        : 'No cards were Exiled')
      if (moved.length > 0) {
        addRemainingEffects(resolution, [{ kind: 'await_card_motions' }])
        return [...messages, ...runEffectResolution(g, resolution)]
      }
      continue
    }

    if (effect.kind === 'discard_cards') {
      const targetScope = effect.target ?? 'self'
      let targets = getEffectPlayerTargets(g, resolution, currentPlayerId, targetScope, effect.selection)
      const candidatesFor = (targetId: string) => {
        let candidates = getCardChoices(g, targetId, effect.source)
        .filter(choice => (!effect.cardType || getCard(choice.cardId).type === effect.cardType) &&
          (!effect.cardIds || effect.cardIds.includes(choice.cardId)) &&
          getCard(choice.cardId).cost >= (effect.minCost ?? 0))
        if (effect.mostExpensive && candidates.length > 0) {
          const highestCost = Math.max(...candidates.map(choice => getCard(choice.cardId).cost))
          candidates = candidates.filter(choice => getCard(choice.cardId).cost === highestCost)
        }
        return candidates
      }
      if (effect.targetAvailability === 'full_or_max') {
        targets = retainFullyResolvableOrMaximumTargets(targets, effect.maxAmount ?? effect.amount, target =>
          candidatesFor(target.playerId).length)
      }
      if (targets.length > 1) {
        let followupDrawAmount = 0
        if (!effect.restoreToSourceAfterSelection) {
          for (const followup of resolution.remainingEffects) {
            if (followup.kind !== 'draw_cards' || (followup.target ?? 'self') !== 'self' ||
              followup.relativeToSource || followup.relativeToSpellCaster) break
            followupDrawAmount += Math.max(0, followup.amount)
          }
        }
        const minAmount = Math.max(0, effect.minAmount ?? effect.amount)
        const maxAmount = Math.max(minAmount, effect.maxAmount ?? effect.amount)
        const decision = createDecision(g, 'Choose a player', 'select_player_target',
          {
            targets,
            playerDiscardAction: { minAmount, maxAmount, drawAmount: followupDrawAmount },
          }, resolution.sourceCardId,
          { key: 'engine.action.choosePlayer' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const discardPlayerId = targets[0]?.playerId ?? currentPlayerId
      resolution.effectPlayerId = discardPlayerId
      const candidates = candidatesFor(discardPlayerId)
      const fixedAmount = effect.minAmount === undefined && effect.maxAmount === undefined
      const min = Math.min(Math.max(0, effect.minAmount ?? effect.amount), candidates.length)
      const max = Math.min(Math.max(min, effect.maxAmount ?? effect.amount), candidates.length)
      if (max === 0) {
        resolution.lastSelectedCardCount = effect.sequentialProgress?.discarded ?? 0
        resolution.lastSelectedCardCost = effect.sequentialProgress?.highestCost ?? 0
        if (effect.restoreToSourceAfterSelection) {
          resolution.effectPlayerId = resolution.sourcePlayerId ?? currentPlayerId
        }
        messages.push(logMessage(g, 'No cards available to discard',
          'log.extraE.noCardsAvailableToDiscard'))
        continue
      }
      const requestedMin = effect.minAmount ?? effect.amount
      const requestedMax = effect.maxAmount ?? effect.amount
      const sequentialHandDiscard = effect.source === 'hand' && requestedMin === requestedMax &&
        (effect.selectionMode === 'one_at_a_time' ||
          (effect.selectionMode !== 'together' && requestedMax > 1))
      if (sequentialHandDiscard) {
        const progress = effect.sequentialProgress ?? {
          remaining: min,
          discarded: 0,
          highestCost: 0,
        }
        const remaining = Math.min(progress.remaining, candidates.length)
        const automatic = autoSelectSameCardChoices(candidates, remaining)
        if (automatic) {
          const removed = discardSelectedCards(g, discardPlayerId, automatic, true)
          const discarded = progress.discarded + removed.length
          const highestCost = Math.max(progress.highestCost,
            ...removed.map(cardId => getCard(cardId).cost))
          const stillRequired = Math.max(0, progress.remaining - removed.length)
          resolution.lastSelectedCardCount = discarded
          resolution.lastSelectedCardCost = highestCost
          if (stillRequired > 0) {
            addRemainingEffects(resolution, [{
              ...effect,
              amount: stillRequired,
              minAmount: stillRequired,
              maxAmount: stillRequired,
              selectionMode: 'one_at_a_time',
              sequentialProgress: { remaining: stillRequired, discarded, highestCost },
            }])
          } else if (effect.restoreToSourceAfterSelection) {
            resolution.effectPlayerId = resolution.sourcePlayerId ?? currentPlayerId
          }
          messages.push(logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}`,
            'log.cards.discard', { cards: removed.join(',') }))
          if (removed.length > 0) {
            addRemainingEffects(resolution, [{ kind: 'await_card_motions' }])
            return [...messages, ...runEffectResolution(g, resolution)]
          }
          continue
        }
        const sequenceEffect: CardEffect = {
          ...effect,
          selectionMode: 'one_at_a_time',
          sequentialProgress: progress,
        }
        const decision = createDecision(g,
          `Choose one card to discard (${remaining} remaining)`,
          'select_cards',
          { source: effect.source, candidates, min: 1, max: 1, layout: 'instant-card-choice' },
          resolution.sourceCardId,
          { key: 'engine.action.chooseOneCardToDiscard', params: { remaining } },
        )
        messages.push(...pauseEffect(g, resolution, sequenceEffect, decision))
        return messages
      }
      if (!fixedAmount || candidates.length > min || max > 1) {
        const decision = createDecision(g, min === max ? `Choose ${min} card(s) to discard` : `Choose up to ${max} card(s) to discard`, 'select_cards',
          { source: effect.source, candidates, min, max }, resolution.sourceCardId,
          min === max
            ? { key: 'engine.action.chooseCardsToDiscard', params: { count: min } }
            : { key: 'engine.action.chooseUpToCardsToDiscard', params: { count: max } },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const removed = discardSelectedCards(g, discardPlayerId, candidates.slice(0, min))
      resolution.lastSelectedCardCount = removed.length
      resolution.lastSelectedCardCost = removed.length > 0 ? Math.max(...removed.map(id => getCard(id).cost)) : 0
      if (effect.restoreToSourceAfterSelection) {
        resolution.effectPlayerId = resolution.sourcePlayerId ?? currentPlayerId
      }
      messages.push(logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}`,
        'log.cards.discard', { cards: removed.join(',') }))
      continue
    }

    if (effect.kind === 'discard_cards_collectively') {
      const amount = amountValue(g, currentPlayerId, effect.amount, resolution.sourceCardId)
      const candidates = getCollectiveCardChoices(g, effect.source, effect.cardType)
      if (amount === 0 || candidates.length === 0) {
        messages.push(logMessage(g, 'No cards are available to discard collectively',
          'log.extraE.noCardsToDiscardCollectively'))
        continue
      }
      if (candidates.length > amount) {
        const decision = createDecision(g, `Choose ${amount} card(s) to discard collectively`,
          'select_collective_cards', { candidates, min: amount, max: amount }, resolution.sourceCardId,
          { key: 'engine.action.chooseCardsToDiscardCollectively', params: { count: amount } },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const removed = discardCollectiveCards(g, candidates)
      messages.push(logMessage(g, `Players collectively discard ${removed.map(id => getCard(id).name).join(', ')}`,
        'log.cards.collective', { cards: removed.join(',') }))
      continue
    }

    if (effect.kind === 'deal_gravehold_damage_with_gem_discard') {
      const candidates = getCollectiveCardChoices(g, 'hand')
        .filter(item => getCard(item.choice.cardId).type === 'gem')
      const max = Math.min(Math.max(0, effect.maxGems), candidates.length)
      if (max === 0) {
        const message = dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, effect.amount)
        messages.push(message)
        continue
      }
      const decision = createDecision(g,
        `Discard up to ${max} gem(s) to reduce Gravehold damage?`,
        'select_collective_cards', { candidates, min: 0, max }, resolution.sourceCardId,
        { key: 'engine.action.discardGemsToReduceGraveholdDamage', params: { count: max } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'deal_gravehold_damage_with_spell_discard') {
      const rules = activeNemesisRules(g)
      const nemesisTarget = { kind: 'nemesis' as const, id: 'nemesis' as const, label: 'Nemesis' }
      let candidates = getPreppedSpellChoices(g)
      if (effect.prepAlignment) {
        candidates = candidates.filter(choice =>
          rules?.isSpellAligned?.(g, choice, nemesisTarget) === (effect.prepAlignment === 'aligned'))
      }
      const max = Math.min(Math.max(0, effect.maxSpells), candidates.length)
      if (max === 0) {
        messages.push(dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, effect.amount))
        continue
      }
      const decision = createDecision(g,
        `Discard up to ${max} aligned spell(s) to reduce Gravehold damage?`,
        'select_prepped_spells', { candidates, min: 0, max }, resolution.sourceCardId,
        { key: 'engine.wayward.fracturedNebula.discardSpells', params: { count: max } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'return_cards_to_hand') {
      const candidates = getCardChoices(g, currentPlayerId, effect.source)
        .filter(choice => (effect.cardTypes ?? ['spell']).includes(getCard(choice.cardId).type) &&
          (effect.maxCost === undefined || getCard(choice.cardId).cost <= effect.maxCost))
      const max = Math.min(Math.max(0, effect.amount), candidates.length)
      if (max === 0) {
        messages.push(logMessage(g, 'No eligible cards are available in the discard pile',
          'log.extraE.noEligibleCardsInDiscard'))
        continue
      }
      const min = Math.min(Math.max(0, effect.minAmount ?? 0), max)
      const prompt = min === max
        ? `Choose ${min} eligible card(s) to return to your hand`
        : `Choose up to ${max} eligible card(s) to return to your hand`
      const decision = createDecision(g, prompt, 'select_cards',
        { source: effect.source, candidates, min, max, layout: 'simple', targetHighlight: 'choice' }, resolution.sourceCardId,
        min === max
          ? { key: 'engine.action.chooseCardsToReturnToHand', params: { count: min } }
          : { key: 'engine.action.chooseUpToCardsToReturnToHand', params: { count: max } },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'shuffle_discard_into_deck') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to shuffle their discard pile into their deck',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.action.choosePlayerToShuffleDiscard' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]?.playerId ?? currentPlayerId)
      const movedCount = target.discard.length
      shufflePlayerDiscardIntoDeck(g, target)
      messages.push(logMessage(g, `${target.mageType} shuffles their discard pile into their deck`,
        'log.extraE.shuffleDiscardIntoDeck', { playerMageType: target.mageType }))
      if (movedCount > 0) addRemainingEffects(resolution, [{ kind: 'await_card_motions' }])
      continue
    }

    if (effect.kind === 'destroy_top_cards') {
      const targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'self')
      if (targets.length > 1) {
        const decision = createDecision(g, 'Choose a player to destroy cards from their deck',
          'select_player_target', { targets }, resolution.sourceCardId,
          { key: 'engine.action.choosePlayerToDestroyFromDeck' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const target = getPlayer(g, targets[0]?.playerId ?? currentPlayerId)
      ensurePlayerCollections(target)
      const destroyed: string[] = []
      for (let index = 0; index < Math.max(0, effect.amount); index++) {
        if (target.deck.length === 0 && target.discard.length > 0) {
          preparePlayerDeckForRevealWithInstances(g, target, 1)
        }
        const deck = getPlayerCardInstanceZone(g, target.id, 'deck')
        const cardId = destroyCardFromZone(g, deck, 0)
        if (!cardId) break
        destroyed.push(cardId)
      }
      messages.push(logMessage(g, `${target.mageType} destroys ${destroyed.length} card(s) from the top of their deck`,
        'log.cards.destroyFromDeck', { playerMageType: target.mageType, count: destroyed.length }))
      if (destroyed.length > 0) addRemainingEffects(resolution, [{ kind: 'await_card_motions' }])
      const triggerEffects = destroyedCardTriggerEffects(
        destroyed.map(cardId => ({ cardId, destroyedByPlayerId: target.id })),
        undefined,
        captureEffectContext(resolution),
      )
      if (triggerEffects.length > 0) addRemainingEffects(resolution, triggerEffects)
      continue
    }

    if (effect.kind === 'discard_prepped_spells') {
      let targets = getEffectPlayerTargets(g, resolution, currentPlayerId, effect.target ?? 'any_player', effect.selection)
      if (effect.destroy && effect.amount === 'all' && effect.selection === 'most_prepped_spells' &&
        (effect.target ?? 'any_player') === 'any_player') {
        const allChoices = getPreppedSpellChoices(g)
        const withSpells = targets.filter(target =>
          allChoices.some(choice => choice.playerId === target.playerId))
        if (withSpells.length > 0) targets = withSpells
        if (resolution.selectedActionPlayerId) {
          targets = targets.filter(target => target.playerId === resolution.selectedActionPlayerId)
        } else if (targets.length > 1) {
          const decision = createDecision(g,
            'Choose the player with the most prepped spells to destroy their prepped spells',
            'select_player_target', { targets }, resolution.sourceCardId,
            { key: 'engine.wayward.shunt.choosePlayer' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
      }
      let candidates = getPreppedSpellChoices(g).filter(choice => targets.some(target => target.playerId === choice.playerId))
      candidates = candidates.filter(choice =>
        (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) >= (effect.minCost ?? 0))
      if (effect.prepAlignment) {
        const rules = activeNemesisRules(g)
        candidates = candidates.filter(choice =>
          rules?.isSpellAligned?.(g, choice, { kind: 'nemesis', id: 'nemesis', label: 'Nemesis' }) === (effect.prepAlignment === 'aligned'))
      }
      const amount = effect.amount === 'all' ? candidates.length : Math.min(Math.max(0, effect.amount), candidates.length)
      if (amount === 0) {
        messages.push(logMessage(g, 'No eligible prepped spell is available',
          'log.extraE.noEligiblePreppedSpell'))
        resolution.selectedActionPlayerId = undefined
        continue
      }

      if (effect.amount === 'all') {
        const discarded = discardPreppedSpellChoices(g, candidates, false, effect.destroy === true)
        if (discarded.length > 0) messages.push(logMessage(g, `Discarded prepped spell(s): ${discarded.join(', ')}`,
          'log.cards.discardPrep', { cards: candidates.map(choice => choice.cardId).join(',') }))
        resolution.selectedActionPlayerId = undefined
        continue
      }

      if (effect.mostExpensive) {
        // "Most expensive" means the requested number of cards by descending
        // cost. If the cutoff is tied, pause so the player can confirm the
        // complete selection; never alter the board before that confirmation.
        const ordered = [...candidates].sort((a, b) =>
          (getPreppedSpellCost(g, b.playerId, b.breachIndex, b.spellIndex) ?? 0) -
          (getPreppedSpellCost(g, a.playerId, a.breachIndex, a.spellIndex) ?? 0))
        const cutoffCost = getPreppedSpellCost(g, ordered[amount - 1]!.playerId, ordered[amount - 1]!.breachIndex, ordered[amount - 1]!.spellIndex) ?? 0
        const required = ordered.filter(choice => (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) > cutoffCost)
        const cutoffChoices = ordered.filter(choice => (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) === cutoffCost)
        const remaining = amount - required.length
        if (cutoffChoices.length > remaining) {
          const decision = createDecision(g, `Choose ${amount} prepped spell(s) to discard`,
            'select_prepped_spells', {
              candidates: ordered.filter(choice =>
                (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) >= cutoffCost),
              min: amount,
              max: amount,
              requiredChoices: required,
            }, resolution.sourceCardId,
            { key: 'engine.action.choosePreppedSpellsToDiscard', params: { count: amount } },
          )
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }

        const chosenSpells = ordered.slice(0, amount)
        const discarded = discardPreppedSpellChoices(g, chosenSpells, false, effect.destroy === true)
        if (discarded.length > 0) messages.push(logMessage(g, `Discarded prepped spell(s): ${discarded.join(', ')}`,
          'log.cards.discardPrep', { cards: chosenSpells.map(choice => choice.cardId).join(',') }))
        resolution.selectedActionPlayerId = undefined
        continue
      }

      if (amount === 0) continue
      if (candidates.length > amount || amount > 1) {
        const decision = createDecision(g, `Choose ${amount} prepped spell(s) to discard`,
          'select_prepped_spells', { candidates, min: amount, max: amount }, resolution.sourceCardId,
          { key: 'engine.action.choosePreppedSpellsToDiscard', params: { count: amount } },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const chosenSpell = candidates[0]!
      const discarded = discardPreppedSpellChoices(g, [chosenSpell], false, effect.destroy === true)
      if (discarded.length > 0) messages.push(logMessage(g, `Discarded prepped spell ${discarded[0]}`,
        'log.cards.discardPrep', { cards: chosenSpell.cardId }))
      resolution.selectedActionPlayerId = undefined
      continue
    }

    if (effect.kind === 'discard_prepped_spells_collectively') {
      const candidates = getPreppedSpellChoices(g)
      const amount = Math.min(Math.max(0, effect.amount), candidates.length)
      if (amount === 0) {
        messages.push(logMessage(g, 'No prepped spells are available to discard collectively',
          'log.extraE.noPreppedSpellsToDiscardCollectively'))
        continue
      }
      if (!effect.mostExpensive) {
        if (candidates.length === amount) {
          const discarded = discardPreppedSpellChoices(g, candidates)
          messages.push(logMessage(g, `Players collectively discard prepped spell(s): ${discarded.join(', ')}`,
            'log.cards.collectivePrepped', { cards: candidates.map(choice => choice.cardId).join(',') }))
        } else {
          const decision = createDecision(g, `Choose ${amount} prepped spell(s) to discard collectively`,
            'select_prepped_spells', { candidates, min: amount, max: amount }, resolution.sourceCardId,
            { key: 'engine.action.choosePreppedSpellsToDiscardCollectively', params: { count: amount } })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
        continue
      }
      const ordered = [...candidates].sort((a, b) =>
        (getPreppedSpellCost(g, b.playerId, b.breachIndex, b.spellIndex) ?? 0) -
        (getPreppedSpellCost(g, a.playerId, a.breachIndex, a.spellIndex) ?? 0))
      const cutoffCost = getPreppedSpellCost(g, ordered[amount - 1]!.playerId,
        ordered[amount - 1]!.breachIndex, ordered[amount - 1]!.spellIndex) ?? 0
      const required = ordered.filter(choice =>
        (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) > cutoffCost)
      const tied = ordered.filter(choice =>
        (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) === cutoffCost)
      const remaining = amount - required.length
      if (tied.length > remaining) {
        const decision = createDecision(g, `Choose ${amount} prepped spell(s) to discard collectively`,
          'select_prepped_spells', {
            candidates: ordered.filter(choice =>
              (getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? 0) >= cutoffCost),
            min: amount,
            max: amount,
            requiredChoices: required,
          }, resolution.sourceCardId,
          { key: 'engine.action.choosePreppedSpellsToDiscardCollectively', params: { count: amount } },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const chosenSpells = ordered.slice(0, amount)
      const discarded = discardPreppedSpellChoices(g, chosenSpells)
      messages.push(logMessage(g, `Players collectively discard prepped spell(s): ${discarded.join(', ')}`,
        'log.cards.collectivePrepped', { cards: chosenSpells.map(choice => choice.cardId).join(',') }))
      continue
    }

    if (effect.kind === 'destroy_cards') {
      if (effect.source === 'self') {
        // During an on-cast effect, "self" means the spell being cast. The
        // sourceCardId can still belong to the relic or Mage ability that
        // initiated the cast, so the pending spell context must take priority.
        const pendingCast = resolution.pendingSpellCast?.cardId === resolution.sourceCardId
          ? resolution.pendingSpellCast
          : undefined
        const castOwner = pendingCast?.discard
          ? getPlayer(g, pendingCast.playerId)
          : undefined
        const castDiscardIndex = castOwner?.discard.findIndex(cardId => cardId === pendingCast?.cardId) ?? -1
        const castChoice = castOwner && pendingCast && castDiscardIndex >= 0
          ? {
              zone: 'discard' as CardZone,
              index: castDiscardIndex,
              cardId: castOwner.discard[castDiscardIndex]!,
              cardName: getCard(castOwner.discard[castDiscardIndex]!).name,
            }
          : undefined
        const sourcePlayerId = castOwner?.id ?? resolution.sourceCardOwnerId ?? currentPlayerId
        const selfChoice = castChoice
          ?? getZoneCards(getPlayer(g, sourcePlayerId), 'played_this_turn')
          .map((cardId, index) => ({ zone: 'played_this_turn' as CardZone, index, cardId, cardName: getCard(cardId).name }))
          .find(choice => choice.cardId === resolution.sourceCardId)
          ?? getCardChoices(g, sourcePlayerId, 'hand_or_discard')
            .find(choice => choice.cardId === resolution.sourceCardId)
        if (!selfChoice) {
          messages.push(logMessage(g, 'Source card is no longer available to destroy',
            'log.extraE.sourceCardUnavailableToDestroy'))
        } else {
          const message = destroyCard(g, sourcePlayerId, selfChoice)
          if (message) messages.push(message)
          const destroyed = message !== null && message !== 'Card not found' &&
            !message.startsWith('Card selection') && !message.endsWith('cannot be destroyed')
          if (destroyed) {
            const triggerEffects = destroyedCardTriggerEffects(
              [{ cardId: selfChoice.cardId, destroyedByPlayerId: sourcePlayerId }],
              effect.suppressSourceOnDestroy,
              captureEffectContext(resolution),
            )
            if (triggerEffects.length > 0) addRemainingEffects(resolution, triggerEffects)
          }
          resolution.lastSelectedCardCount = message ? 1 : 0
          resolution.lastSelectedCardCost = message ? getCard(selfChoice.cardId).cost : 0
        }
        continue
      }

      const source = effect.source as CardSelectionSource
      const targetContextPlayerId = effect.target === 'ally'
        ? resolution.sourcePlayerId ?? currentPlayerId
        : currentPlayerId
      const eligibleChoice = (choice: CardChoice) =>
        getCard(choice.cardId).cannotBeDestroyed !== true &&
        (!effect.discardTopOnly || choice.zone !== 'discard' || choice.index === 0) &&
        (!effect.cardType || getCard(choice.cardId).type === effect.cardType) &&
        (!effect.cardTypes || effect.cardTypes.includes(getCard(choice.cardId).type)) &&
        getCard(choice.cardId).cost >= (effect.minCost ?? 0)
      let targetRefs = getSelectedPlayerTargets(g, targetContextPlayerId, effect.target ?? 'self')
      if (effect.target && effect.target !== 'self') {
        targetRefs = targetRefs.filter(target =>
          getCardChoices(g, target.playerId, source).some(eligibleChoice))
      }
      if (targetRefs.length > 1) {
        const decision = createDecision(g, 'Choose a player to destroy a card', 'select_player_target',
          { targets: targetRefs }, resolution.sourceCardId,
          { key: 'engine.action.choosePlayerToDestroyCard' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const targetPlayerId = targetRefs[0]?.playerId ?? currentPlayerId
      resolution.effectPlayerId = targetPlayerId
      const candidates = getCardChoices(g, targetPlayerId, source).filter(eligibleChoice)
      const max = Math.min(Math.max(0, effect.maxAmount ?? 1), candidates.length)
      if (max === 0) {
        resolution.lastSelectedCardCount = 0
        resolution.lastSelectedCardCost = 0
        if (effect.restoreToSourceAfterSelection) {
          resolution.effectPlayerId = resolution.sourcePlayerId ?? currentPlayerId
        }
        messages.push(logMessage(g, 'No cards available to destroy',
          'log.extraE.noCardsAvailableToDestroy'))
        continue
      }
      const min = Math.min(Math.max(0, effect.minAmount ?? 0), max)
      const prompt = effect.prompt ?? (min > 0
        ? `Choose ${min} card(s) to destroy`
        : `Choose up to ${max} card(s) to destroy`)
      const decision = createDecision(g, prompt,
        'select_cards', {
          source, candidates, min, max,
          ...(source !== 'hand' && (effect.cardType !== undefined || effect.cardTypes !== undefined || effect.minCost !== undefined)
            ? { targetHighlight: 'choice' as const }
            : {}),
          layout: 'simple',
        }, resolution.sourceCardId,
        effect.promptKey ? { key: effect.promptKey, params: effect.promptParams }
          : effect.prompt != null ? undefined : {
            key: min > 0 ? 'engine.prompt.destroyCards' : 'engine.prompt.destroyUpTo',
            params: { count: min > 0 ? min : max },
          },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'discard_minion') {
      const candidates = matchingMinionsInPlay(g, effect.minionTags, effect.cardIds)
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No matching minion is in play',
          'log.extraE.noMatchingMinionInPlay'))
        continue
      }
      const requested = effect.amount === 'all'
        ? candidates.length
        : Math.max(0, Math.floor(effect.amount))
      const count = Math.min(requested, candidates.length)
      if (count <= 0) continue
      if (effect.amount === 'all' || count >= candidates.length) {
        for (const minion of [...candidates]) {
          if (g.nemesis.playArea.includes(minion)) messages.push(discardMinionCard(g, minion))
        }
        continue
      }
      const remaining = count - 1
      const choiceEffect: CardEffect = {
        kind: 'choose_one',
        prompt: 'Choose a minion to discard',
        promptKey: 'engine.wave1.hordeCrone.discardMinionPrompt',
        options: candidates.map(minion => {
          const instanceId = minion.instanceId ?? `${minion.cardId}:${minion.placedAt}`
          return {
            id: instanceId,
            label: getCard(minion.cardId).name,
            labelKey: 'engine.wave1.hordeCrone.discardMinionOption',
            labelParams: { card: minion.cardId },
            cardId: minion.cardId,
            effects: [
              { kind: 'discard_minion_instance', instanceId } satisfies CardEffect,
              ...(remaining > 0
                ? [{ ...effect, amount: remaining } satisfies CardEffect]
                : []),
            ],
          }
        }),
      }
      addRemainingEffects(resolution, [choiceEffect])
      continue
    }

    if (effect.kind === 'discard_minion_instance') {
      const minion = g.nemesis.playArea.find(card =>
        card.cardType === 'minion' &&
        (card.instanceId ?? `${card.cardId}:${card.placedAt}`) === effect.instanceId)
      if (!minion) {
        messages.push(logMessage(g, 'The selected minion is no longer in play',
          'log.extraE.noMatchingMinionInPlay'))
        continue
      }
      messages.push(discardMinionCard(g, minion))
      continue
    }

    if (effect.kind === 'shuffle_specific_discard_into_deck') {
      const moved = shuffleNemesisSpecificDeck(g)
      messages.push(logMessage(g, `Shuffled ${moved} card(s) from the ${specificDeckName(g)} discard pile into its deck`,
        'log.nemesisEffect.shuffleSpecificDiscard', {
          count: moved,
          deck: specificDeckName(g),
          deckOwner: g.nemesis.definitionId,
        }))
      continue
    }

    if (effect.kind === 'become_trogg_and_resolve') {
      const activeKey = g.nemesisResolution?.activeCardInstanceId
      const activeMinion = activeKey
        ? g.nemesis.playArea.find(card =>
          card.cardType === 'minion' &&
          (card.instanceId ?? `${card.cardId}:${card.placedAt}`) === activeKey)
        : undefined
      const minion = activeMinion ?? getSourceMinion(g, resolution.sourceCardId)
      if (!minion) {
        messages.push(logMessage(g, 'No source minion is in play to become a trogg',
          'log.extraE.noMatchingMinionInPlay'))
        continue
      }
      let tag = effect.minionTag
      if (!tag) {
        const tally = TROGG_MINION_TAGS.map(candidate => ({
          tag: candidate,
          count: countMinionsInPlay(g, [candidate]),
        }))
        const highest = Math.max(...tally.map(item => item.count))
        const winners = tally.filter(item => item.count === highest)
        if (winners.length > 1) {
          const choiceEffect: CardEffect = {
            kind: 'choose_one',
            prompt: 'Choose the trogg type Horde Hybrid becomes',
            promptKey: 'engine.wave1.hordeCrone.hybridTypePrompt',
            options: winners.map(item => ({
              id: item.tag,
              label: getCard(item.tag).name,
              labelKey: `engine.wave1.hordeCrone.hybridType.${item.tag}`,
              cardId: item.tag,
              effects: [{ kind: 'become_trogg_and_resolve', minionTag: item.tag } satisfies CardEffect],
            })),
          }
          addRemainingEffects(resolution, [choiceEffect])
          continue
        }
        tag = winners[0]!.tag
      }
      minion.minionTag = tag
      messages.push(logMessage(g, `${getCard(minion.cardId).name} becomes an ${getCard(tag).name}`,
        'log.nemesisEffect.becomesTrogg', {
          targetCardId: minion.cardId,
          troggCardId: tag,
        }))
      const troggDefinition = getCard(tag) as NemesisCardDef
      addRemainingEffects(resolution, nemesisEffectsFor(troggDefinition, 'immediately'))
      continue
    }

    if (effect.kind === 'resolve_placed_trogg_effects_again') {
      const tracked = resolution.trackedPlacedMinionInstanceIds ?? []
      resolution.trackedPlacedMinionInstanceIds = []
      resolution.trackPlacedMinions = false
      const replay: CardEffect[] = []
      for (const instanceId of tracked) {
        const minion = g.nemesis.playArea.find(card =>
          card.cardType === 'minion' &&
          (card.instanceId ?? `${card.cardId}:${card.placedAt}`) === instanceId)
        if (!minion) continue
        const definition = getCard(minion.cardId) as NemesisCardDef
        replay.push(...nemesisEffectsFor(definition, 'immediately'))
      }
      if (replay.length > 0) {
        addRemainingEffects(resolution, replay)
        messages.push(logMessage(g, 'Resolved the placed trogg effects one additional time',
          'log.nemesisEffect.resolvePlacedTroggAgain'))
      }
      continue
    }

    if (effect.kind === 'unleash_until_minion_count') {
      const count = countMinionsInPlay(g, effect.minionTags, effect.cardIds)
      if (count >= effect.targetCount) continue
      if (g.nemesis.strikeDeck.length + g.nemesis.strikeDiscard.length === 0) {
        messages.push(logMessage(g, `No card is available in the ${specificDeckName(g)}`,
          'log.extraB.noCardInSpecificDeck', {
            deck: specificDeckName(g),
            deckOwner: g.nemesis.definitionId,
          }))
        continue
      }
      addRemainingEffects(resolution, [{ kind: 'unleash' }, effect])
      continue
    }

    if (effect.kind === 'resolve_simultaneous_effects') {
      const groups = effect.groups.filter(group => group.effects.length > 0)
      if (groups.length === 0) continue
      if (groups.length === 1) {
        addRemainingEffects(resolution, groups[0]!.effects)
        continue
      }
      const decision = createDecision(g,
        'Choose the first simultaneous effect to resolve',
        'choose_one',
        {
          options: groups.map(group => ({
            id: group.id,
            label: `${group.sourceLabel}: ${group.effectLabel}`,
            labelParts: group.labelParts,
          })),
        },
        resolution.sourceCardId,
        { key: 'engine.action.chooseFirstSimultaneousEffect' },
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'choose_one') {
      if (effect.options.length === 0) continue
      const choicePlayerId = resolution.effectPlayerId ?? currentPlayerId
      const availableOptionIds = availableCardEffectOptionIds(effect.options, condition =>
        conditionMatches(g, choicePlayerId, condition, resolution))
      if (effect.options.length === 1) {
        const option = effect.options[0]!
        if (availableOptionIds.has(option.id)) {
          logNemesisResult(activeNemesisRules(g)?.autoSelectedOptionLog?.(g, effect, option))
          addRemainingEffects(resolution, option.effects)
        } else {
          messages.push(logMessage(g, 'No effect option is currently available',
            'log.extraE.noEffectOptionAvailable'))
        }
        continue
      }
      if (availableOptionIds.size === 1) {
        const onlyAvailableOption = effect.options.find(option => availableOptionIds.has(option.id))
        if (onlyAvailableOption?.autoSelectIfSoleAvailable) {
          logNemesisResult(activeNemesisRules(g)?.autoSelectedOptionLog?.(g, effect, onlyAvailableOption))
          addRemainingEffects(resolution, onlyAvailableOption.effects)
          continue
        }
      }
      const options: CardEffectOption[] = effect.options
      const decision = createDecision(g, effect.prompt, 'choose_one',
        {
          options: options.map(option => ({
            id: option.id,
            label: option.label,
            labelKey: option.labelKey,
            labelParams: option.labelParams,
            cardId: option.cardId,
            regionId: option.regionId,
            disabled: !availableOptionIds.has(option.id),
          })),
          layout: effect.layout,
        }, resolution.sourceCardId,
        effect.promptKey ? { key: effect.promptKey, params: effect.promptParams } : undefined,
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'choose_optional') {
      if (effect.skipIfUnavailable && (
        !optionalEffectAvailable(g, currentPlayerId, effect.effects, resolution.sourcePlayerId ?? currentPlayerId, resolution) ||
        (effect.acceptCondition !== undefined &&
          !conditionMatches(g, currentPlayerId, effect.acceptCondition, resolution))
      )) {
        resolution.lastOptionalAccepted = false
        messages.push(logMessage(g, 'This optional effect is unavailable',
          'log.extraE.optionalEffectUnavailable'))
        continue
      }
      const acceptDisabled = Boolean(
        (effect.acceptCondition !== undefined &&
          !conditionMatches(g, currentPlayerId, effect.acceptCondition, resolution)) ||
        (effect.disableIfUnavailable &&
          !optionalEffectAvailable(g, currentPlayerId, effect.effects, resolution.sourcePlayerId ?? currentPlayerId, resolution)),
      )
      const decision = createDecision(g, effect.prompt, 'choose_optional',
        {
          accept: { id: 'accept', label: 'Yes', labelKey: 'engine.option.yes', disabled: acceptDisabled },
          skip: { id: 'skip', label: 'No', labelKey: 'engine.option.no' },
        }, resolution.sourceCardId,
        effect.promptKey ? { key: effect.promptKey, params: effect.promptParams } : undefined,
      )
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'modify_next_breach_cost') {
      const amount = Math.max(0, effect.amount)
      if (amount > 0 && effect.actions.length > 0) {
        getPlayerTurnEffects(p).nextBreachCostReductions.push({ amount, actions: [...effect.actions] })
        messages.push(logMessage(g, `Next ${effect.actions.join('/')} breach action costs ${amount} less Aether`,
          'log.extraE.nextBreachActionCostReduction', { actions: effect.actions.join('/'), amount }))
      }
      continue
    }

    if (effect.kind === 'set_prep_limit') {
      const turnEffects = getPlayerTurnEffects(p)
      const limit = effect.amount === 'unlimited' ? 'unlimited' : Math.max(1, effect.amount)
      if (effect.breachIndices?.length) {
        turnEffects.prepSpellLimitByBreach ??= {}
        for (const breachIndex of effect.breachIndices) {
          turnEffects.prepSpellLimitByBreach[breachIndex] = limit
        }
        const breachLabels = effect.breachIndices.map(index => `Breach ${toRoman(index)}`).join(' and ')
        messages.push(logMessage(g, limit === 'unlimited'
          ? `Any number of spells may be prepped on ${breachLabels} this turn`
          : `Up to ${limit} spells may be prepped on ${breachLabels} this turn`,
        limit === 'unlimited' ? 'log.extraE.anySpellsPrepBreaches' : 'log.extraE.upToSpellsPrepBreaches',
        { breaches: effect.breachIndices.map(index => toRoman(index)).join(','), limit }))
      } else {
        turnEffects.prepSpellLimit = limit
        turnEffects.prepSpellLimitByBreach = {}
        messages.push(logMessage(g, limit === 'unlimited'
          ? 'Any number of spells may be prepped on each breach this turn'
          : `Up to ${limit} spells may be prepped on each breach this turn`,
        limit === 'unlimited' ? 'log.extraE.anySpellsPrepEachBreach' : 'log.extraE.upToSpellsPrepEachBreach',
        { limit }))
      }
      continue
    }

    if (effect.kind === 'return_card_to_hand') {
      const candidates = getCardChoices(g, currentPlayerId, effect.source)
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No played gem is available to return',
          'log.extraE.noPlayedGemToReturn'))
        continue
      }
      if (candidates.length > 1) {
        const decision = createDecision(g, 'Choose a played gem to return to your hand', 'select_cards',
          { source: effect.source, candidates, min: 1, max: 1 }, resolution.sourceCardId,
          { key: 'engine.action.choosePlayedGemToReturn' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const returned = returnSelectedCard(g, currentPlayerId, candidates[0]!)
      if (returned) messages.push(logMessage(g, `Returned ${getCard(returned).name} to hand`,
        'log.extraE.returnedCardToHand', { targetCardId: returned }))
      continue
    }

    if (effect.kind === 'prep_gained_spell') {
      const prepSourceId = resolution.sourcePlayerId ?? currentPlayerId
      const candidates = getGainedSpellBreachChoices(
        g, resolution, prepSourceId, effect.target, effect.openedOnly === true,
      )
      if (candidates.length === 0) {
        messages.push(logMessage(g, 'No eligible opened Breach is available for the gained spell',
          'log.s1.noOpenedBreachForGainedSpell'))
        continue
      }
      if (candidates.length > 1) {
        const decision = createDecision(g,
          'Choose an opened Breach for the gained spell', 'select_breach',
          { candidates }, resolution.sourceCardId,
          { key: 'engine.s1.prepGainedSpell.chooseBreach' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      const message = prepGainedSpellToBreach(g, resolution, candidates[0]!, effect.openedOnly === true)
      if (message) messages.push(message)
      continue
    }

    if (effect.kind === 'resolve_spell_damage_bonus') {
      const pending = resolution.pendingSpellCast
      const bonus = (resolution.spellDamageBonus ?? 0) + (resolution.spellAdditionalDamageBonus ?? 0)
      // A chosen Cast branch can contain no damage effect at all. Treat that
      // cast as one zero-base damage instance so its Breach/other cast bonus
      // still resolves through the regular target and damage rules.
      if (pending && !pending.fallbackDamageAttempted &&
        (pending.damageInstancesResolved ?? 0) === 0 && bonus > 0) {
        pending.fallbackDamageAttempted = true
        addRemainingEffects(resolution, [
          { kind: 'deal_damage', amount: 0, target: 'nemesis_or_minion' },
          effect,
        ])
        continue
      }
      // Damage bonuses modify damage explicitly dealt by the spell. They do
      // not create a second damage event if the spell already resolved one.
      resolution.spellDamageBonus = undefined
      resolution.spellAdditionalDamageBonus = undefined
      resolution.effectPlayerId = undefined
      continue
    }

    if (effect.kind === 'place_cast_spell_in_ally_hand') {
      const pending = resolution.pendingSpellCast
      if (!pending) {
        messages.push(logMessage(g, 'No Transfer spell is pending',
          'log.extraE.noTransferSpellPending'))
        continue
      }
      const casterPlayerId = pending.casterPlayerId ?? pending.playerId
      const allies = getPlayerTargets(g, casterPlayerId, 'ally')
      if (allies.length === 0) {
        pending.destinationPlayerId = pending.playerId
        messages.push(logMessage(g, 'No ally is available; the Transfer spell returns to its owner',
          'log.extraE.noAllyTransferReturnsToOwner'))
        continue
      }
      if (allies.length > 1) {
        const decision = createDecision(g, 'Choose an ally to receive the Transfer spell',
          'select_player_target', { targets: allies }, resolution.sourceCardId,
          { key: 'engine.action.chooseAllyForTransferSpell' })
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      pending.destinationPlayerId = allies[0]!.playerId
      messages.push(logMessage(g, `Transfer spell will return to ${getPlayer(g, allies[0]!.playerId).mageType}'s hand`,
        'log.extraE.transferSpellReturns', { playerMageType: getPlayer(g, allies[0]!.playerId).mageType }))
      continue
    }

    if (effect.kind === 'resolve_spell_cast_destination') {
      const pending = resolution.pendingSpellCast
      if (!pending) continue
      const pendingCard = getCard(pending.cardId)
      if (pendingCard.spellCastDestination !== 'destroy_or_any_player_discard_top') continue
      const decision = createDecision(g,
        "Destroy this spell or place it on top of any player's discard pile?", 'choose_one', {
          options: [
            { id: 'destroy', label: 'Destroy this spell', labelKey: 'engine.wave1.disintegratingScythe.destroyOption' },
            {
              id: 'discard_top',
              label: "Place it on top of any player's discard pile",
              labelKey: 'engine.wave1.disintegratingScythe.discardTopOption',
            },
          ],
          layout: 'two-button-choice',
        }, resolution.sourceCardId, { key: 'engine.wave1.disintegratingScythe.prompt' })
      messages.push(...pauseEffect(g, resolution, effect, decision))
      return messages
    }

    if (effect.kind === 'finalize_spell_cast') {
      const pending = resolution.pendingSpellCast
      if (pending) {
        const owner = getPlayer(g, pending.playerId)
        const breach = owner.breaches.find(item => item.index === pending.breachIndex)
        if ((pending.transferToAlly || pending.returnToCasterHand) && breach) {
          const source = getBreachCardInstanceZone(g, pending.playerId, pending.breachIndex)
          const instanceId = ensurePendingSpellCastInstanceId(g, pending) ?? null
          const spellIndex = instanceId
            ? source.instanceIds.indexOf(instanceId)
            : pending.spellIndex
          if (spellIndex >= 0 && source.cards[spellIndex] === pending.cardId) {
            const destinationPlayerId = pending.transferToAlly
              ? pending.destinationPlayerId ?? pending.playerId
              : pending.casterPlayerId ?? pending.playerId
            const hand = getPlayerCardInstanceZone(g, destinationPlayerId, 'hand')
            moveCardBetweenZones(g, source, spellIndex, hand, hand.cards.length, 'return', {
              handPreppedSpellInstanceId: instanceId,
            })
          }
        }
      }
      const continuedSelection = resolution.preppedSpellSelectionStack?.pop()
      resolution.selectedPreppedSpell = continuedSelection ?? undefined
      clearPendingSpellCast(resolution)
      continue
    }

    if (effect.kind === 'cast_prepped_spell') {
      let choice = resolution.selectedPreppedSpell
      if (effect.source === 'any_prepped_spell' || effect.source === 'prepped_spell_prepped_this_turn') {
        if (!choice) {
          let candidates = getPreppedSpellChoices(g)
          if (effect.source === 'prepped_spell_prepped_this_turn') {
            candidates = candidates.filter(candidate => {
              const owner = getPlayer(g, candidate.playerId)
              const breach = owner.breaches.find(item => item.index === candidate.breachIndex)
              return breach?.preppedThisTurn?.[candidate.spellIndex] === true
            })
          }
          const casterId = resolution.sourcePlayerId ?? effectPlayerId(g, resolution)
          if (effect.ownerScope === 'ally') {
            candidates = candidates.filter(candidate => isAlly(g, casterId, candidate.playerId))
          } else if (effect.ownerScope === 'self') {
            candidates = candidates.filter(candidate => candidate.playerId === casterId)
          }
          if (effect.excludeSourceCard) {
            const sourceCast = resolution.pendingSpellCast
            candidates = candidates.filter(candidate => sourceCast
              ? !(candidate.playerId === sourceCast.playerId &&
                candidate.breachIndex === sourceCast.breachIndex &&
                candidate.spellIndex === sourceCast.spellIndex &&
                candidate.cardId === sourceCast.cardId)
              : candidate.cardId !== resolution.sourceCardId)
          }
          if (effect.minCost !== undefined || effect.maxCost !== undefined) {
            candidates = candidates.filter(candidate => {
              const cost = getPreppedSpellCost(g, candidate.playerId, candidate.breachIndex, candidate.spellIndex)
              return cost !== null && (effect.minCost === undefined || cost >= effect.minCost) &&
                (effect.maxCost === undefined || cost <= effect.maxCost)
            })
          }
          if (effect.excludeSourceCard && resolution.pendingSpellCast) {
            const pending = resolution.pendingSpellCast
            candidates = candidates.filter(candidate => !(
              candidate.playerId === pending.playerId &&
              candidate.breachIndex === pending.breachIndex &&
              candidate.spellIndex === pending.spellIndex
            ))
          }
          if (candidates.length === 0) {
            messages.push(logMessage(g, 'No prepped spell is available',
              'log.extraE.noPreppedSpellAvailable'))
            continue
          }
          const decision = effect.allowSkip
            ? createDecision(g, 'Choose a prepped spell to cast, or skip', 'select_prepped_spells',
              { candidates, min: 0, max: 1, confirmSelection: true }, resolution.sourceCardId,
              { key: 'engine.action.choosePreppedSpellOrSkip' })
            : createDecision(g, 'Choose a prepped spell to cast', 'select_prepped_spell',
              { candidates }, resolution.sourceCardId,
              { key: 'engine.action.choosePreppedSpell' })
          messages.push(...pauseEffect(g, resolution, effect, decision))
          return messages
        }
      }
      if (!choice) {
        messages.push(logMessage(g, 'No prepped spell has been selected',
          'log.extraE.noPreppedSpellSelected'))
        continue
      }
      const confirmed = resolution.confirmedPreppedSpell
      const sameChoice = confirmed &&
        confirmed.playerId === choice.playerId &&
        confirmed.breachIndex === choice.breachIndex &&
        confirmed.spellIndex === choice.spellIndex &&
        confirmed.cardId === choice.cardId
      if (!sameChoice) {
        const decision = createDecision(g, 'Choose a prepped spell to cast', 'select_prepped_spell',
          { candidates: [choice], repeat: effect.repeatConfirmation === true }, resolution.sourceCardId,
          { key: 'engine.action.choosePreppedSpell' },
        )
        messages.push(...pauseEffect(g, resolution, effect, decision))
        return messages
      }
      resolution.confirmedPreppedSpell = undefined
      // Save the selection that was active before this cast. Cast effects can
      // be nested (for example Debug Tools -> Infernal Cascade -> another
      // prepped spell), so each finalize step restores its own prior value.
      resolution.preppedSpellSelectionStack ??= []
      resolution.preppedSpellSelectionStack.push(resolution.selectedPreppedSpell ?? null)
      // A selected spell is scoped to this cast effect. Do not let the
      // selection from a generic/debug cast leak into an on-cast effect that
      // asks for another prepped spell. Repeated casts intentionally retain
      // the choice until the repeat has been confirmed.
      if (effect.source !== 'any_prepped_spell' || (effect.times ?? 1) <= 1) {
        resolution.selectedPreppedSpell = undefined
      } else if ((effect.times ?? 1) > 1) {
        resolution.selectedPreppedSpell = choice
        resolution.confirmedPreppedSpell = choice
      }
      const spellOwner = getPlayer(g, choice.playerId)
      const breach = spellOwner.breaches.find(item => item.index === choice.breachIndex)
      if (!breach || breach.prepSpells[choice.spellIndex] !== choice.cardId) {
        messages.push(logMessage(g, 'The selected prepped spell is no longer available',
          'log.extraE.selectedPreppedSpellUnavailable'))
        continue
      }
      const card = getCard(choice.cardId)
      const faceDown = isFaceDownPreppedSpell(breach, choice.spellIndex)
      if (card.type !== 'spell' && !faceDown) {
        messages.push(logMessage(g, 'The selected card is not a spell',
          'log.extraE.selectedCardNotSpell'))
        continue
      }
      // A spell may be prepped by another player. The Mage who initiated this
      // cast effect is still its caster, even if an earlier effect temporarily
      // changed effectPlayerId to a target Mage.
      const casterPlayerId = resolution.sourcePlayerId ?? effectPlayerId(g, resolution)
      const outerContext = captureEffectContext(resolution)
      const source = getBreachCardInstanceZone(g, choice.playerId, choice.breachIndex)
      const partnerIndex = choice.partnerBreachIndex ?? getDualBreachPartnerIndex(breach, choice.spellIndex)
      const partner = partnerIndex !== undefined
        ? spellOwner.breaches.find(item => item.index === partnerIndex)
        : undefined
      const transferBreach = !effect.returnToCasterHand
        ? [breach, partner].find(item => item !== undefined && item.special === 'transfer' && item.opened)
        : undefined
      resolution.pendingSpellCast = {
        playerId: choice.playerId,
        casterPlayerId,
        breachIndex: choice.breachIndex,
        spellIndex: choice.spellIndex,
        cardId: choice.cardId,
        instanceId: source.instanceIds[choice.spellIndex],
        ...(partner ? { partnerBreachIndex: partner.index } : {}),
        discard: effect.discard !== false && !effect.returnToCasterHand && !transferBreach,
        transferToAlly: !!transferBreach,
        returnToCasterHand: effect.returnToCasterHand,
        faceDown,
      }
      ensurePendingSpellCastInstanceId(g, resolution.pendingSpellCast)
      resolution.sourcePlayerId = casterPlayerId
      resolution.sourceCardOwnerId = choice.playerId
      resolution.sourceCardId = choice.cardId
      const caster = getPlayer(g, casterPlayerId)
      caster.spellsCastThisTurn = (caster.spellsCastThisTurn ?? 0) + 1
      if (getCard(choice.cardId).trackCastsThisTurn) {
        caster.cardCastCountsThisTurn ??= {}
        caster.cardCastCountsThisTurn[choice.cardId] = (caster.cardCastCountsThisTurn[choice.cardId] ?? 0) + 1
      }
      discardPendingSpellCast(g, resolution)
      resolution.pendingSpellCast.casterPlayerId = casterPlayerId
      resolution.effectPlayerId = casterPlayerId
      const spellCost = getPreppedSpellCost(g, choice.playerId, choice.breachIndex, choice.spellIndex) ?? card.cost
      resolution.spellDamageBonus = spellBreachDamageBonus(breach) +
        (partner ? spellBreachDamageBonus(partner) : 0) +
        turnSpellDamageBonus(g, casterPlayerId, spellCost)
      resolution.spellAdditionalDamageBonus = Math.max(0, effect.bonusDamage ?? 0)
      const spellContext = captureEffectContext(resolution)
      const spellEffects: CardEffect[] = faceDown
        ? [{ kind: 'deal_damage', amount: 2, target: 'nemesis_or_minion' } satisfies CardEffect]
        : matchingBlocks(choice.cardId, choice.playerId, g, { kind: 'on_cast' }, undefined,
          casterPlayerId, undefined, casterPlayerId).flatMap(block => contextualizeCardEffectBlock(
            block, choice.cardId, choice.playerId, casterPlayerId, spellContext,
          ))
      const afterSpellCastEffects = resolveSimultaneousEffectGroups([
        ...breachOnCastEffects(g, spellOwner, breach, casterPlayerId, spellContext),
        ...(partner ? breachOnCastEffects(g, spellOwner, partner, casterPlayerId, spellContext) : []),
      ])
      addRemainingEffects(resolution, [
        ...spellEffects,
        ...afterSpellCastEffects,
        ...(resolution.pendingSpellCast.transferToAlly ? [{ kind: 'place_cast_spell_in_ally_hand' } satisfies CardEffect] : []),
        { kind: 'resolve_spell_damage_bonus' },
        ...(card.spellCastDestination === 'destroy_or_any_player_discard_top' && resolution.pendingSpellCast.discard
          ? [{ kind: 'resolve_spell_cast_destination' } satisfies CardEffect]
          : []),
        { kind: 'finalize_spell_cast' },
        outerContext,
        ...((effect.times ?? 1) > 1
          ? [{
            ...effect,
            times: effect.times! - 1,
            // `discard: false` is an exception for this cast only. A repeated
            // cast is a new cast and therefore uses the normal discard rule.
            discard: effect.discard === false ? undefined : effect.discard,
            // Every repeated cast needs a fresh player confirmation, even if
            // the original effect did not opt into the older flag explicitly.
            repeatConfirmation: true,
          }]
          : []),
      ])
      if ((effect.times ?? 1) > 1) {
        // The next cast is still the same selected card, but it must be
        // explicitly confirmed by the player before resolving.
        resolution.confirmedPreppedSpell = undefined
      }
      messages.push(logMessage(g, `Cast ${card.name}${effect.discard === false ? ' without discarding it' : ''}`,
        effect.discard === false ? 'log.cards.castKeep' : 'log.cards.cast', { targetCardId: choice.cardId }))
      continue
    }
  }

  if (!g.gameOver && resolution.afterAbilityPlayerId && resolution.remainingEffects.length === 0) {
    const abilityPlayerId = resolution.afterAbilityPlayerId
    resolution.afterAbilityPlayerId = undefined
    resolution.effectPlayerId = abilityPlayerId
    const effects = collectPlayerCardTriggerEffects(
      g, { kind: 'on_ability_resolved' }, abilityPlayerId, captureEffectContext(resolution),
    )
    if (effects.length > 0) {
      addRemainingEffects(resolution, effects)
      return [...messages, ...runEffectResolution(g, resolution)]
    }
  }

  clearPendingSpellCast(resolution)

  if (resolution.nemesisResume && g.currentTurn === 'nemesis' && g.nemesisResolution) {
    // This also handles a final effect that ends the game, where the normal
    // Nemesis continuation is intentionally not started.
    discardCompletedNemesisCard(g, g.nemesisResolution)
  }
  g.pendingEffect = null
  if (!g.gameOver && resolution.nemesisResume && g.currentTurn === 'nemesis' && g.nemesisResolution) {
    return [...messages, ...advanceNemesisTurn(g)]
  }
  return messages
}
}
