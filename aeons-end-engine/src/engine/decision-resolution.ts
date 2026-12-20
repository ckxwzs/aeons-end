import type {
  CardChoice, CardEffect, CardSelectionSource, DamageTargetDecisionContinuation,
  DamageTargetRef, GameState, PendingDecisionAnswer,
} from '../types'
import { getCard, getStartingSupplyPileCount, MAGES } from '../data'
import { isPresentBreach } from './breaches'
import { fixedDevourMarketPiles, marketPileChoices } from '../nemesis/market'
import { shuffle } from './decks'
import { gameRandom } from './random'
import { createCardInstance, ensureCardInstanceZone } from './card-instances'
import {
  createCardInZone, destroyCardFromZone, destroySelectedPlayerCards, findCardInstanceInPlayerZones,
  getBreachAttachedRelicZone, getBreachCardInstanceZone,
  getNemesisCardInstanceZone, getPlayerCardInstanceZone, moveCardBetweenZones,
  moveCardToTemporary, moveSelectedPlayerCards, placeTemporaryCardInZone, recordCardMove,
} from './card-movement'
import { MAX_PULSE_TOKENS, createPreppedSpellInstanceId, ensurePlayerCollections, getPlayerTurnEffects } from './player-state'
import {
  getPlayer, putPlayerCardInDeck, putPlayerDeckInstancesOnTop,
  rememberOwnedTrinketInstance,
  takePlayerDeckInstancesAt,
} from './zones'
import {
  effectTargetPlayerId, gainLife, getDamageAllocationMinimums, getDamageTargets, getEffectPlayerTargets, getPlayerTargets,
  getSelectedDamagePlayerTargets, getSelectedPlayerTargets, getSourceMinion, isAlly,
  retainFullyResolvableOrMaximumTargets,
} from './targets'
import { availableCardEffectOptionIds } from './effect-conditions'
import { logMessage } from './action-log'
import { sufferPlayerDamageWithTriggers } from './combat'
import { getGainedSpellBreachChoices, prepGainedSpellToBreach } from './gained-spell-prep'
import type { DecisionResolutionServices } from '../engine'
import { moveStartingSupplyCardToExiledPile } from '../nemesis/the-timeless'
import { destroyedCardTriggerEffects } from './destroy-triggers'

function orderedByZoneRemoval(choices: CardChoice[]): CardChoice[] {
  const grouped = new Map<string, CardChoice[]>()
  for (const choice of choices) {
    const group = grouped.get(choice.zone) ?? []
    group.push(choice)
    grouped.set(choice.zone, group)
  }
  return [...grouped.values()].flatMap(group => [...group].sort((a, b) => b.index - a.index))
}

export function createDecisionResolver(services: DecisionResolutionServices) {
  const {
    addRemainingEffects,
    amountValue,
    applyFreeBreachFocus,
    applySpellDamageBonus,
    canConjureToBreach,
    captureEffectContext,
    cardChoiceMatches,
    cardNameMatchesAny,
    checkGameOver,
    checkPlayerDeath,
    collectBreachOpenedEffects,
    conditionMatches,
    contextualizeCardEffectBlock,
    continueNemesisDiscard,
    createDecision,
    damageEffectAmountValue,
    dealDamage,
    dealNemesisTargetDamage,
    destroyExhaustedBreach,
    devourMarketPile,
    discardCollectiveCards,
    discardPreppedSpellChoices,
    discardSelectedCards,
    drawCardsForPlayer,
    effectPlayerId,
    ensureTrinketDeckState,
    gainCard,
    gainPulseTokens,
    gainSwapZoneCard,
    getBreachChoices,
    getCardChoices,
    getExhaustBreachChoices,
    getMarketCardCost,
    getNemesisDefinition,
    getPreppedSpellCost,
    getSupplyPileGainEffects,
    losePulseTokens,
    matchingBlocks,
    moveGainedSupplyCardToDeck,
    pauseEffect,
    pauseRevealTopCard,
    pendingDecision,
    playerCardPowerTokenCount,
    putPlayerCardIntoPlay,
    queuePlayerExhaustion,
    recallBlockMarker,
    resolveMageSetups,
    rememberSpecificDeckCard,
    rememberSpecificDeckTop,
    resetBreachToStartingPosition,
    resolveDividedDamageAllocationAction,
    returnSelectedCard,
    runEffectResolution,
    selectedChoicesAreCurrent,
    selectedCollectiveCardsAreCurrent,
    setPendingDecision,
    setPlayerCardSupplyTarget,
    sufferPlayerDamage,
    toRoman,
  } = services
  const specificDeckName = (g: GameState) =>
    getNemesisDefinition(g.nemesis.definitionId)?.specificDeckName ?? 'Nemesis specific deck'

function resolvePendingDecision(
  g: GameState, decisionId: string, answer: PendingDecisionAnswer,
): string[] {
  const decision = g.pendingDecision

  function pauseForOracleNemesisTargetWarning(
    resumeDecision: DamageTargetDecisionContinuation,
    target: DamageTargetRef,
  ): boolean {
    const spellCardId = g.pendingEffect?.pendingSpellCast?.cardId
    const damageAllowedSpellIds = getNemesisDefinition(g.nemesis.definitionId)?.damageOnlyFromCardIds
    if (target.kind !== 'nemesis' || g.nemesis.type !== 'oracle_of_filth' ||
      g.oracleOfFilthDamageTargetWarningConfirmed || !spellCardId || getCard(spellCardId).type !== 'spell' ||
      damageAllowedSpellIds?.includes(spellCardId)) {
      return false
    }
    g.pendingDecision = createDecision(
      g,
      'All non-Vortex Blast spell cards deal 0 damage to the Nemesis. Are you sure you want to target the Nemesis?',
      'confirm_oracle_nemesis_damage_target',
      { target, resumeDecision },
      g.pendingEffect?.sourceCardId,
      { key: 'engine.prompt.confirmOracleNemesisDamage' },
    )
    return true
  }

  if (decision?.kind === 'confirm_oracle_nemesis_damage_target') {
    if (decision.id !== decisionId || answer.kind !== 'confirm_oracle_nemesis_damage_target') {
      return [logMessage(g, 'Invalid Nemesis damage target confirmation', 'log.decisionError.invalidOracleTargetConfirmation')]
    }
    const resumeDecision = decision.resumeDecision
    const stillAvailable = decision.target.kind === 'nemesis' &&
      resumeDecision.targets.some(target => target.kind === 'nemesis' && target.id === decision.target.id)
    if (!stillAvailable || !g.pendingEffect ||
      (g.pendingEffect.awaiting?.kind !== 'deal_damage' &&
        g.pendingEffect.awaiting?.kind !== 'deal_damage_divided')) {
      return [logMessage(g, 'The Nemesis damage target is no longer available', 'log.decisionError.nemesisDamageTargetUnavailable')]
    }
    if (!answer.accepted) {
      g.pendingDecision = resumeDecision
      return [logMessage(g, 'Nemesis damage target selection cancelled', 'log.decisionError.oracleTargetCancelled')]
    }
    g.oracleOfFilthDamageTargetWarningConfirmed = true
    g.pendingDecision = resumeDecision
    if (resumeDecision.kind === 'select_damage_target') {
      return resolvePendingDecision(g, resumeDecision.id, {
        kind: 'select_damage_target', target: decision.target,
      })
    }
    return resolvePendingDecision(g, resumeDecision.id, {
      kind: 'allocate_divided_damage', action: 'add', targetId: decision.target.id,
    })
  }

  if (decision?.kind === 'select_damage_target' && answer.kind === 'select_damage_target') {
    if (decision.id !== decisionId) return [logMessage(g, 'Stale card decision', 'log.decisionError.staleCardDecision')]
    const target = decision.targets.find(candidate => candidate.id === answer.target.id)
    if (!target) return [logMessage(g, 'Invalid damage target', 'log.decisionError.invalidDamageTarget')]
    if (pauseForOracleNemesisTargetWarning(decision, target)) {
      return [logMessage(g, 'Confirmation required before targeting the Nemesis', 'log.decisionError.confirmationRequiredNemesisTarget')]
    }
  }

  if (decision?.kind === 'allocate_divided_damage') {
    if (decision.id !== decisionId || answer.kind !== 'allocate_divided_damage') {
      return [logMessage(g, 'Invalid divided damage allocation action', 'log.decisionError.invalidDividedDamageAllocation')]
    }
    if (answer.action === 'add') {
      const target = decision.targets.find(candidate => candidate.id === answer.targetId)
      if (target && pauseForOracleNemesisTargetWarning(decision, target)) {
        return [logMessage(g, 'Confirmation required before targeting the Nemesis', 'log.decisionError.confirmationRequiredNemesisTarget')]
      }
    }
    return resolveDividedDamageAllocationAction(g, decision, answer)
  }
  if (decision?.kind === 'select_setup_devour_pile') {
    if (decision.id !== decisionId || answer.kind !== 'select_setup_devour_pile') {
      return [logMessage(g, 'Invalid setup Devour choice', 'log.decisionError.invalidSetupDevourChoice')]
    }
    const choice = decision.candidates.find(candidate =>
      candidate.pileIndex === answer.choice.pileIndex && candidate.cardId === answer.choice.cardId,
    )
    const pile = choice ? g.market.piles[choice.pileIndex] : null
    if (!choice || !pile || pile.cardId !== choice.cardId || pile.remaining <= 0) {
      return [logMessage(g, 'The selected supply pile is no longer available', 'log.decisionError.selectedSupplyPileUnavailable')]
    }

    const messages = devourMarketPile(g, choice.pileIndex, 1)
    const remainingChoices = decision.remainingChoices - 1
    if (g.gameOver) {
      g.pendingDecision = null
      return [...messages, logMessage(g, 'Increased difficulty setup complete', 'log.nemesisDecision.setupDevourComplete')]
    }
    if (remainingChoices <= 0) {
      g.pendingDecision = null
      return [...messages, logMessage(g, 'Increased difficulty setup complete', 'log.nemesisDecision.setupDevourComplete'), ...resolveMageSetups(g)]
    }

    const candidates = marketPileChoices(g).filter(candidate => candidate.remaining > 0)
    if (candidates.length === 0) {
      g.pendingDecision = null
      return [...messages, logMessage(g, 'No supply piles remain to complete setup', 'log.nemesisDecision.setupNoSupplyPiles'), ...resolveMageSetups(g)]
    }
    g.pendingDecision = createDecision(g,
      `Choose a supply pile to Devour (${remainingChoices} remaining)`,
      'select_setup_devour_pile',
      { candidates, remainingChoices }, undefined,
      { key: 'engine.prompt.devourSupply', params: { count: remainingChoices } },
    )
    return messages
  }
  if (decision?.kind === 'select_setup_exiled_pile') {
    if (decision.id !== decisionId || answer.kind !== 'select_setup_exiled_pile' ||
      g.nemesis.type !== 'the_timeless') {
      return [logMessage(g, 'Invalid setup Exiled pile choice', 'log.decisionError.invalidSetupExiledPileChoice')]
    }
    const choice = decision.candidates.find(candidate =>
      candidate.pileIndex === answer.choice.pileIndex && candidate.cardId === answer.choice.cardId,
    )
    if (!choice || !moveStartingSupplyCardToExiledPile(g, choice.pileIndex)) {
      return [logMessage(g, 'Choose a supply pile that is still tied for highest cost', 'log.decisionError.chooseTiedHighestCostSupplyPile')]
    }
    g.pendingDecision = null
    return [logMessage(g, `Added ${choice.cardName} to the Exiled pile`, 'log.nemesisDecision.setupExiledSupply',
      { targetCardId: choice.cardId }), ...resolveMageSetups(g)]
  }
  if (decision?.kind === 'select_setup_supply_replacement') {
    if (decision.id !== decisionId || answer.kind !== 'select_setup_supply_replacement') {
      return [logMessage(g, 'Invalid setup supply replacement choice', 'log.decisionError.invalidSetupSupplyReplacementChoice')]
    }
    const choice = decision.candidates.find(candidate =>
      candidate.pileIndex === answer.choice.pileIndex && candidate.cardId === answer.choice.cardId,
    )
    const pile = choice ? g.market.piles[choice.pileIndex] : null
    const replacementCard = getCard(decision.replacementCardId)
    if (!choice || !pile || pile.cardId !== choice.cardId || pile.remaining <= 0 ||
      getCard(choice.cardId).setupOnlyNemesisSupplyFor ||
      replacementCard.setupOnlyNemesisSupplyFor !== g.nemesis.type) {
      return [logMessage(g, 'The selected supply pile is no longer available for replacement', 'log.decisionError.selectedSupplyPileUnavailableForReplacement')]
    }
    pile.cardId = decision.replacementCardId
    pile.remaining = getStartingSupplyPileCount(replacementCard)
    const mechanics = [...new Set(g.market.piles.flatMap(marketPile => {
      const card = getCard(marketPile.cardId)
      return [...(card.mechanics ?? []), ...(card.developCost === undefined ? [] : ['develop' as const])]
    }))]
    g.supplyMechanics = mechanics
    g.hasSwapZone = mechanics.includes('swap') || g.players.some(player =>
      MAGES[player.mageType]?.hasSwapZone === true || (MAGES[player.mageType]?.swapZone?.length ?? 0) > 0,
    )
    g.hasDevelopZone = mechanics.includes('develop') || g.players.some(player =>
      MAGES[player.mageType]?.hasDevelopZone === true,
    )

    if (decision.nextReplacementCardId) {
      const candidates = marketPileChoices(g).filter(candidate =>
        candidate.remaining > 0 && !getCard(candidate.cardId).setupOnlyNemesisSupplyFor,
      )
      if (candidates.length > 0) {
        g.pendingDecision = createDecision(g,
          'Choose a supply pile to replace with Abyssal Vial',
          'select_setup_supply_replacement',
          {
            candidates,
            replacementCardId: decision.nextReplacementCardId,
            ...(decision.previewCardIds ? { previewCardIds: decision.previewCardIds } : {}),
          }, undefined,
          { key: 'engine.prompt.replaceSupply', params: { card: decision.nextReplacementCardId } },
        )
        return [logMessage(g, `Replaced ${getCard(choice.cardId).name} with ${getCard(decision.replacementCardId).name}`,
          'log.nemesisDecision.setupReplacedSupply',
          { targetCardId: choice.cardId, replacementCardId: decision.replacementCardId })]
      }
    }
    g.pendingDecision = null
    return [
      logMessage(g, `Replaced ${getCard(choice.cardId).name} with ${getCard(decision.replacementCardId).name}`,
        'log.nemesisDecision.setupReplacedSupply',
        { targetCardId: choice.cardId, replacementCardId: decision.replacementCardId }),
      ...resolveMageSetups(g),
    ]
  }
  if (decision?.kind === 'confirm_nemesis_draw') {
    if (decision.id !== decisionId || answer.kind !== 'confirm_nemesis_draw' || !answer.accepted) {
      return [logMessage(g, 'Invalid Nemesis draw confirmation', 'log.decisionError.invalidNemesisDrawConfirmation')]
    }
    if (decision.source === 'specific_deck') {
      const resolution = g.pendingEffect
      if (!resolution || resolution.awaiting?.kind !== 'resolve_strike' ||
        resolution.revealedStrikeCardId !== decision.cardId) {
        return [logMessage(g, 'The revealed Nemesis specific card is no longer available', 'log.decisionError.revealedNemesisSpecificCardUnavailable')]
      }
      const effect = resolution.awaiting
      resolution.awaiting = undefined
      g.pendingDecision = null
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `Confirmed specific deck draw: ${getCard(decision.cardId).name}`,
        'log.nemesisDecision.confirmSpecificDeckDraw', { targetCardId: decision.cardId }), ...runEffectResolution(g, resolution)]
    }
    const resolution = g.nemesisResolution
    if (!resolution || resolution.drawnCardId !== decision.cardId || !resolution.drawnCardRevealed) {
      return [logMessage(g, 'The revealed Nemesis card is no longer available', 'log.decisionError.revealedNemesisCardUnavailable')]
    }
    g.pendingDecision = null
    return [logMessage(g, `Confirmed Nemesis draw: ${getCard(decision.cardId).name}`,
      'log.nemesisDecision.confirmNemesisDraw', { targetCardId: decision.cardId })]
  }
  if (decision?.kind === 'confirm_nemesis_effect') {
    if (decision.id !== decisionId || answer.kind !== 'confirm_nemesis_effect' || !answer.accepted) {
      return [logMessage(g, 'Invalid Nemesis effect confirmation', 'log.decisionError.invalidNemesisEffectConfirmation')]
    }
    const resolution = g.nemesisResolution
    if (!resolution || resolution.activeCardInstanceId !== decision.instanceId ||
      resolution.activeCardId !== decision.cardId || resolution.activeTrigger !== decision.trigger) {
      return [logMessage(g, 'The Nemesis effect is no longer available', 'log.decisionError.nemesisEffectUnavailable')]
    }
    resolution.mainEffectConfirmed = true
    g.pendingDecision = null
    return [logMessage(g, `Confirmed Nemesis effect: ${getCard(decision.cardId).name}`,
      'log.nemesisDecision.confirmNemesisEffect', { targetCardId: decision.cardId })]
  }
  const pendingNemesisDiscard = g.pendingNemesisDiscard
  if (pendingNemesisDiscard) {
    if (!decision) return [logMessage(g, 'No pending card decision', 'log.decisionError.noPendingCardDecision')]
    if (decision.id !== decisionId) return [logMessage(g, 'Stale card decision', 'log.decisionError.staleCardDecision')]
    if (pendingNemesisDiscard.awaitingCardMotions) {
      if (decision.kind !== 'await_card_motions' || answer.kind !== 'await_card_motions' || !answer.accepted) {
        return [logMessage(g, 'Invalid card movement continuation', 'log.decisionError.invalidCardMovementContinuation')]
      }
      pendingNemesisDiscard.awaitingCardMotions = false
      g.pendingDecision = null
      return continueNemesisDiscard(g)
    }
    const cost = pendingNemesisDiscard.costs[pendingNemesisDiscard.nextCostIndex - 1]
    if (!cost) return [logMessage(g, 'Pending To Discard cost is invalid', 'log.decisionError.pendingToDiscardCostInvalid')]
    if (cost.kind === 'destroy_prepped_spells') {
      if (decision.kind !== 'select_prepped_spells' || answer.kind !== 'select_prepped_spells') {
        return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
      }
      const amount = Math.max(0, cost.amount)
      if (answer.choices.length !== amount) {
        return [logMessage(g, `Choose exactly ${amount} eligible prepped spell(s)`, 'log.decisionError.chooseExactPreppedSpells', { amount })]
      }
      const selected = answer.choices
      const candidateKeys = new Set(decision.candidates.map(choice =>
        `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`))
      const selectedKeys = new Set<string>()
      for (const candidate of selected) {
        const key = `${candidate.playerId}:${candidate.breachIndex}:${candidate.spellIndex}:${candidate.cardId}`
        if (selectedKeys.has(key) || !candidateKeys.has(key) ||
          (getPreppedSpellCost(g, candidate.playerId, candidate.breachIndex, candidate.spellIndex) ?? 0) < (cost.minCost ?? 0)) {
          return [logMessage(g, 'Invalid prepped spell choice', 'log.decisionError.invalidPreppedSpellChoice')]
        }
        const owner = getPlayer(g, candidate.playerId)
        const breach = owner.breaches.find(item => item.index === candidate.breachIndex)
        if (!breach || breach.prepSpells[candidate.spellIndex] !== candidate.cardId) {
          return [logMessage(g, 'The selected prepped spell is no longer available', 'log.decisionError.selectedPreppedSpellUnavailable')]
        }
        selectedKeys.add(key)
      }
      pendingNemesisDiscard.selectedPreppedSpells.push(...selected)
      pendingNemesisDiscard.selectedPreppedSpellPayments.push({
        costIndex: pendingNemesisDiscard.nextCostIndex - 1,
        choices: selected,
      })
      g.pendingDecision = null
      return continueNemesisDiscard(g)
    }
    if (decision.kind !== 'select_cards' || answer.kind !== 'select_cards') {
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    if (cost.kind !== 'destroy_cards' && cost.kind !== 'discard_cards') {
      return [logMessage(g, 'Pending To Discard cost is invalid', 'log.decisionError.pendingToDiscardCostInvalid')]
    }
    const selected = answer.choices
    const amount = Math.max(0, cost.amount)
    const costIndex = pendingNemesisDiscard.nextCostIndex - 1
    const sequentialHandDiscard = cost.kind === 'discard_cards' &&
      (cost.selectionMode === 'one_at_a_time' ||
        (cost.selectionMode !== 'together' && amount > 1))
    if (sequentialHandDiscard) {
      if (selected.length !== 1 || selected[0]?.zone !== 'hand' ||
        !cardChoiceMatches(selected[0]!, 'hand')) {
        return [logMessage(g, 'Choose one card from hand to discard', 'log.decisionError.chooseOneCardFromHandToDiscard')]
      }
      const candidates = getCardChoices(g, pendingNemesisDiscard.playerId, 'hand')
      if (!selectedChoicesAreCurrent(g, pendingNemesisDiscard.playerId, candidates, selected)) {
        return [logMessage(g, 'The selected card is no longer available to discard', 'log.decisionError.selectedCardUnavailableToDiscard')]
      }
      const removed = discardSelectedCards(g, pendingNemesisDiscard.playerId, selected, true)
      if (removed.length !== 1) return [logMessage(g, 'The selected card could not be discarded', 'log.decisionError.selectedCardCouldNotBeDiscarded')]
      pendingNemesisDiscard.selectedCards.push(...selected)
      pendingNemesisDiscard.selectedCardPayments.push({ costIndex, choices: selected, applied: true })
      pendingNemesisDiscard.nextCostIndex = Math.max(0, pendingNemesisDiscard.nextCostIndex - 1)
      pendingNemesisDiscard.awaitingCardMotions = true
      g.pendingDecision = null
      const motionDecision = createDecision(g, 'Waiting for card movement', 'await_card_motions', {})
      const error = setPendingDecision(g, motionDecision)
      if (error) {
        pendingNemesisDiscard.awaitingCardMotions = false
        return [error]
      }
      return [
        logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}`, 'log.cards.discard',
          { cards: removed.join(',') }),
        `Decision required: ${motionDecision.prompt}`,
      ]
    }
    if (selected.length !== amount || !selected.every(choice =>
      (cost.kind === 'discard_cards' || getCard(choice.cardId).cost >= (cost.minCost ?? 0)) &&
      cardChoiceMatches(choice, cost.source))) {
      return [logMessage(g, `Choose exactly ${amount} eligible card(s) to destroy`, 'log.decisionError.chooseExactCardsToDestroy', { amount })]
    }
    const candidates = getCardChoices(g, pendingNemesisDiscard.playerId, cost.source)
      .filter(choice => cost.kind === 'discard_cards' || getCard(choice.cardId).cost >= (cost.minCost ?? 0))
    if (!selectedChoicesAreCurrent(g, pendingNemesisDiscard.playerId, candidates, selected)) {
      return [logMessage(g, 'Card selection is no longer valid', 'log.decisionError.cardSelectionNoLongerValid')]
    }
    pendingNemesisDiscard.selectedCards.push(...selected)
    pendingNemesisDiscard.selectedCardPayments.push({
      costIndex,
      choices: selected,
    })
    g.pendingDecision = null
    return continueNemesisDiscard(g)
  }
  const resolution = g.pendingEffect
  if (!decision || !resolution) return [logMessage(g, 'No pending card decision', 'log.decisionError.noPendingCardDecision')]
  if (decision.id !== decisionId) return [logMessage(g, 'Stale card decision', 'log.decisionError.staleCardDecision')]
  if (decision.kind !== answer.kind) return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
  const effect = resolution.awaiting
  if (!effect) return [logMessage(g, 'Pending decision has no effect continuation', 'log.decisionError.pendingDecisionNoEffectContinuation')]
  g.pendingDecision = null
  resolution.awaiting = undefined
  const restore = () => {
    g.pendingDecision = decision
    resolution.awaiting = effect
  }

  if (answer.kind === 'await_card_motions') {
    if (decision.kind !== 'await_card_motions' || effect.kind !== 'await_card_motions' || !answer.accepted) {
      restore()
      return [logMessage(g, 'Invalid card movement continuation', 'log.decisionError.invalidCardMovementContinuation')]
    }
    return runEffectResolution(g, resolution)
  } else if (answer.kind === 'confirm_revealed_card') {
    if (decision.kind !== 'confirm_revealed_card' ||
      effect.kind !== 'reveal_top_card_to_hand_if_spell' || !answer.accepted) {
      restore()
      return [logMessage(g, 'Invalid revealed card confirmation', 'log.decisionError.invalidRevealedCardConfirmation')]
    }
    const revealed = resolution.revealedTopCard
    const player = revealed ? getPlayer(g, revealed.playerId) : null
    if (!revealed || !player || decision.playerId !== revealed.playerId ||
      decision.cardId !== revealed.cardId || player.deck[0] !== revealed.cardId) {
      restore()
      return [logMessage(g, 'The revealed card is no longer on top of the deck', 'log.decisionError.revealedCardNotOnTopOfDeck')]
    }
    resolution.revealedTopCard = undefined
    if (getCard(revealed.cardId).type !== 'spell') {
      return [logMessage(g, `${player.mageType} reveals ${getCard(revealed.cardId).name}; it remains on top of the deck`,
        'log.nemesisDecision.revealRemainsOnDeck',
        { playerMageType: player.mageType, targetCardId: revealed.cardId }), ...runEffectResolution(g, resolution)]
    }
    const deck = getPlayerCardInstanceZone(g, player.id, 'deck')
    const hand = getPlayerCardInstanceZone(g, player.id, 'hand')
    moveCardBetweenZones(g, deck, 0, hand, hand.cards.length, 'reveal')
    return [logMessage(g, `${player.mageType} reveals ${getCard(revealed.cardId).name} and puts it into their hand`,
      'log.nemesisDecision.revealIntoHand',
      { playerMageType: player.mageType, targetCardId: revealed.cardId }), ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'confirm_prepped_effect') {
    if (
      decision.kind !== 'confirm_prepped_effect' ||
      effect.kind !== 'confirm_prepped_effect' ||
      decision.cardId !== effect.cardId ||
      decision.breachIndex !== effect.breachIndex
      || decision.spellIndex !== effect.spellIndex
    ) {
      restore()
      return [logMessage(g, 'Invalid prepped effect confirmation', 'log.decisionError.invalidPreppedEffectConfirmation')]
    }
    addRemainingEffects(resolution, effect.effects)
  } else if (answer.kind === 'confirm_player_card_effect') {
    if (
      decision.kind !== 'confirm_player_card_effect' ||
      effect.kind !== 'confirm_player_card_effect' ||
      decision.cardId !== effect.cardId ||
      decision.playerId !== effect.playerId ||
      decision.cardIndex !== effect.cardIndex
    ) {
      restore()
      return [logMessage(g, 'Invalid player card effect confirmation', 'log.decisionError.invalidPlayerCardEffectConfirmation')]
    }
    const player = getPlayer(g, effect.playerId)
    if (player.playerCardsInPlay?.[effect.cardIndex] !== effect.cardId) {
      restore()
      return [logMessage(g, 'The player card is no longer in play', 'log.decisionError.playerCardNoLongerInPlay')]
    }
    addRemainingEffects(resolution, effect.effects)
  } else if (answer.kind === 'choose_one') {
    if (decision.kind !== 'choose_one') return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    const selected = decision.options.find(option => option.id === answer.optionId)
    if (effect.kind === 'choose_one') {
      const available = availableCardEffectOptionIds(effect.options, condition =>
        conditionMatches(g, effectPlayerId(g, resolution), condition, resolution))
      if (!available.has(answer.optionId)) {
        restore()
        return [logMessage(g, 'This choice is not available', 'log.decisionError.choiceNotAvailable')]
      }
    }
    if (selected?.disabled && effect.kind !== 'choose_one') {
      restore()
      return [logMessage(g, 'This choice is not available', 'log.decisionError.choiceNotAvailable')]
    }
    if (effect.kind === 'resolve_simultaneous_effects') {
      const selectedGroup = effect.groups.find(group => group.id === answer.optionId)
      if (!selectedGroup) {
        restore()
        return [logMessage(g, 'Invalid simultaneous effect choice', 'log.decisionError.invalidSimultaneousEffectChoice')]
      }
      const remainingGroups = effect.groups.filter(group => group.id !== selectedGroup.id)
      const continuation: CardEffect[] = remainingGroups.length > 1
        ? [{ kind: 'resolve_simultaneous_effects', groups: remainingGroups }]
        : remainingGroups.flatMap(group => group.effects)
      addRemainingEffects(resolution, [...selectedGroup.effects, ...continuation])
      return [logMessage(g, `Resolving ${selectedGroup.sourceLabel} first`,
        'log.nemesisDecision.resolveSimultaneousFirst',
        { sourceLabel: selectedGroup.sourceLabel }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'reveal_top_cards') {
      if (answer.optionId !== 'discard' && answer.optionId !== 'keep') {
        restore()
        return [logMessage(g, 'Invalid reveal choice', 'log.decisionError.invalidRevealChoice')]
      }
      const revealed = resolution.revealedTopCard
      const player = revealed ? getPlayer(g, revealed.playerId) : null
      if (!revealed || !player || player.deck[0] !== revealed.cardId) {
        restore()
        return [logMessage(g, 'The revealed card is no longer on top of the deck', 'log.decisionError.revealedCardNotOnTopOfDeck')]
      }
      if (answer.optionId === 'discard') {
        const deck = getPlayerCardInstanceZone(g, player.id, 'deck')
        const discard = getPlayerCardInstanceZone(g, player.id, 'discard')
        moveCardBetweenZones(g, deck, 0, discard, 0, 'discard')
      }
      resolution.revealedTopCard = undefined
      addRemainingEffects(resolution, [effect])
      return [
        answer.optionId === 'discard'
          ? logMessage(g, `${player.mageType} discards ${getCard(revealed.cardId).name}`, 'log.cards.playerDiscard',
            { playerMageType: player.mageType, cards: revealed.cardId })
          : logMessage(g, `${player.mageType} keeps ${getCard(revealed.cardId).name}`, 'log.cards.playerKeep', { playerMageType: player.mageType, targetCardId: revealed.cardId }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'resolve_spell_cast_destination') {
      const pending = resolution.pendingSpellCast
      if (pending) {
        const location = pending.instanceId
          ? findCardInstanceInPlayerZones(g, pending.playerId, pending.instanceId)
          : undefined
        if (!location) {
          restore()
          return [logMessage(g, 'The spell is no longer available',
            'log.decisionError.selectedPreppedSpellUnavailable')]
        }
        if (answer.optionId === 'destroy') {
          const destroyed = destroyCardFromZone(g, location.zone, location.index, 'destroy')
          if (!destroyed) {
            restore()
            return [logMessage(g, 'The spell could not be destroyed', 'log.decisionError.invalidCardChoice')]
          }
          return [
            logMessage(g, `Destroyed ${getCard(destroyed).name}`, 'log.cards.destroy', { cards: destroyed }),
            ...runEffectResolution(g, resolution),
          ]
        }
        if (answer.optionId === 'discard_top') {
          addRemainingEffects(resolution, [{ kind: 'place_source_card_on_player_discard_top', target: 'any_player' }])
          return runEffectResolution(g, resolution)
        }
      }
      restore()
      return [logMessage(g, 'Invalid choice', 'log.decisionError.invalidChoice')]
    }
    if (effect.kind === 'reveal_nemesis_top_cards_reorder') {
      const count = Math.min(Math.max(0, effect.amount), g.nemesis.deck.length)
      const match = /^top-(\d+)$/.exec(answer.optionId)
      const index = match ? Number(match[1]) : -1
      if (count < 2 || !Number.isInteger(index) || index < 0 || index >= count) {
        restore()
        return [logMessage(g, 'Invalid reveal choice', 'log.decisionError.invalidRevealChoice')]
      }
      if (index > 0) {
        const [cardId] = g.nemesis.deck.splice(index, 1)
        if (cardId) g.nemesis.deck.unshift(cardId)
        if (g.nemesis.deckInstanceIds && g.nemesis.deckInstanceIds.length > index) {
          const [instanceId] = g.nemesis.deckInstanceIds.splice(index, 1)
          if (instanceId) g.nemesis.deckInstanceIds.unshift(instanceId)
        }
      }
      const topCardId = g.nemesis.deck[0]
      return [
        logMessage(g, `Returned the revealed Nemesis cards in a new order${topCardId ? ` (${getCard(topCardId).name} on top)` : ''}`,
          'log.wave1.scryingBolt.reordered',
          topCardId ? { targetCardId: topCardId } : undefined),
        ...runEffectResolution(g, resolution),
      ]
    }
    const source = effect.kind === 'choose_one' ? effect.options.find(option => option.id === answer.optionId) : undefined
    if (!source) {
      g.pendingDecision = decision
      resolution.awaiting = effect
      return [logMessage(g, 'Invalid choice', 'log.decisionError.invalidChoice')]
    }
    addRemainingEffects(resolution, source.effects)
  } else if (answer.kind === 'choose_token_amount') {
    if (decision.kind !== 'choose_token_amount' || effect.kind !== 'choose_token_amount') {
      restore()
      return [logMessage(g, 'Decision answer does not match the pending token amount choice', 'log.decisionError.decisionAnswerDoesNotMatchTokenChoice')]
    }
    const available = effect.token === 'pulse'
      ? Math.max(0, getPlayer(g, effectPlayerId(g, resolution)).pulseTokens ?? 0)
      : 0
    if (!Number.isInteger(answer.amount) || answer.amount < decision.minAmount ||
      answer.amount > decision.maxAmount || answer.amount > available) {
      restore()
      return [logMessage(g, `Choose a whole number of ${effect.token} tokens from ${decision.minAmount} to ${decision.maxAmount}`, 'log.decisionError.chooseWholeNumberTokens', { token: effect.token, min: decision.minAmount, max: decision.maxAmount })]
    }
    resolution.lastChosenTokenAmount = answer.amount
    addRemainingEffects(resolution, effect.effects)
  } else if (answer.kind === 'place_specific_deck_card') {
    if (decision.kind !== 'place_specific_deck_card' ||
      effect.kind !== 'reveal_specific_deck' || effect.mode !== 'return_each') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const reveal = resolution.specificDeckReveal
    const owner = reveal ? getPlayer(g, reveal.playerId) : null
    const selectedIndex = reveal
      ? answer.slot !== undefined
        ? reveal.cardSlots?.indexOf(answer.slot) ?? -1
        : reveal.cards.indexOf(answer.cardId)
      : -1
    if (!reveal || !owner || reveal.mode !== 'return_each' ||
      selectedIndex < 0 || !['top', 'bottom'].includes(answer.placement) ||
      decision.cards.length !== reveal.cards.length ||
      decision.cards.some((card, index) => card.cardId !== reveal.cards[index] ||
        card.slot !== (reveal.cardSlots?.[index] ?? index)) ||
      reveal.cards[selectedIndex] !== answer.cardId) {
      restore()
      return [logMessage(g, 'Invalid Mage-specific deck placement choice', 'log.decisionError.invalidMageSpecificDeckPlacementChoice')]
    }
    const [returned] = reveal.cards.splice(selectedIndex, 1)
    const [returnedInstanceId] = reveal.instanceIds?.splice(selectedIndex, 1) ?? []
    reveal.cardSlots?.splice(selectedIndex, 1)
    if (!returned) {
      restore()
      return [logMessage(g, 'The selected Mage-specific card is no longer available', 'log.decisionError.selectedMageSpecificCardUnavailable')]
    }
    owner.specificDeckInstanceIds = ensureCardInstanceZone(g, owner.specificDeck!, owner.specificDeckInstanceIds)
    if (answer.placement === 'top') {
      owner.specificDeck!.unshift(returned)
      if (returnedInstanceId) owner.specificDeckInstanceIds.unshift(returnedInstanceId)
      else owner.specificDeckInstanceIds.unshift(ensureCardInstanceZone(g, [returned], undefined, true)[0]!)
    } else {
      owner.specificDeck!.push(returned)
      if (returnedInstanceId) owner.specificDeckInstanceIds.push(returnedInstanceId)
      else owner.specificDeckInstanceIds.push(ensureCardInstanceZone(g, [returned], undefined, true)[0]!)
    }
    if (reveal.cards.length > 0) {
      const nextDecision = createDecision(g,
        'Choose a revealed card to return to the top or bottom of the Mage-specific deck',
        'place_specific_deck_card',
        { cards: reveal.cards.map((cardId, index) => ({
          cardId,
          cardName: getCard(cardId).name,
          slot: reveal.cardSlots?.[index] ?? index,
        })) },
        resolution.sourceCardId,
        { key: 'engine.action.placeSpecificDeckCard' },
      )
      return pauseEffect(g, resolution, effect, nextDecision)
    }
    resolution.specificDeckReveal = undefined
    return [
      `Returned ${returned ? getCard(returned).name : 'the revealed card'} to the ${answer.placement === 'top' ? 'top' : 'bottom'} of the Mage-specific deck`,
      ...runEffectResolution(g, resolution),
    ]
  } else if (answer.kind === 'choose_optional') {
    if (decision.kind !== 'choose_optional') return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    if (effect.kind === 'choose_optional') {
      if (answer.accepted && decision.accept.disabled) {
        restore()
        return [logMessage(g, 'This choice is not available', 'log.decisionError.choiceNotAvailable')]
      }
      resolution.lastOptionalAccepted = answer.accepted
      if (answer.accepted) addRemainingEffects(resolution, effect.effects)
    } else if (effect.kind === 'resolve_mage_form_supply_gain') {
      if (effect.step !== 'offer') {
        restore()
        return [logMessage(g, 'Decision answer does not match the pending Mage Form choice', 'log.decisionError.decisionAnswerDoesNotMatchMageFormChoice')]
      }
      if (answer.accepted) {
        addRemainingEffects(resolution, [{
          ...effect,
          step: effect.formSide === 'giver' ? 'choose_ally' : 'apply',
        }])
      }
    } else if (effect.kind === 'activate_ability') {
      const target = getPlayer(g, effect.mageId)
      const def = MAGES[target.mageType]
      if (!def || def.abilityEffects.length === 0) {
        restore()
        return [logMessage(g, 'This ability is not implemented yet', 'log.decisionError.abilityNotImplemented')]
      }
      if (answer.accepted) {
        if (target.charge < target.chargeThreshold) {
          restore()
          return [logMessage(g, 'The ability no longer has enough charge', 'log.decisionError.abilityNotEnoughCharge')]
        }
        target.charge = 0
        addRemainingEffects(resolution, def.abilityEffects)
      }
    } else {
      restore()
      return [logMessage(g, 'Decision answer does not match the pending optional effect', 'log.decisionError.decisionAnswerDoesNotMatchOptionalEffect')]
    }
  } else if (answer.kind === 'select_conjure_breach') {
    if (decision.kind !== 'select_conjure_breach' || effect.kind !== 'conjure' ||
      resolution.conjuredCard?.cardId !== decision.cardId) {
      restore()
      return [logMessage(g, 'Invalid Conjure choice', 'log.decisionError.invalidConjureChoice')]
    }
    const conjured = resolution.conjuredCard
    const owner = getPlayer(g, conjured.playerId)
    const putBack = () => {
      const instanceId = conjured.instanceId ?? createCardInstance(g, conjured.cardId, true).instanceId
      const deck = getPlayerCardInstanceZone(g, owner.id, 'deck')
      placeTemporaryCardInZone(g, instanceId, conjured.cardId,
        { zoneId: `temporary:conjure:${owner.id}`, zone: 'temporary', ownerId: owner.id, index: 0 },
        deck, 0, 'return', true)
      resolution.conjuredCard = undefined
    }
    if (!answer.choice) {
      putBack()
      return [logMessage(g, 'Conjured card returned to the top of the deck',
        'log.nemesisDecision.conjuredCardReturned'), ...runEffectResolution(g, resolution)]
    }
  const choice = decision.candidates.find(candidate =>
      candidate.playerId === answer.choice?.playerId && candidate.breachIndex === answer.choice?.breachIndex)
    const breach = choice && owner.breaches.find(item => item.index === choice.breachIndex)
    if (!choice || !breach || !canConjureToBreach(g, owner, breach, effect.breachEligibility, conjured.cardId)) {
      restore()
      return [logMessage(g, 'The selected Breach is no longer available for Conjure', 'log.decisionError.selectedBreachUnavailableForConjure')]
    }
    ensurePlayerCollections(owner)
    const instanceId = conjured.instanceId ?? createCardInstance(g, conjured.cardId, true).instanceId
    const breachZone = getBreachCardInstanceZone(g, owner.id, breach.index)
    placeTemporaryCardInZone(g, instanceId, conjured.cardId,
      { zoneId: `temporary:conjure:${owner.id}`, zone: 'temporary', ownerId: owner.id, index: 0 },
      breachZone, breachZone.cards.length, 'prep_spell', true)
    breach.preppedThisTurn ??= []
    breach.preppedThisTurn.push(true)
    breach.preppedSpellFaceDown ??= []
    breach.preppedSpellFaceDown.push(true)
    breach.preppedSpellInstanceIds ??= []
    resolution.conjuredCard = undefined
    return [logMessage(g, `Conjured ${getCard(conjured.cardId).name} face-down on Breach ${toRoman(breach.index)}`,
      'log.nemesisDecision.conjured',
      { targetCardId: conjured.cardId, breach: toRoman(breach.index) }), ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'select_prepped_spell') {
    if (decision.kind !== 'select_prepped_spell') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    if (!answer.choice) {
      if (!decision.allowSkip || (effect.kind !== 'cast_any_number_prepped_spells' &&
        !(effect.kind === 'cast_prepped_spell' && effect.allowSkip))) {
        restore()
        return [logMessage(g, 'Skipping this prepped spell choice is not allowed', 'log.decisionError.skippingPreppedSpellNotAllowed')]
      }
      return [logMessage(g, 'Skipped casting a prepped spell',
        'log.nemesisDecision.skippedPreppedSpell'), ...runEffectResolution(g, resolution)]
    }
    const selectedChoice = answer.choice
    const choice = decision.candidates.find(candidate =>
      candidate.playerId === selectedChoice.playerId &&
      candidate.breachIndex === selectedChoice.breachIndex &&
      candidate.spellIndex === selectedChoice.spellIndex &&
      candidate.cardId === selectedChoice.cardId,
    )
    if (!choice) {
      restore()
      return [logMessage(g, 'Invalid prepped spell choice', 'log.decisionError.invalidPreppedSpellChoice')]
    }
    if (effect.kind === 'cast_any_number_prepped_spells') {
      resolution.selectedPreppedSpell = choice
      resolution.confirmedPreppedSpell = choice
      addRemainingEffects(resolution, [
        { kind: 'cast_prepped_spell', source: 'selected_prepped_spell' },
        { kind: 'cast_any_number_prepped_spells' },
      ])
      return runEffectResolution(g, resolution)
    }
    if (effect.kind !== 'cast_prepped_spell') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    resolution.selectedPreppedSpell = choice
    resolution.confirmedPreppedSpell = choice
    addRemainingEffects(resolution, [effect])
  } else if (answer.kind === 'select_breach') {
    if (decision.kind !== 'select_breach' ||
      (effect.kind !== 'focus_breach' && effect.kind !== 'focus_breach_all_players' && effect.kind !== 'reset_open_breach' && effect.kind !== 'attach_relic' && effect.kind !== 'destroy_breach' && effect.kind !== 'prep_gained_spell' && effect.kind !== 'destroy_breach_of_any_player')) {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const choice = decision.candidates.find(candidate =>
      candidate.playerId === answer.choice.playerId && candidate.breachIndex === answer.choice.breachIndex)
    if (!choice) {
      restore()
      return [logMessage(g, 'Invalid breach choice', 'log.decisionError.invalidBreachChoice')]
    }
    if (effect.kind === 'prep_gained_spell') {
      const prepSourceId = resolution.sourcePlayerId ?? effectPlayerId(g, resolution)
      const openedOnly = effect.openedOnly === true
      const current = getGainedSpellBreachChoices(g, resolution, prepSourceId, effect.target, openedOnly)
      const stillValid = current.some(candidate =>
        candidate.playerId === choice.playerId && candidate.breachIndex === choice.breachIndex)
      if (!stillValid) {
        restore()
        return [logMessage(g, 'The selected opened Breach is no longer available',
          'log.s1.selectedOpenedBreachUnavailable')]
      }
      const message = prepGainedSpellToBreach(g, resolution, choice, openedOnly)
      if (!message) {
        restore()
        return [logMessage(g, 'The selected opened Breach is no longer available',
          'log.s1.selectedOpenedBreachUnavailable')]
      }
      return [message, ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'reset_open_breach') {
      const eligible = getSelectedPlayerTargets(g, resolution.sourcePlayerId ?? effectPlayerId(g, resolution), 'ally')
        .some(target => target.playerId === choice.playerId)
      const targetBreach = getPlayer(g, choice.playerId).breaches.find(breach => breach.index === choice.breachIndex)
      if (!eligible || !effect.breachIndices.includes(choice.breachIndex) || !targetBreach ||
        !isPresentBreach(targetBreach) || !targetBreach.opened) {
        restore()
        return [logMessage(g, 'The selected opened ally Breach is no longer available', 'log.decisionError.selectedOpenedAllyBreachUnavailable')]
      }
      resetBreachToStartingPosition(targetBreach)
      resolution.effectPlayerId = choice.playerId
      return [logMessage(g, `Reset ${getPlayer(g, choice.playerId).mageType}'s Breach ${toRoman(choice.breachIndex)} to its starting position`,
        'log.nemesisDecision.resetBreach',
        { playerMageType: getPlayer(g, choice.playerId).mageType, breach: toRoman(choice.breachIndex) }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'attach_relic') {
      const targetBreach = getPlayer(g, choice.playerId).breaches.find(item => item.index === choice.breachIndex)
      const cardId = resolution.sourceCardId
      if (!targetBreach || !isPresentBreach(targetBreach) || targetBreach.attachedRelic || !cardId) {
        restore()
        return [logMessage(g, 'The selected Breach is no longer available for attachment', 'log.decisionError.selectedBreachUnavailableForAttachment')]
      }

      const preferredOwnerId = resolution.sourcePlayerId ?? effectPlayerId(g, resolution)
      const preferredOwner = g.players.find(player => player.id === preferredOwnerId)
      if (resolution.sourceCardInHandPendingPlay) {
        const handIndex = resolution.sourceCardHandIndex
        const validIndex = handIndex !== undefined && preferredOwner?.hand[handIndex] === cardId
          ? handIndex
          : preferredOwner?.hand.indexOf(cardId) ?? -1
        if (!preferredOwner || validIndex < 0) {
          restore()
          return [logMessage(g, 'The relic is no longer in its owner\'s hand', 'log.decisionError.relicNoLongerInOwnersHand')]
        }
        const hand = getPlayerCardInstanceZone(g, preferredOwner.id, 'hand')
        const attached = getBreachAttachedRelicZone(g, choice.playerId, choice.breachIndex)
        if (!attached || !moveCardBetweenZones(g, hand, validIndex, attached, 0, 'play')) {
          restore()
          return [logMessage(g, 'The relic is no longer in its owner\'s hand', 'log.decisionError.relicNoLongerInOwnersHand')]
        }
        ensurePlayerCollections(preferredOwner)
        preferredOwner.cardPlayCountsThisTurn[cardId] =
          (preferredOwner.cardPlayCountsThisTurn[cardId] ?? 0) + 1
        resolution.sourceCardInHandPendingPlay = false
      } else {
        // Resolve against the actual played zone as a fallback so a changed
        // effect-player context cannot leave an attached relic in PLAYED ZONE.
        const sourceOwner = preferredOwner?.playedThisTurn.includes(cardId)
          ? preferredOwner
          : g.players.find(player => player.playedThisTurn.includes(cardId))
        if (sourceOwner) {
          const playedIndex = sourceOwner.playedThisTurn.lastIndexOf(cardId)
          if (playedIndex >= 0) {
            const played = getPlayerCardInstanceZone(g, sourceOwner.id, 'played_this_turn')
            const attached = getBreachAttachedRelicZone(g, choice.playerId, choice.breachIndex)
            if (attached) moveCardBetweenZones(g, played, playedIndex, attached, 0, 'play')
          }
        }
      }

      // Store the Breach owner so a later destruction/discard sends the relic
      // to the correct discard pile, even when another Mage played it.
      targetBreach.attachedRelic ??= { cardId, ownerId: choice.playerId }
      const playMessage = resolution.sourceCardHandIndex !== undefined
        ? logMessage(g, `Played ${getCard(cardId).name} and attached it to ${choice.playerName}'s Breach ${toRoman(choice.breachIndex)}`,
          'log.nemesisDecision.playedAndAttachedRelic',
          { targetCardId: cardId, playerMageType: choice.playerName, breach: toRoman(choice.breachIndex) })
        : logMessage(g, `Attached ${getCard(cardId).name} to ${choice.playerName}'s Breach ${toRoman(choice.breachIndex)}`,
          'log.nemesisDecision.attachedRelic',
          { targetCardId: cardId, playerMageType: choice.playerName, breach: toRoman(choice.breachIndex) })
      return [playMessage, ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'destroy_breach') {
      const ownerId = resolution.selectedActionPlayerId
      const currentChoice = ownerId
        ? getExhaustBreachChoices(g, ownerId).find(candidate =>
          candidate.playerId === choice.playerId && candidate.breachIndex === choice.breachIndex)
        : undefined
      const stinger = getSourceMinion(g, resolution.sourceCardId)
      if (!currentChoice || !stinger || (stinger.nemesisTokens ?? stinger.powerTokens ?? 0) < 2) {
        restore()
        return [logMessage(g, 'The selected Breach can no longer be destroyed', 'log.decisionError.selectedBreachCannotBeDestroyed')]
      }
      const message = destroyExhaustedBreach(g, currentChoice)
      if (message.includes('no longer available')) {
        restore()
        return [message]
      }
      stinger.nemesisTokens = Math.max(0, (stinger.nemesisTokens ?? stinger.powerTokens ?? 0) - 2)
      delete stinger.powerTokens
      resolution.selectedActionPlayerId = undefined
      return [message, ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'destroy_breach_of_any_player') {
      const ownerId = resolution.selectedActionPlayerId
      const currentChoice = ownerId
        ? getExhaustBreachChoices(g, ownerId).find(candidate =>
          candidate.playerId === choice.playerId && candidate.breachIndex === choice.breachIndex)
        : undefined
      if (!currentChoice) {
        restore()
        return [logMessage(g, 'The selected Breach can no longer be destroyed', 'log.decisionError.selectedBreachCannotBeDestroyed')]
      }
      const message = destroyExhaustedBreach(g, currentChoice)
      if (message.includes('no longer available')) {
        restore()
        return [message]
      }
      resolution.selectedActionPlayerId = undefined
      return [message, ...runEffectResolution(g, resolution)]
    }
    const currentCandidates = effect.kind === 'focus_breach_all_players'
      ? getBreachChoices(g, 'self', choice.playerId)
      : getBreachChoices(g, effect.target,
        effectTargetPlayerId(resolution, effectPlayerId(g, resolution), effect.target))
    const current = currentCandidates.find(candidate =>
      candidate.playerId === choice.playerId && candidate.breachIndex === choice.breachIndex)
    if (!current) {
      restore()
      return [logMessage(g, 'The selected breach is no longer available', 'log.decisionError.selectedBreachUnavailable')]
    }
    const targetBreach = getPlayer(g, current.playerId).breaches.find(item => item.index === current.breachIndex)
    const wasOpened = targetBreach?.opened ?? false
    const message = applyFreeBreachFocus(g, current)
    if (effect.kind === 'focus_breach_all_players') {
      addRemainingEffects(resolution, [{ ...effect }])
    }
    if (!wasOpened && targetBreach?.opened) {
      // The Breach-open trigger must resolve before the next player is focused.
      addRemainingEffects(resolution, collectBreachOpenedEffects(
        g, resolution.sourcePlayerId ?? effectPlayerId(g, resolution), captureEffectContext(resolution),
      ))
    }
    return [message, ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'select_exhaust_breach') {
    if (decision.kind !== 'select_exhaust_breach' || effect.kind !== 'destroy_exhausted_breach') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const choice = decision.candidates.find(candidate =>
      candidate.playerId === answer.choice.playerId && candidate.breachIndex === answer.choice.breachIndex)
    if (!choice || choice.playerId !== effect.playerId) {
      restore()
      return [logMessage(g, 'Invalid breach choice', 'log.decisionError.invalidBreachChoice')]
    }
    const current = getExhaustBreachChoices(g, effect.playerId)
      .find(candidate => candidate.playerId === choice.playerId && candidate.breachIndex === choice.breachIndex)
    if (!current) {
      restore()
      return [logMessage(g, 'The selected breach is no longer available', 'log.decisionError.selectedBreachUnavailable')]
    }
    const message = destroyExhaustedBreach(g, current)
    return [message, ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'distribute_cards') {
    if (decision.kind !== 'distribute_cards' || effect.kind !== 'distribute_nemesis_specific_deck_cards' ||
      decision.source !== 'nemesis_specific_deck' || decision.destination !== effect.destination) {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const expectedInstanceIds = decision.cards.map(card => card.instanceId)
    const assignedInstanceIds = answer.assignments.map(assignment => assignment.instanceId)
    const validAssignments = answer.assignments.length === decision.cards.length &&
      new Set(assignedInstanceIds).size === assignedInstanceIds.length &&
      expectedInstanceIds.every(instanceId => assignedInstanceIds.includes(instanceId)) &&
      answer.assignments.every(assignment => decision.players.includes(assignment.playerId))
    if (!validAssignments) {
      restore()
      return [logMessage(g, 'Assign every displayed card to a player before confirming', 'log.decisionError.assignAllCardsBeforeConfirming')]
    }
    const source = getNemesisCardInstanceZone(g, 'strike_deck')
    const cardsAreCurrent = decision.cards.every(card => {
      const index = source.instanceIds.indexOf(card.instanceId)
      return index >= 0 && source.cards[index] === card.cardId
    })
    if (!cardsAreCurrent) {
      restore()
      return [logMessage(g, 'One or more Vortex cards are no longer available to distribute', 'log.decisionError.vortexCardsUnavailableToDistribute')]
    }
    for (const assignment of answer.assignments) {
      const card = decision.cards.find(candidate => candidate.instanceId === assignment.instanceId)!
      const index = source.instanceIds.indexOf(card.instanceId)
      const destination = getPlayerCardInstanceZone(g, assignment.playerId,
        effect.destination === 'deck_top' ? 'deck' : 'discard')
      moveCardBetweenZones(g, source, index, destination, 0, 'gain',
        effect.destination === 'deck_top' ? { hide: true } : { reveal: true })
    }
    const summary = answer.assignments.map(assignment => {
      const card = decision.cards.find(candidate => candidate.instanceId === assignment.instanceId)!
      return `${getCard(card.cardId).name} to ${getPlayer(g, assignment.playerId).mageType}`
    })
    const summaryCardIds = answer.assignments.map(assignment =>
      decision.cards.find(candidate => candidate.instanceId === assignment.instanceId)!.cardId)
    return [logMessage(g, `Players distribute ${summary.join(', ')}`, 'log.nemesisDecision.distributeCards',
      { cards: summaryCardIds.join(','), recipients: answer.assignments.map(item => getPlayer(g, item.playerId).mageType).join(','), assignments: summary.join(', ') }), ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'select_cards') {
    if (decision.kind !== 'select_cards') return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    const selected = answer.choices
    if (selected.length < decision.min || selected.length > decision.max) {
      restore()
      return [logMessage(g, `Choose between ${decision.min} and ${decision.max} card(s)`, 'log.decisionError.chooseBetweenCards', { min: decision.min, max: decision.max })]
    }
    const currentPlayerId = effectPlayerId(g, resolution)
    const selectionOwnerId = effect.kind === 'select_breach_upgrade_card'
      ? effect.ownerId
      : effect.kind === 'reveal_firethorns'
        ? resolution.firethornCurrentPlayerId ?? currentPlayerId
      : currentPlayerId
    if (!selectedChoicesAreCurrent(g, selectionOwnerId, decision.candidates, selected)) {
      restore()
      return [logMessage(g, 'Card selection is no longer valid', 'log.decisionError.cardSelectionNoLongerValid')]
    }
    if (effect.kind === 'reorder_deck_top_cards') {
      const owner = getPlayer(g, effect.playerId)
      const order = answer.order ?? decision.candidates
      const candidateKey = (choice: { zone: string; index: number; cardId: string }) =>
        `${choice.zone}:${choice.index}:${choice.cardId}`
      const orderKeys = order.map(candidateKey)
      const validOrder = decision.reorderable === true &&
        order.length === decision.candidates.length &&
        new Set(orderKeys).size === orderKeys.length &&
        decision.candidates.every((choice, index) =>
          choice.zone === 'deck' && choice.index === index && owner.deck[index] === choice.cardId) &&
        order.every(choice => decision.candidates.some(candidate => candidateKey(candidate) === candidateKey(choice)))
      if (!validOrder) {
        restore()
        return [logMessage(g, 'The dealt cards or their order are no longer valid',
          'log.decisionError.vortexCardsOrOrderNoLongerValid')]
      }
      const taken = takePlayerDeckInstancesAt(g, owner,
        Array.from({ length: decision.candidates.length }, (_, index) => index), false)
      const byIndex = new Map(taken.map((card, index) => [index, card]))
      const orderedCards = order.map(choice => byIndex.get(choice.index)!).filter(Boolean)
      putPlayerDeckInstancesOnTop(g, owner, orderedCards)
      return [
        logMessage(g, `${owner.mageType} put the Vortex cards on top of their deck in a chosen order`,
          'log.wave9.oracleOfFilth.vortexCardsOrdered', { playerMageType: owner.mageType }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'exile_cards') {
      const targetId = resolution.effectPlayerId ?? currentPlayerId
      const eligible = getCardChoices(g, targetId, effect.source).filter(choice => {
        const card = getCard(choice.cardId)
        return card.cannotBeExiled !== true &&
          (!effect.cardType || card.type === effect.cardType) &&
          (!effect.cardTypes || effect.cardTypes.includes(card.type)) &&
          card.cost >= (effect.minCost ?? 0) &&
          (!effect.discardTopOnly || choice.zone !== 'discard' || choice.index === 0)
      })
      let allowed = eligible
      if (effect.mostExpensive && eligible.length > 0) {
        const highestCost = Math.max(...eligible.map(choice => getCard(choice.cardId).cost))
        allowed = eligible.filter(choice => getCard(choice.cardId).cost === highestCost)
      }
      const selectedKeys = new Set(allowed.map(choice => `${choice.zone}:${choice.index}:${choice.cardId}`))
      const required = Math.min(Math.max(0, Math.floor(effect.amount)), allowed.length)
      if (selected.length !== required || !selected.every(choice => selectedKeys.has(`${choice.zone}:${choice.index}:${choice.cardId}`))) {
        restore()
        return [logMessage(g, 'Choose the required eligible cards to Exile', 'log.decisionError.chooseRequiredEligibleCardsToExile')]
      }
      const exiled = getNemesisCardInstanceZone(g, 'strike_deck')
      const moved: string[] = []
      for (const choice of [...orderedByZoneRemoval(selected)].reverse()) {
        const source = getPlayerCardInstanceZone(g, targetId, choice.zone)
        const card = moveCardBetweenZones(g, source, choice.index, exiled, 0, 'effect', { reveal: true })
        if (card) moved.push(card.cardId)
      }
      resolution.lastSelectedCardCount = moved.length
      resolution.lastSelectedCardCost = moved.length > 0
        ? Math.max(...moved.map(cardId => getCard(cardId).cost)) : 0
      if (moved.length > 0) addRemainingEffects(resolution, [{ kind: 'await_card_motions' }])
      return [
        moved.length > 0
          ? logMessage(g, `Exiled ${moved.map(cardId => getCard(cardId).name).join(', ')}`,
            'log.nemesisDecision.exiledCards', { cards: moved.join(',') })
          : logMessage(g, 'No cards were Exiled', 'log.nemesisDecision.noCardsExiled'),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'move_cards_to_nemesis_specific_deck') {
      const deckName = specificDeckName(g)
      const blocked = g.nemesis.playArea.some(card =>
        (getCard(card.cardId) as import('../types').NemesisCardDef).blocksPlacementIntoSpecificDeck === true,
      )
      const validSelection = selected.every(choice =>
        cardChoiceMatches(choice, effect.source) &&
        (!effect.cardIds || effect.cardIds.includes(choice.cardId)) &&
        (!effect.cardNames || effect.cardNames.includes(getCard(choice.cardId).name)) &&
        (!effect.cardTypes || effect.cardTypes.includes(getCard(choice.cardId).type)),
      )
      if (blocked || !validSelection) {
        restore()
        return [blocked
          ? logMessage(g, `Cards cannot be placed into the ${deckName} right now`,
            'log.decisionError.cardsCannotBePlacedIntoDeckRightNow',
            { deckOwner: g.nemesis.definitionId, deck: deckName })
          : logMessage(g, `Choose only eligible cards for the ${deckName}`,
            'log.decisionError.chooseOnlyEligibleCardsForDeck',
            { deckOwner: g.nemesis.definitionId, deck: deckName })]
      }
      const vortex = getNemesisCardInstanceZone(g, 'strike_deck')
      const moved: string[] = []
      for (const choice of orderedByZoneRemoval(selected)) {
        const source = getPlayerCardInstanceZone(g, currentPlayerId, choice.zone)
        const card = moveCardBetweenZones(g, source, choice.index, vortex, 0, 'effect', { reveal: true })
        if (card) moved.push(card.cardId)
      }
      resolution.lastSelectedCardCount = moved.length
      return [
        moved.length > 0
          ? logMessage(g, `Placed ${moved.map(cardId => getCard(cardId).name).join(', ')} into the ${deckName}`,
            'log.nemesisDecision.placedIntoDeck',
            { cards: moved.join(','), deckOwner: g.nemesis.definitionId, deck: deckName })
          : logMessage(g, `No cards were placed into the ${deckName}`,
            'log.nemesisDecision.noCardsPlacedIntoDeck',
            { deckOwner: g.nemesis.definitionId, deck: deckName }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'resolve_corruptions') {
      const choice = selected[0]
      const owner = getPlayer(g, currentPlayerId)
      if (selected.length !== 1 || choice?.zone !== 'hand' ||
        getCard(choice.cardId).type !== 'corruption' || owner.hand[choice.index] !== choice.cardId) {
        restore()
        return [logMessage(g, 'Choose one Corruption from your hand', 'log.decisionError.chooseOneCorruptionFromHand')]
      }
      const outerContext = captureEffectContext(resolution)
      const source = getPlayerCardInstanceZone(g, owner.id, 'hand')
      const removed = moveCardToTemporary(g, source, choice.index,
        { zoneId: `temporary:corruption:${owner.id}`, zone: 'temporary', ownerId: owner.id, index: 0 }, 'effect')
      if (!removed) {
        restore()
        return [logMessage(g, 'The selected Corruption is no longer in hand', 'log.decisionError.selectedCorruptionNoLongerInHand')]
      }
      resolution.resolvingCorruption = {
        playerId: owner.id, cardId: removed.cardId, instanceId: removed.instanceId,
      }
      if (effect.timing === 'end_main') {
        const tracked = owner.corruptionsDrawnThisTurn ?? []
        const trackedIndex = tracked.indexOf(choice.cardId)
        if (trackedIndex >= 0) tracked.splice(trackedIndex, 1)
      }
      const cardContext: CardEffect = {
        kind: 'restore_effect_context', sourcePlayerId: owner.id, sourceCardOwnerId: owner.id,
        sourceCardId: choice.cardId, effectPlayerId: owner.id,
      }
      const cardEffects = matchingBlocks(choice.cardId, owner.id, g, { kind: 'on_play' }, undefined,
        owner.id, undefined, owner.id).flatMap(block => block.effects)
      addRemainingEffects(resolution, [
        cardContext,
        ...cardEffects,
        { kind: 'destroy_source_corruption' },
        outerContext,
        { kind: 'resolve_corruptions', timing: effect.timing },
      ])
      return [logMessage(g, `${owner.mageType} resolves ${getCard(choice.cardId).name}`,
        'log.nemesisDecision.resolvedCorruption',
        { playerMageType: owner.mageType, targetCardId: choice.cardId }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'place_card_on_top_of_own_deck') {
      const choice = selected[0]
      if (selected.length !== 1 || choice?.zone !== 'hand' || getPlayer(g, currentPlayerId).hand[choice.index] !== choice.cardId) {
        restore()
        return [logMessage(g, 'Choose one card from your hand', 'log.decisionError.chooseOneCardFromYourHand')]
      }
      const owner = getPlayer(g, currentPlayerId)
      const hand = getPlayerCardInstanceZone(g, owner.id, 'hand')
      const deck = getPlayerCardInstanceZone(g, owner.id, 'deck')
      const moved = moveCardBetweenZones(g, hand, choice!.index, deck, 0, 'return')
      if (!moved) {
        restore()
        return [logMessage(g, 'The selected card is no longer in hand', 'log.decisionError.selectedCardNoLongerInHand')]
      }
      return [logMessage(g, `Placed ${getCard(moved.cardId).name} on top of ${owner.mageType}'s deck`,
        'log.nemesisDecision.placedOnOwnDeck',
        { targetCardId: moved.cardId, playerMageType: owner.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'place_hand_card_on_ally_deck') {
      const choice = selected[0]
      const actorId = resolution.selectedActionPlayerId
      const recipientId = resolution.placementRecipientPlayerId
      const actor = actorId ? getPlayer(g, actorId) : null
      if (!actor || !recipientId || selected.length !== 1 || choice?.zone !== 'hand' ||
        !getPlayerTargets(g, actor.id, 'ally').some(target => target.playerId === recipientId) ||
        actor.hand[choice.index] !== choice.cardId) {
        restore()
        return [logMessage(g, 'Choose a card in the selected player’s hand and an ally to receive it', 'log.decisionError.chooseCardInSelectedPlayerHandAndAlly')]
      }
      const hand = getPlayerCardInstanceZone(g, actor.id, 'hand')
      const recipientDeck = getPlayerCardInstanceZone(g, recipientId, 'deck')
      const moved = moveCardBetweenZones(g, hand, choice!.index, recipientDeck, 0, 'return')
      if (!moved) {
        restore()
        return [logMessage(g, 'The selected card is no longer in hand', 'log.decisionError.selectedCardNoLongerInHand')]
      }
      resolution.selectedActionPlayerId = undefined
      resolution.placementRecipientPlayerId = undefined
      return [logMessage(g, `${actor.mageType} places ${getCard(moved.cardId).name} on top of ${getPlayer(g, recipientId).mageType}'s deck`,
        'log.nemesisDecision.placedOnAllyDeck',
        { playerMageType: actor.mageType, targetCardId: moved.cardId, recipientMageType: getPlayer(g, recipientId).mageType }),
        ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'discard_noncorruption_cards') {
      if (selected.length !== effect.amount || !selected.every(choice => choice.zone === 'hand' && getCard(choice.cardId).type !== 'corruption')) {
        restore()
        return [logMessage(g, `Choose ${effect.amount} non-Corruption card(s)`, 'log.decisionError.chooseNonCorruptionCards', { amount: effect.amount })]
      }
      const removed = discardSelectedCards(g, currentPlayerId, selected, true)
      return [
        logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}`, 'log.cards.discard',
          { cards: removed.join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'discard_noncorruptions_and_gain_corruptions') {
      const ownerId = resolution.selectedActionPlayerId ?? currentPlayerId
      if (!selected.every(choice => choice.zone === 'hand' && getCard(choice.cardId).type !== 'corruption') ||
        selected.length !== Math.min(effect.discardAmount, getPlayer(g, ownerId).hand.filter(id => getCard(id).type !== 'corruption').length)) {
        restore()
        return [logMessage(g, 'Choose the required number of non-Corruption cards', 'log.decisionError.chooseRequiredNumberOfNonCorruptionCards')]
      }
      const removed = discardSelectedCards(g, ownerId, selected, true)
      resolution.effectPlayerId = ownerId
      resolution.selectedActionPlayerId = undefined
      addRemainingEffects(resolution, [{ kind: 'gain_corruptions', amount: effect.corruptionAmount, target: 'self', destination: effect.destination }])
      return [
        logMessage(g, `${getPlayer(g, ownerId).mageType} discards ${removed.map(id => getCard(id).name).join(', ')}`,
          'log.cards.playerDiscard', { playerMageType: getPlayer(g, ownerId).mageType, cards: removed.join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'look_at_top_card_may_destroy') {
      const choice = selected[0]
      const owner = getPlayer(g, currentPlayerId)
      if (selected.length > 1 || (choice && (choice.zone !== 'deck' || owner.deck[choice.index] !== choice.cardId))) {
        restore()
        return [logMessage(g, 'The revealed top card has changed', 'log.decisionError.revealedTopCardChanged')]
      }
      if (choice) {
        const deck = getPlayerCardInstanceZone(g, owner.id, 'deck')
        const destroyed = destroyCardFromZone(g, deck, choice.index)
        if (destroyed) {
          const destroyTriggerEffects = destroyedCardTriggerEffects(
            [{ cardId: destroyed, destroyedByPlayerId: owner.id }],
            undefined,
            captureEffectContext(resolution),
          )
          if (destroyTriggerEffects.length > 0) addRemainingEffects(resolution, destroyTriggerEffects)
        }
      }
      return [
        choice
          ? logMessage(g, `Destroyed ${getCard(choice.cardId).name} from the top of the deck`, 'log.cards.destroyTop',
            { targetCardId: choice.cardId })
          : logMessage(g, 'Kept the revealed card on top of the deck', 'log.cards.keepTop'),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'select_breach_upgrade_card') {
      const choice = selected[0]
      const candidate = choice && decision.candidates.find(item =>
        item.zone === choice.zone && item.index === choice.index && item.cardId === choice.cardId,
      )
      const owner = getPlayer(g, effect.ownerId)
      const card = choice ? getCard(choice.cardId) : null
      const breach = owner.breaches.find(item => item.index === effect.breachIndex)
      if (decision.source !== 'specific_deck' || decision.ownerId !== owner.id || selected.length !== 1 ||
        !choice || choice.zone !== 'specific_deck' || !candidate || candidate.disabled ||
        !card || card.type !== 'breach_upgrade' || (owner.knowledge ?? 0) < card.cost ||
        !breach || !isPresentBreach(breach)) {
        restore()
        return [logMessage(g, 'The selected Breach Upgrade is no longer available or affordable', 'log.decisionError.selectedBreachUpgradeUnavailableOrAffordable')]
      }
      addRemainingEffects(resolution, [{
        kind: 'install_breach_upgrade_card',
        cardId: card.id,
        breachIndex: effect.breachIndex,
        ownerId: owner.id,
      }])
      return [logMessage(g, `Selected ${card.name}`, 'log.nemesisDecision.selectedBreachUpgrade',
        { targetCardId: card.id }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'reveal_firethorns') {
      const owner = getPlayer(g, selectionOwnerId)
      if (decision.source !== 'deck_or_discard' || decision.ownerId !== owner.id ||
        !selected.every(choice => cardChoiceMatches(choice, 'deck_or_discard') && getCard(choice.cardId).name.includes('Firethorn'))) {
        restore()
        return [logMessage(g, 'Choose up to two Firethorns from the revealed deck and discard cards', 'log.decisionError.chooseUpToTwoFirethorns')]
      }
      const moved = moveSelectedPlayerCards(
        g, owner.id, orderedByZoneRemoval(selected), 'hand', 'gain', 'bottom',
      ).map(card => card.cardId)
      resolution.lastSelectedCardCount = moved.length
      resolution.firethornPlayerIndex = (resolution.firethornPlayerIndex ?? 0) + 1
      resolution.firethornCurrentPlayerId = undefined
      addRemainingEffects(resolution, [effect])
      return [
        moved.length > 0
          ? logMessage(g, `${owner.mageType} puts ${moved.map(id => getCard(id).name).join(', ')} into hand`,
            'log.nemesisDecision.putFirethornsIntoHand',
            { playerMageType: owner.mageType, cards: moved.join(',') })
          : logMessage(g, `${owner.mageType} skips the Firethorn cards`,
            'log.nemesisDecision.skipsFirethorns', { playerMageType: owner.mageType }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'cycle_specific_deck_with_in_play_treasure') {
      const owner = getPlayer(g, resolution.sourcePlayerId ?? currentPlayerId)
      resolution.effectPlayerId = owner.id
      const choice = selected[0]
      const treasure = choice && getCard(choice.cardId)
      if (decision.source !== 'player_cards_in_play' || selected.length !== 1 || choice?.zone !== 'player_cards_in_play' ||
        !treasure || treasure.type !== 'treasure' || treasure.treasureLevel !== 3 ||
        owner.playerCardsInPlay?.[choice.index] !== choice.cardId || !owner.specificDeck?.[0]) {
        restore()
        return [logMessage(g, 'The level-3 Treasure or Vault card is no longer available', 'log.decisionError.level3TreasureOrVaultUnavailable')]
      }
      rememberSpecificDeckCard(g, owner, owner.specificDeck[0]!, 0)
      const specificDeck = getPlayerCardInstanceZone(g, owner.id, 'specific_deck')
      const inPlay = getPlayerCardInstanceZone(g, owner.id, 'player_cards_in_play')
      const returnedInstanceId = inPlay.instanceIds[choice.index]
      const incoming = moveCardBetweenZones(g, specificDeck, 0, inPlay, inPlay.cards.length, 'effect')
      if (!incoming || !returnedInstanceId) {
        restore()
        return [logMessage(g, 'The level-3 Treasure or Vault card is no longer available', 'log.decisionError.level3TreasureOrVaultUnavailable')]
      }
      const returnedIndex = inPlay.instanceIds.indexOf(returnedInstanceId)
      moveCardBetweenZones(g, inPlay, returnedIndex, specificDeck, specificDeck.cards.length, 'effect')
      rememberSpecificDeckCard(g, owner, choice.cardId, specificDeck.cards.length - 1)
      rememberSpecificDeckTop(g, owner)
      addRemainingEffects(resolution, putPlayerCardIntoPlay(
        g, owner.id, incoming.cardId, resolution.sourcePlayerId ?? currentPlayerId,
        captureEffectContext(resolution), incoming.instanceId,
      ))
      return [logMessage(g, `Exchanged ${treasure.name} for ${getCard(incoming.cardId).name} from Tressa's Vault`,
        'log.nemesisDecision.exchangedTreasure',
        { targetCardId: choice.cardId, incomingCardId: incoming.cardId }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'discard_cards') {
      if (!selected.every(choice => cardChoiceMatches(choice, effect.source))) {
        restore()
        return [logMessage(g, 'Invalid card source', 'log.decisionError.invalidCardSource')]
      }
      if (effect.cardType && !selected.every(choice => getCard(choice.cardId).type === effect.cardType)) {
        restore()
        return [logMessage(g, 'Invalid card type', 'log.decisionError.invalidCardType')]
      }
      if (effect.cardIds && !selected.every(choice => effect.cardIds!.includes(choice.cardId))) {
        restore()
        return [logMessage(g, 'Choose only the specified card', 'log.decisionError.chooseOnlySpecifiedCard')]
      }
      if (effect.minCost !== undefined && !selected.every(choice => getCard(choice.cardId).cost >= effect.minCost!)) {
        restore()
        return [logMessage(g, `Choose only cards costing ${effect.minCost} Aether or more`, 'log.decisionError.chooseCardsCostingAtLeast', { minCost: effect.minCost })]
      }
      if (effect.mostExpensive) {
        const candidates = getCardChoices(g, currentPlayerId, effect.source)
          .filter(choice => (!effect.cardType || getCard(choice.cardId).type === effect.cardType) &&
            (!effect.cardIds || effect.cardIds.includes(choice.cardId)) &&
            getCard(choice.cardId).cost >= (effect.minCost ?? 0))
        const maximumCost = candidates.length > 0
          ? Math.max(...candidates.map(choice => getCard(choice.cardId).cost))
          : Number.NEGATIVE_INFINITY
        if (!selected.every(choice => getCard(choice.cardId).cost === maximumCost)) {
          restore()
          return [logMessage(g, 'Choose only the most expensive eligible card(s)', 'log.decisionError.chooseOnlyMostExpensiveEligibleCards')]
        }
      }
      if (effect.selectionMode === 'one_at_a_time' && effect.sequentialProgress) {
        if (selected.length !== 1 || selected[0]?.zone !== 'hand') {
          restore()
          return [logMessage(g, 'Choose one card from hand to discard', 'log.decisionError.chooseOneCardFromHandToDiscard')]
        }
        let eligible = getCardChoices(g, currentPlayerId, 'hand')
          .filter(choice => (!effect.cardType || getCard(choice.cardId).type === effect.cardType) &&
            (!effect.cardIds || effect.cardIds.includes(choice.cardId)) &&
            getCard(choice.cardId).cost >= (effect.minCost ?? 0))
        if (effect.mostExpensive && eligible.length > 0) {
          const highestCost = Math.max(...eligible.map(choice => getCard(choice.cardId).cost))
          eligible = eligible.filter(choice => getCard(choice.cardId).cost === highestCost)
        }
        if (!selectedChoicesAreCurrent(g, currentPlayerId, eligible, selected)) {
          restore()
          return [logMessage(g, 'The selected card is no longer available to discard', 'log.decisionError.selectedCardUnavailableToDiscard')]
        }
        const progress = effect.sequentialProgress
        const removed = discardSelectedCards(g, currentPlayerId, selected, true)
        const discarded = progress.discarded + removed.length
        const highestCost = Math.max(progress.highestCost,
          ...removed.map(cardId => getCard(cardId).cost))
        const remaining = Math.max(0, progress.remaining - removed.length)
        resolution.lastSelectedCardCount = discarded
        resolution.lastSelectedCardCost = highestCost
        if (effect.restoreToSourceAfterSelection && remaining === 0) {
          resolution.effectPlayerId = resolution.sourcePlayerId ?? currentPlayerId
        }
        if (remaining > 0) {
          addRemainingEffects(resolution, [{
            ...effect,
            amount: remaining,
            minAmount: remaining,
            maxAmount: remaining,
            selectionMode: 'one_at_a_time',
            sequentialProgress: { remaining, discarded, highestCost },
          }])
        }
        if (removed.length > 0) addRemainingEffects(resolution, [{ kind: 'await_card_motions' }])
        return [
          removed.length > 0
            ? logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}`, 'log.cards.discard',
              { cards: removed.join(',') })
            : logMessage(g, 'No cards were discarded', 'log.nemesisDecision.noCardsDiscarded'),
          ...runEffectResolution(g, resolution),
        ]
      }
      const removed = discardSelectedCards(g, currentPlayerId, selected, true)
      resolution.lastSelectedCardCount = removed.length
      resolution.lastSelectedCardCost = removed.length > 0 ? Math.max(...removed.map(id => getCard(id).cost)) : 0
      if (effect.restoreToSourceAfterSelection) {
        resolution.effectPlayerId = resolution.sourcePlayerId ?? currentPlayerId
      }
      return [
        logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}`, 'log.cards.discard',
          { cards: removed.join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'draw_and_discard_cards') {
      if (selected.length !== effect.discardAmount || !selected.every(choice => choice.zone === 'hand')) {
        restore()
        return [logMessage(g, `Choose exactly ${effect.discardAmount} card(s) from hand`, 'log.decisionError.chooseExactlyCardsFromHand', { discardAmount: effect.discardAmount })]
      }
      const target = getPlayer(g, resolution.effectPlayerId ?? currentPlayerId)
      const removed = discardSelectedCards(g, target.id, selected, true)
      return [
        logMessage(g, `${target.mageType} discards ${removed.map(id => getCard(id).name).join(', ')}`,
          'log.cards.playerDiscard', { playerMageType: target.mageType, cards: removed.join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'reveal_top_cards_for_discard') {
      if (!selected.every(choice => choice.zone === 'deck')) {
        restore()
        return [logMessage(g, 'Choose cards from the revealed top of the deck', 'log.decisionError.chooseCardsFromRevealedTopOfDeck')]
      }
      const owner = getPlayer(g, currentPlayerId)
      if (effect.reorderRemaining) {
        const order = answer.order ?? decision.candidates
        const validOrder = decision.reorderable === true && order.length === decision.candidates.length &&
          selectedChoicesAreCurrent(g, owner.id, decision.candidates, order) &&
          decision.candidates.every((choice, index) => choice.index === index && owner.deck[index] === choice.cardId)
        if (!validOrder) {
          restore()
          return [logMessage(g, 'The revealed cards or their order are no longer valid', 'log.decisionError.revealedCardsOrOrderNoLongerValid')]
        }
        const selectedKeys = new Set(selected.map(choice => `${choice.zone}:${choice.index}:${choice.cardId}`))
        const discardedChoices = order.filter(choice =>
          selectedKeys.has(`${choice.zone}:${choice.index}:${choice.cardId}`),
        )
        const reordered = takePlayerDeckInstancesAt(
          g, owner, Array.from({ length: decision.candidates.length }, (_, index) => index),
        )
        const refsByIndex = new Map(reordered.map((card, index) => [index, card]))
        const returnedToTop = order.filter(choice =>
          !selectedKeys.has(`${choice.zone}:${choice.index}:${choice.cardId}`),
        ).map(choice => refsByIndex.get(choice.index)!).filter(Boolean)
        putPlayerDeckInstancesOnTop(g, owner, returnedToTop)
        const discard = getPlayerCardInstanceZone(g, owner.id, 'discard')
        for (let index = 0; index < discardedChoices.length; index += 1) {
          const choice = discardedChoices[index]!
          const card = refsByIndex.get(choice.index)
          if (!card) continue
          placeTemporaryCardInZone(g, card.instanceId, card.cardId,
            { zoneId: `temporary:deck_reveal:${owner.id}`, zone: 'temporary', ownerId: owner.id, index: choice.index },
            discard, index, 'discard', card.revealed)
        }
        return [
          discardedChoices.length > 0
            ? logMessage(g, `Discarded ${discardedChoices.map(choice => getCard(choice.cardId).name).join(', ')}`,
              'log.cards.discard', { cards: discardedChoices.map(choice => choice.cardId).join(',') })
            : logMessage(g, 'Kept the revealed cards on top of the deck', 'log.cards.keepMany'),
          ...runEffectResolution(g, resolution),
        ]
      }
      const selectedByIndex = new Map(selected.map(choice => [choice.index, choice.cardId]))
      if ([...selectedByIndex.entries()].some(([index, cardId]) => owner.deck[index] !== cardId)) {
        restore()
        return [logMessage(g, 'The revealed cards are no longer on top of the deck', 'log.decisionError.revealedCardsNoLongerOnTopOfDeck')]
      }
      const deckZone = getPlayerCardInstanceZone(g, owner.id, 'deck')
      const originalIndexByInstanceId = new Map(deckZone.instanceIds.map((instanceId, index) => [instanceId, index]))
      const removed = takePlayerDeckInstancesAt(g, owner, [...selectedByIndex.keys()])
      const discard = getPlayerCardInstanceZone(g, owner.id, 'discard')
      const discardOrder = removed
      for (let index = 0; index < discardOrder.length; index += 1) {
        const card = discardOrder[index]!
        placeTemporaryCardInZone(g, card.instanceId, card.cardId,
          { zoneId: `player:${owner.id}:deck`, zone: 'deck', ownerId: owner.id, index: originalIndexByInstanceId.get(card.instanceId) ?? 0 },
          discard, 0, 'discard', card.revealed)
      }
      return [
        logMessage(g, `Discarded ${removed.map(card => getCard(card.cardId).name).join(', ')}`, 'log.cards.discard',
          { cards: removed.map(card => card.cardId).join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'destroy_cards') {
      if (effect.source !== 'self' && !selected.every(choice => cardChoiceMatches(choice, effect.source as CardSelectionSource))) {
        restore()
        return [logMessage(g, 'Invalid card source', 'log.decisionError.invalidCardSource')]
      }
      if (!selected.every(choice =>
        getCard(choice.cardId).cannotBeDestroyed !== true &&
        (!effect.discardTopOnly || choice.zone !== 'discard' || choice.index === 0) &&
        (!effect.cardType || getCard(choice.cardId).type === effect.cardType) &&
        (!effect.cardTypes || effect.cardTypes.includes(getCard(choice.cardId).type)) &&
        getCard(choice.cardId).cost >= (effect.minCost ?? 0),
      )) {
        restore()
        return [logMessage(g, 'Choose only eligible cards to destroy', 'log.decisionError.chooseOnlyEligibleCardsToDestroy')]
      }
      const removed = destroySelectedPlayerCards(g, currentPlayerId, selected)
      resolution.lastSelectedCardCount = removed.length
      resolution.lastSelectedCardCost = removed.length > 0 ? Math.max(...removed.map(id => getCard(id).cost)) : 0
      const destroyedByPlayerId = resolution.sourcePlayerId ?? currentPlayerId
      const destroyTriggerEffects = destroyedCardTriggerEffects(
        removed.map(cardId => ({ cardId, destroyedByPlayerId })),
        effect.suppressSourceOnDestroy,
        captureEffectContext(resolution),
      )
      if (destroyTriggerEffects.length > 0) addRemainingEffects(resolution, destroyTriggerEffects)
      if (effect.restoreToSourceAfterSelection) {
        resolution.effectPlayerId = resolution.sourcePlayerId ?? currentPlayerId
      }
      return [
        removed.length > 0
          ? logMessage(g, `Destroyed ${removed.map(id => getCard(id).name).join(', ')}`, 'log.cards.destroy',
            { cards: removed.join(',') })
          : logMessage(g, 'Skipped destroying a card', 'log.nemesisDecision.skippedDestroyCard'),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'destroy_cards_equal_to_power_tokens') {
      if (selected.length === 0 || !selected.every(choice => cardChoiceMatches(choice, 'hand_or_discard'))) {
        restore()
        return [logMessage(g, 'Choose cards from hand or discard pile', 'log.decisionError.chooseCardsFromHandOrDiscard')]
      }
      if (selected.some(choice => getCard(choice.cardId).cannotBeDestroyed)) {
        restore()
        return [logMessage(g, 'The selected card cannot be destroyed', 'log.decisionError.selectedCardCannotBeDestroyed')]
      }
      const tokenOwner = getPlayer(g, effect.playerId ?? resolution.sourceCardOwnerId ?? resolution.sourcePlayerId ?? currentPlayerId)
      const target = getPlayer(g, effect.playerId ?? currentPlayerId)
      const count = playerCardPowerTokenCount(tokenOwner, effect.cardId)
      if (selected.length !== count || !selectedChoicesAreCurrent(g, target.id, decision.candidates, selected)) {
        restore()
        return [logMessage(g, `Choose exactly ${count} card(s) to destroy`, 'log.decisionError.chooseExactlyCardsToDestroy', { count })]
      }
      const removed = destroySelectedPlayerCards(g, target.id, selected)
      addRemainingEffects(resolution, [{ kind: 'destroy_player_card_in_play', cardId: effect.cardId, playerId: tokenOwner.id }])
      const destroyTriggerEffects = destroyedCardTriggerEffects(
        removed.map(cardId => ({ cardId, destroyedByPlayerId: resolution.sourcePlayerId ?? target.id })),
        undefined,
        captureEffectContext(resolution),
      )
      if (destroyTriggerEffects.length > 0) addRemainingEffects(resolution, destroyTriggerEffects)
      return [
        logMessage(g, `Destroyed ${removed.map(id => getCard(id).name).join(', ')}`, 'log.cards.destroy',
          { cards: removed.join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'move_cards_to_swap_zone') {
      if (!selected.every(choice => cardChoiceMatches(choice, effect.source) && cardNameMatchesAny(choice.cardId, effect.nameIncludes))) {
        restore()
        return [logMessage(g, 'Only matching Crystal or Spark cards can enter the Swap zone', 'log.decisionError.onlyMatchingCrystalOrSparkToSwap')]
      }
      const moved = moveSelectedPlayerCards(
        g, currentPlayerId, orderedByZoneRemoval(selected), 'swap_zone', 'swap', 'bottom',
      ).map(card => card.cardId)
      return [
        ...(moved.length > 0 ? [`Moved ${moved.map(id => getCard(id).name).join(', ')} to the Swap zone`] : []),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'gain_card_from_swap_zone') {
      const choice = selected[0]
      if (!choice || selected.length !== 1 || !cardNameMatchesAny(choice.cardId, effect.nameIncludes)) {
        restore()
        return [logMessage(g, 'Choose one matching card from the Swap zone', 'log.decisionError.chooseOneMatchingCardFromSwapZone')]
      }
      const player = getPlayer(g, currentPlayerId)
      const cardId = gainSwapZoneCard(g, player, choice)
      if (!cardId) {
        restore()
        return [logMessage(g, 'The selected Swap zone card is no longer available', 'log.decisionError.selectedSwapZoneCardUnavailable')]
      }
      return [
        logMessage(g, `Gained ${getCard(cardId).name} from the Swap zone`, 'log.cards.swap', { targetCardId: cardId }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'reveal_specific_deck' && effect.mode === 'put_one_into_play') {
      const reveal = resolution.specificDeckReveal
      const selectedChoice = selected[0]
      const owner = reveal ? getPlayer(g, reveal.playerId) : null
      const selectedIndex = selectedChoice?.index
      if (!reveal || !owner || !selectedChoice || selectedChoice.zone !== 'specific_deck' ||
        !Number.isInteger(selectedIndex) || selectedIndex! < 0 ||
        reveal.cards[selectedIndex!] !== selectedChoice.cardId) {
        restore()
        return [logMessage(g, 'Choose one revealed Mage-specific card to put into play', 'log.decisionError.chooseOneRevealedMageSpecificCardToPutIntoPlay')]
      }
      const specificDeck = getPlayerCardInstanceZone(g, owner.id, 'specific_deck')
      const revealed = specificDeck.cards.slice(0, reveal.cards.length)
      const revealedInstanceIds = specificDeck.instanceIds.slice(0, reveal.cards.length)
      if (revealed.length !== reveal.cards.length || revealed.some((cardId, index) => cardId !== reveal.cards[index]) ||
        (reveal.instanceIds && revealedInstanceIds.some((instanceId, index) => instanceId !== reveal.instanceIds![index]))) {
        restore()
        return [logMessage(g, 'The revealed Mage-specific cards are no longer available', 'log.decisionError.revealedMageSpecificCardsUnavailable')]
      }
      const putIntoPlay = revealed[selectedIndex!]
      if (!putIntoPlay) {
        restore()
        return [logMessage(g, 'The selected Mage-specific card is no longer available', 'log.decisionError.selectedMageSpecificCardUnavailable')]
      }
      const incomingInstanceId = revealedInstanceIds[selectedIndex!]
      const inPlay = getPlayerCardInstanceZone(g, owner.id, 'player_cards_in_play')
      const incomingIndex = incomingInstanceId ? specificDeck.instanceIds.indexOf(incomingInstanceId) : -1
      const incoming = incomingIndex < 0 ? undefined
        : moveCardBetweenZones(g, specificDeck, incomingIndex, inPlay, inPlay.cards.length, 'gain')
      if (!incoming) {
        restore()
        return [logMessage(g, 'The selected Mage-specific card is no longer available', 'log.decisionError.selectedMageSpecificCardUnavailable')]
      }
      for (let index = 0; index < revealedInstanceIds.length; index += 1) {
        if (index === selectedIndex) continue
        const instanceId = revealedInstanceIds[index]!
        const sourceIndex = specificDeck.instanceIds.indexOf(instanceId)
        if (sourceIndex >= 0) moveCardBetweenZones(g, specificDeck, sourceIndex, specificDeck, specificDeck.cards.length, 'reorder')
      }
      rememberSpecificDeckTop(g, owner)
      resolution.specificDeckReveal = undefined
      addRemainingEffects(resolution, putPlayerCardIntoPlay(
        g, owner.id, putIntoPlay, resolution.sourcePlayerId ?? currentPlayerId,
        captureEffectContext(resolution), incoming.instanceId,
      ))
      return [logMessage(g, `Put ${getCard(putIntoPlay).name} into play`,
        'log.nemesisDecision.putIntoPlay', { targetCardId: putIntoPlay }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'play_card_from_hand') {
      const choice = selected[0]
      if (!choice || choice.zone !== 'hand' || getCard(choice.cardId).type !== effect.cardType) {
        restore()
        return [logMessage(g, 'Invalid card choice', 'log.decisionError.invalidCardChoice')]
      }
      resolution.selectedCardId = choice.cardId
      resolution.selectedCardInstanceId = getPlayerCardInstanceZone(g, currentPlayerId, 'hand').instanceIds[choice.index]
      addRemainingEffects(resolution, [effect])
      return runEffectResolution(g, resolution)
    }
    if (effect.kind === 'return_card_to_hand') {
      const choice = selected[0]
      if (!choice || !cardChoiceMatches(choice, effect.source)) {
        restore()
        return [logMessage(g, 'Invalid card choice', 'log.decisionError.invalidCardChoice')]
      }
      const returned = returnSelectedCard(g, currentPlayerId, choice)
      if (!returned) {
        restore()
        return [logMessage(g, 'Card selection is no longer valid', 'log.decisionError.cardSelectionNoLongerValid')]
      }
      return [logMessage(g, `Returned ${getCard(returned).name} to hand`,
        'log.nemesisDecision.returnedCardToHand', { targetCardId: returned }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'return_cards_to_hand') {
      if (!selected.every(choice => choice.zone === effect.source &&
        (effect.cardTypes ?? ['spell']).includes(getCard(choice.cardId).type) &&
        (effect.maxCost === undefined || getCard(choice.cardId).cost <= effect.maxCost))) {
        restore()
        return [logMessage(g, 'Invalid card selection', 'log.decisionError.invalidCardSelection')]
      }
      const returned = moveSelectedPlayerCards(
        g, currentPlayerId, orderedByZoneRemoval(selected).reverse(), 'hand', 'return', 'bottom',
      ).map(card => card.cardId)
      return [logMessage(g, `Returned ${returned.map(id => getCard(id).name).join(', ')} to hand`,
        'log.nemesisDecision.returnedCardsToHand',
        { cards: returned.join(',') }), ...runEffectResolution(g, resolution)]
    }
    restore()
    return [logMessage(g, 'Card selection does not match the pending effect', 'log.decisionError.cardSelectionDoesNotMatchPendingEffect')]
  } else if (answer.kind === 'select_prepped_spells') {
    if (decision.kind !== 'select_prepped_spells') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    if (effect.kind === 'cast_any_number_prepped_spells') {
      const selected = answer.choices
      if (selected.length < decision.min || selected.length > decision.max) {
        restore()
        return [logMessage(g, `Choose between ${decision.min} and ${decision.max} prepped spell(s)`, 'log.decisionError.chooseBetweenPreppedSpells', { min: decision.min, max: decision.max })]
      }
      const candidateKeys = new Set(decision.candidates.map(choice =>
        `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`))
      const selectedKeys = new Set<string>()
      for (const choice of selected) {
        const key = `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`
        const owner = getPlayer(g, choice.playerId)
        const breach = owner.breaches.find(item => item.index === choice.breachIndex)
        if (selectedKeys.has(key) || !candidateKeys.has(key) ||
          !breach || breach.prepSpells[choice.spellIndex] !== choice.cardId) {
          restore()
          return [logMessage(g, 'Invalid prepped spell choice', 'log.decisionError.invalidPreppedSpellChoice')]
        }
        selectedKeys.add(key)
      }
      addRemainingEffects(resolution, selected.map(choice => ({
        kind: 'cast_specific_prepped_spell', choice,
      } satisfies CardEffect)))
      return runEffectResolution(g, resolution)
    }
    if (decision.kind !== 'select_prepped_spells' ||
      (effect.kind !== 'discard_prepped_spells' &&
        effect.kind !== 'discard_prepped_spells_collectively' &&
        effect.kind !== 'deal_gravehold_damage_with_spell_discard' &&
        !(effect.kind === 'cast_prepped_spell' && effect.allowSkip && decision.confirmSelection))) {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const selected = answer.choices
    if (selected.length < decision.min || selected.length > decision.max) {
      restore()
      return [logMessage(g, `Choose between ${decision.min} and ${decision.max} prepped spell(s)`, 'log.decisionError.chooseBetweenPreppedSpells', { min: decision.min, max: decision.max })]
    }
    const candidateKeys = new Set(decision.candidates.map(choice =>
      `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`))
    const selectedKeys = new Set<string>()
    for (const choice of selected) {
      const key = `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`
      if (selectedKeys.has(key) || !candidateKeys.has(key)) {
        restore()
        return [logMessage(g, 'Invalid prepped spell choice', 'log.decisionError.invalidPreppedSpellChoice')]
      }
      const owner = getPlayer(g, choice.playerId)
      const breach = owner.breaches.find(item => item.index === choice.breachIndex)
      if (!breach || breach.prepSpells[choice.spellIndex] !== choice.cardId) {
        restore()
        return [logMessage(g, 'The selected prepped spell is no longer available', 'log.decisionError.selectedPreppedSpellUnavailable')]
      }
      selectedKeys.add(key)
    }
    if (effect.kind === 'deal_gravehold_damage_with_spell_discard') {
      const discarded = discardPreppedSpellChoices(g, selected, true)
      const damage = Math.max(0, effect.amount - selected.length * effect.reductionPerSpell)
      const message = dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, damage)
      return [
        logMessage(g, `Discarded ${discarded.map(name => name).join(', ')} to reduce Gravehold damage`,
          'log.cards.reduce', { cards: selected.map(choice => choice.cardId).join(',') }),
        message,
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'cast_prepped_spell') {
      if (selected.length === 0) {
        return [logMessage(g, 'Skipped casting a prepped spell',
        'log.nemesisDecision.skippedPreppedSpell'), ...runEffectResolution(g, resolution)]
      }
      const choice = selected[0]!
      resolution.selectedPreppedSpell = choice
      resolution.confirmedPreppedSpell = choice
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `Selected ${choice.cardName} to cast`,
        'log.nemesisDecision.selectedPreppedSpellToCast',
        { targetCardId: choice.cardId }), ...runEffectResolution(g, resolution)]
    }
    const requiredKeys = (decision.requiredChoices ?? []).map(choice =>
      `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`)
    if (requiredKeys.some(key => !selectedKeys.has(key))) {
      restore()
      return [logMessage(g, 'All required prepped spells must be selected', 'log.decisionError.allRequiredPreppedSpellsMustBeSelected')]
    }
    discardPreppedSpellChoices(g, selected, true,
      effect.kind === 'discard_prepped_spells' && effect.destroy === true)
    if (effect.kind === 'discard_prepped_spells') resolution.selectedActionPlayerId = undefined
    return [
      logMessage(g, `Discarded ${selected.map(choice => choice.cardName).join(', ')}`, 'log.cards.discardPrep',
        { cards: selected.map(choice => choice.cardId).join(',') }),
      ...runEffectResolution(g, resolution),
    ]
  } else if (answer.kind === 'select_collective_cards') {
    if (decision.kind !== 'select_collective_cards') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const selected = answer.choices
    if (selected.length < decision.min || selected.length > decision.max ||
      !selectedCollectiveCardsAreCurrent(g, decision.candidates, selected)) {
      restore()
      return [logMessage(g, 'Collective card selection is no longer valid', 'log.decisionError.collectiveCardSelectionNoLongerValid')]
    }
    if (effect.kind === 'discard_cards_collectively') {
      const amount = amountValue(g, effectPlayerId(g, resolution), effect.amount, resolution.sourceCardId)
      if (selected.length !== amount) {
        restore()
        return [logMessage(g, `Choose exactly ${amount} card(s) to discard collectively`, 'log.decisionError.chooseExactlyCardsToDiscardCollectively', { amount })]
      }
      const removed = discardCollectiveCards(g, selected, true)
      return [
        logMessage(g, `Players collectively discard ${removed.map(id => getCard(id).name).join(', ')}`,
          'log.cards.collective', { cards: removed.join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'deal_gravehold_damage_with_gem_discard') {
      if (!selected.every(item => getCard(item.choice.cardId).type === 'gem')) {
        restore()
        return [logMessage(g, 'Only gems may be discarded for this effect', 'log.decisionError.onlyGemsMayBeDiscarded')]
      }
      const removed = discardCollectiveCards(g, selected, true)
      const damage = Math.max(0, effect.amount - selected.length * effect.reductionPerGem)
      const message = dealDamage(g, { kind: 'gravehold', id: 'gravehold', label: 'Gravehold' }, damage)
      return [
        logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')} to reduce damage`,
          'log.cards.reduce', { cards: removed.join(',') }),
        message,
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'devouring_wave_discard_and_gain') {
      if (selected.length !== decision.max || !selected.every(item => getCard(item.choice.cardId).cost >= 2)) {
        restore()
        return [logMessage(g, `Choose exactly ${decision.max} card(s) costing 2 Aether or more`, 'log.decisionError.chooseExactlyCardsCostingTwoAether', { max: decision.max })]
      }
      const removed = discardCollectiveCards(g, selected, true)
      const trinkets = ensureTrinketDeckState(g)
      const trinketDeck = getNemesisCardInstanceZone(g, 'trinket_deck')
      for (const item of selected) {
        const cardId = trinketDeck.cards[0]
        if (cardId) {
          const recipient = getPlayer(g, item.playerId)
          const hand = getPlayerCardInstanceZone(g, recipient.id, 'hand')
          const moved = moveCardBetweenZones(g, trinketDeck, 0, hand, hand.cards.length, 'gain')
          if (moved) rememberOwnedTrinketInstance(recipient, moved.instanceId)
        }
      }
      return [
        logMessage(g, `Discarded ${removed.map(id => getCard(id).name).join(', ')}; each selected player gains a Trinket into hand`,
          'log.cards.discardTrinket', { cards: removed.join(',') }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'resolve_recall') {
      if (selected.length === 0) return [logMessage(g, 'Skipped Recall',
        'log.nemesisDecision.skippedRecall'), ...runEffectResolution(g, resolution)]
      if (selected.length !== 1) {
        restore()
        return [logMessage(g, 'Choose at most one Recall card', 'log.decisionError.chooseAtMostOneRecallCard')]
      }
      const choice = selected[0]!
      const owner = getPlayer(g, choice.playerId)
      const cardId = choice.choice.cardId
      const ordinal = owner.discard.slice(0, choice.choice.index).filter(id => id === cardId).length
      const recallActorId = resolution.sourcePlayerId ?? effectPlayerId(g, resolution)
      const blocks = matchingBlocks(cardId, owner.id, g, { kind: 'recall' }, undefined,
        owner.id, undefined, recallActorId)
      const used = getPlayerTurnEffects(owner).usedRecallEffects!
      const available = blocks.flatMap((block, blockIndex) => {
        const marker = recallBlockMarker(cardId, blockIndex)
        const alreadyUsed = ordinal < (used[marker] ?? 0)
        return effect.ignoreOncePerTurn === true || !alreadyUsed ? [{ block, marker, alreadyUsed }] : []
      })
      const chosen = available[0]
      if (!chosen || owner.discard[choice.choice.index] !== cardId) {
        restore()
        return [logMessage(g, 'That Recall effect is no longer available', 'log.decisionError.recallEffectUnavailable')]
      }
      if (!chosen.alreadyUsed) used[chosen.marker] = (used[chosen.marker] ?? 0) + 1
      // The chosen card supplies the Recall text and its physical owner, but
      // the Mage who selected it remains the effect actor. Thus "any ally"
      // excludes the initiator in multiplayer (the sole player counts as their
      // own ally in true solo), while source-card movement still uses owner.
      const restoreOuterContext = captureEffectContext(resolution)
      const recallScopeId = chosen.block.effectPlayerScope === 'owner' ? owner.id : recallActorId
      const recallContext: CardEffect = {
        ...captureEffectContext(resolution),
        kind: 'restore_effect_context',
        sourcePlayerId: recallScopeId,
        sourceCardOwnerId: owner.id,
        sourceCardId: cardId,
        effectPlayerId: recallScopeId,
      }
      const repeatedEffects = Array.from(
        { length: Math.max(0, effect.maxTimes) },
        () => [recallContext, ...chosen.block.effects],
      ).flat()
      addRemainingEffects(resolution, [...repeatedEffects, restoreOuterContext])
      return [logMessage(g, `Resolved Recall from ${getCard(cardId).name}`,
        'log.nemesisDecision.resolvedRecall', { targetCardId: cardId }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'cast_selected_spell_from_hand' && decision.repeat === true) {
      const selectedSpell = selected[0]
      const owner = getPlayer(g, effect.playerId)
      if (selected.length !== 1 || !selectedSpell ||
        selectedSpell.playerId !== effect.playerId ||
        selectedSpell.choice.zone !== 'hand' ||
        selectedSpell.choice.cardId !== effect.cardId ||
        owner.hand[selectedSpell.choice.index] !== effect.cardId ||
        (effect.instanceId !== undefined &&
          getPlayerCardInstanceZone(g, owner.id, 'hand').instanceIds[selectedSpell.choice.index] !== effect.instanceId)) {
        restore()
        return [logMessage(g, 'Confirm the same spell from the same ally hand', 'log.decisionError.confirmSameSpellFromSameAllyHand')]
      }
      addRemainingEffects(resolution, [{ ...effect, repeatConfirmed: true }])
      return [logMessage(g, `Confirmed ${getCard(effect.cardId).name} for another cast`,
        'log.nemesisDecision.confirmedRepeatCast', { targetCardId: effect.cardId }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'cast_spell_from_hand') {
      const selectedSpell = selected[0]
      if (selected.length !== 1 || !selectedSpell ||
        !isAlly(g, effectPlayerId(g, resolution), selectedSpell.playerId) ||
        selectedSpell.choice.zone !== 'hand' ||
        getCard(selectedSpell.choice.cardId).type !== 'spell') {
        restore()
        return [logMessage(g, 'Choose exactly one spell from an ally hand', 'log.decisionError.chooseExactlyOneSpellFromAllyHand')]
      }
      const instanceId = getPlayerCardInstanceZone(
        g, selectedSpell.playerId, 'hand',
      ).instanceIds[selectedSpell.choice.index]
      if (!instanceId) {
        restore()
        return [logMessage(g, 'The selected ally spell is no longer in hand', 'log.decisionError.selectedAllySpellNoLongerInHand')]
      }
      addRemainingEffects(resolution, [{
        kind: 'cast_selected_spell_from_hand',
        playerId: selectedSpell.playerId,
        cardId: selectedSpell.choice.cardId,
        remaining: Math.max(1, effect.times),
        instanceId,
      }])
      return runEffectResolution(g, resolution)
    }
    restore()
    return [logMessage(g, 'Collective card selection does not match the pending effect', 'log.decisionError.collectiveCardSelectionDoesNotMatchPendingEffect')]
  } else if (answer.kind === 'select_market_pile') {
    if (decision.kind !== 'select_market_pile' ||
      (effect.kind !== 'devour_market_cards' && effect.kind !== 'set_next_to_supply_pile' &&
        effect.kind !== 'gain_card_from_market' && effect.kind !== 'exile_market_card_from_most_expensive_pile')) {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const choice = decision.candidates.find(candidate =>
      candidate.pileIndex === answer.choice.pileIndex && candidate.cardId === answer.choice.cardId,
    )
    const pile = choice ? g.market.piles[choice.pileIndex] : null
    if (!choice || !pile || pile.cardId !== choice.cardId || pile.remaining <= 0) {
      restore()
      return [logMessage(g, 'The selected supply pile is no longer available', 'log.decisionError.selectedSupplyPileUnavailable')]
    }
    if (effect.kind === 'gain_card_from_market') {
      const maxCost = effect.bonusOverLastSelection === undefined
        ? effect.maxCost
        : Math.max(0, (resolution.lastSelectedCardCost ?? 0) + effect.bonusOverLastSelection)
      const selectedCost = getMarketCardCost(g, choice.pileIndex, effectPlayerId(g, resolution))
      const activeCandidates = decision.candidates.filter(candidate => {
        const candidatePile = g.market.piles[candidate.pileIndex]
        return candidatePile?.cardId === candidate.cardId && candidatePile.remaining > 0 &&
          (!effect.cardType || getCard(candidate.cardId).type === effect.cardType) &&
          (maxCost === undefined || getMarketCardCost(g, candidate.pileIndex, effectPlayerId(g, resolution)) <= maxCost)
      })
      const leastCost = activeCandidates.length > 0
        ? Math.min(...activeCandidates.map(candidate => getMarketCardCost(g, candidate.pileIndex, effectPlayerId(g, resolution))))
        : Number.POSITIVE_INFINITY
      if ((effect.cardType && getCard(choice.cardId).type !== effect.cardType) ||
        (maxCost !== undefined && selectedCost > maxCost) ||
        (effect.leastExpensive && selectedCost !== leastCost)) {
        restore()
        return [logMessage(g, 'The selected supply pile no longer matches this effect', 'log.decisionError.selectedSupplyPileNoLongerMatchesEffect')]
      }
    }
    if (effect.kind === 'exile_market_card_from_most_expensive_pile') {
      const activeCandidates = marketPileChoices(g).filter(candidate => candidate.remaining > 0)
      const highestCost = activeCandidates.length > 0
        ? Math.max(...activeCandidates.map(candidate => getCard(candidate.cardId).cost))
        : Number.NEGATIVE_INFINITY
      if (getCard(choice.cardId).cost !== highestCost) {
        restore()
        return [logMessage(g, 'Choose a card from a currently most expensive supply pile', 'log.decisionError.chooseCardFromMostExpensiveSupplyPile')]
      }
      pile.remaining--
      createCardInZone(g, getNemesisCardInstanceZone(g, 'strike_deck'), choice.cardId, 0, 'effect', true,
        { zoneId: `supply:${choice.pileIndex}`, zone: 'supply', ownerId: null, index: 0 })
      return [logMessage(g, `Exiled ${choice.cardName} from the supply`,
        'log.nemesisDecision.exiledSupplyCard', { targetCardId: choice.cardId }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'set_next_to_supply_pile') {
      const ownerId = resolution.sourcePlayerId ?? effectPlayerId(g, resolution)
      const treasureId = effect.cardId ?? resolution.sourceCardId
      if (!treasureId || !setPlayerCardSupplyTarget(g, ownerId, treasureId, choice!.pileIndex)) {
        restore()
        return [logMessage(g, 'The Treasure is no longer in Player cards in play', 'log.decisionError.treasureNoLongerInPlayerCardsInPlay')]
      }
      return [logMessage(g, `Set ${getCard(treasureId).name} next to ${choice!.cardName}`,
        'log.nemesisDecision.setNextToSupply',
        { targetCardId: treasureId, supplyCardId: choice!.cardId }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_card_from_market') {
      const destination = effect.destination === 'deck_top' ? 'deck_top' : 'discard_top'
      const gainingPlayerId = effectPlayerId(g, resolution)
      const message = gainCard(g, gainingPlayerId, choice!.cardId,
        destination, choice!.pileIndex, false)
      if (message) {
        resolution.lastGainedCardId = choice!.cardId
        resolution.lastGainedCardOwnerId = gainingPlayerId
        const gainedZone = getPlayerCardInstanceZone(g, gainingPlayerId, destination === 'deck_top' ? 'deck' : 'discard')
        resolution.lastGainedCardInstanceId = gainedZone.instanceIds[0]
        resolution.lastSelectedCardCost = getCard(choice!.cardId).cost
        if (!effect.withoutGainTriggers) {
          const restoreContext = captureEffectContext(resolution)
          const followups = matchingBlocks(choice!.cardId, gainingPlayerId, g, { kind: 'on_gain' },
            undefined, gainingPlayerId, undefined, gainingPlayerId).flatMap(block =>
            contextualizeCardEffectBlock(block, choice!.cardId, gainingPlayerId, gainingPlayerId, restoreContext))
          addRemainingEffects(resolution, [
            ...followups,
            ...getSupplyPileGainEffects(
              g, choice!.pileIndex, gainingPlayerId, choice!.cardId, destination, restoreContext,
            ),
          ])
        }
      }
      return [message ?? logMessage(g, 'Unable to gain the selected supply card', 'log.decisionError.unableToGainSelectedSupplyCard'), ...runEffectResolution(g, resolution)]
    }
    if (!choice || !pile || pile.cardId !== choice.cardId || pile.remaining <= 0) {
      restore()
      return [logMessage(g, 'The selected supply pile is no longer available', 'log.decisionError.selectedSupplyPileUnavailable')]
    }
    if (effect.kind === 'devour_market_cards' && effect.pile !== 'choose') {
      const stillEligible = fixedDevourMarketPiles(g, effect.pile, effect.cardType)
        .some(candidate => candidate.pileIndex === choice.pileIndex)
      if (!stillEligible) {
        restore()
        return [logMessage(g, 'The selected supply pile no longer matches this effect', 'log.decisionError.selectedSupplyPileNoLongerMatchesEffect')]
      }
    }
    const amount = amountValue(g, effectPlayerId(g, resolution), effect.amount, resolution.sourceCardId, resolution)
    return [...devourMarketPile(g, choice.pileIndex, amount), ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'select_player_target' && !(decision.kind === 'select_player_target' && decision.wildShuffle)) {
    if (decision.kind !== 'select_player_target' ||
      (effect.kind !== 'draw_cards' && effect.kind !== 'deal_player_damage' &&
        effect.kind !== 'gain_corruptions' && effect.kind !== 'gain_corruptions_collectively' &&
        effect.kind !== 'gain_corruption_and_shuffle_discard' &&
        effect.kind !== 'afflict_two_players_with_corruptions' &&
        effect.kind !== 'resolve_glinting_stinger' &&
        effect.kind !== 'destroy_breach_of_any_player' &&
        effect.kind !== 'discard_prepped_spells' &&
        effect.kind !== 'place_hand_card_on_ally_deck' &&
        effect.kind !== 'tempt_highest_crystals' &&
        effect.kind !== 'discard_noncorruptions_and_gain_corruptions' &&
        effect.kind !== 'shuffle_hand_into_deck_and_draw' &&
        effect.kind !== 'obliterate_most_open_breach_player' &&
        effect.kind !== 'discard_cards' && effect.kind !== 'discard_top_card' && effect.kind !== 'exile_cards' && effect.kind !== 'shuffle_discard_into_deck' &&
        effect.kind !== 'destroy_top_cards' && effect.kind !== 'place_cast_spell_in_ally_hand' &&
        effect.kind !== 'gain_aether_token' && effect.kind !== 'gain_trinkets' && effect.kind !== 'gain_pulse_token' &&
        effect.kind !== 'lose_pulse_token' && effect.kind !== 'gain_charge' &&
        effect.kind !== 'lose_charge' && effect.kind !== 'lose_all_charge' &&
        effect.kind !== 'gain_specific_deck_top' && effect.kind !== 'destroy_cards' &&
        effect.kind !== 'reveal_firethorns' && effect.kind !== 'reveal_top_card_to_hand_if_spell' &&
        effect.kind !== 'resolve_mage_form_supply_gain' && effect.kind !== 'draw_and_discard_cards' &&
        effect.kind !== 'conjure' && effect.kind !== 'expunge_nemesis_specific_deck' &&
        effect.kind !== 'gain_nemesis_specific_deck_cards' && effect.kind !== 'gain_nemesis_supply_card' &&
        effect.kind !== 'place_source_card_on_player_discard_top' && effect.kind !== 'place_destroyed_corruption_in_discard')) {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const target = decision.targets.find(candidate => candidate.playerId === answer.target.playerId)
    if (!target) {
      restore()
      return [logMessage(g, 'Invalid player target', 'log.decisionError.invalidPlayerTarget')]
    }
    const player = getPlayer(g, target.playerId)
    if (effect.kind === 'place_destroyed_corruption_in_discard') {
      const discard = getPlayerCardInstanceZone(g, target.playerId, 'discard')
      placeTemporaryCardInZone(g, effect.instanceId, effect.cardId, {
        zoneId: 'temporary:corruption_pending', zone: 'temporary', ownerId: null, index: 0,
      }, discard, 0, 'discard', true)
      return [
        logMessage(g, `Placed ${getCard(effect.cardId).name} into ${player.mageType}'s discard pile`,
          'log.nemesisEffect.corruptionDiscarded',
          { targetCardId: effect.cardId, playerMageType: player.mageType }),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'discard_top_card' || effect.kind === 'exile_cards') {
      const eligibleTargets = getEffectPlayerTargets(
        g, resolution, effectPlayerId(g, resolution), effect.target ?? 'any_player',
      )
      let validTargets = eligibleTargets
      if (effect.kind === 'discard_top_card' && effect.targetAvailability === 'full_or_max') {
        validTargets = retainFullyResolvableOrMaximumTargets(validTargets, 1, candidate =>
          getPlayer(g, candidate.playerId).deck.length > 0 ? 1 : 0)
      }
      if (effect.kind === 'exile_cards' && effect.targetAvailability === 'full_or_max') {
        const eligibleCount = (playerId: string) => getCardChoices(g, playerId, effect.source).filter(choice => {
          const card = getCard(choice.cardId)
          return card.cannotBeExiled !== true &&
            (!effect.cardType || card.type === effect.cardType) &&
            (!effect.cardTypes || effect.cardTypes.includes(card.type)) &&
            card.cost >= (effect.minCost ?? 0) &&
            (!effect.discardTopOnly || choice.zone !== 'discard' || choice.index === 0)
        }).length
        validTargets = retainFullyResolvableOrMaximumTargets(validTargets, effect.amount, candidate =>
          eligibleCount(candidate.playerId))
      }
      if (!validTargets.some(candidate => candidate.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Choose a player who can resolve this Exile effect as fully as possible', 'log.decisionError.choosePlayerWhoCanResolveExile')]
      }
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [{ ...effect, target: 'self' }])
      return [logMessage(g, `${player.mageType} is selected`, 'log.nemesisDecision.playerSelected',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'deal_player_damage' && effect.preferTargetWithCardNamesInHand?.length) {
      let eligibleTargets = effect.target === 'doom_owner'
        ? getSelectedDamagePlayerTargets(g, effectPlayerId(g, resolution), effect.target, effect.selection)
        : getEffectPlayerTargets(g, resolution, effectPlayerId(g, resolution), effect.target, effect.selection)
      const playersWithRequiredCards = eligibleTargets.filter(candidate =>
        getPlayer(g, candidate.playerId).hand.some(cardId =>
          effect.preferTargetWithCardNamesInHand!.includes(getCard(cardId).name),
        ),
      )
      if (playersWithRequiredCards.length > 0) eligibleTargets = playersWithRequiredCards
      if (!eligibleTargets.some(candidate => candidate.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Choose a player with an eligible card in hand, if one is available', 'log.decisionError.choosePlayerWithEligibleCardInHand')]
      }
    }
    if (effect.kind === 'expunge_nemesis_specific_deck') {
      if (!g.players.some(candidate => candidate.id === target.playerId)) {
        restore()
        return [logMessage(g, 'Choose a Mage to receive the first Vortex card', 'log.decisionError.chooseMageToReceiveFirstVortex')]
      }
      resolution.vortexExpungeStartPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} will receive the first Vortex card`,
        'log.nemesisDecision.firstVortexRecipient',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_nemesis_specific_deck_cards' && effect.recipient === 'choose') {
      if (!g.players.some(candidate => candidate.id === target.playerId)) {
        restore()
        return [logMessage(g, `Choose a player to gain cards from the ${specificDeckName(g)}`, 'log.decisionError.choosePlayerToGainCardsFromDeck', { deckOwner: g.nemesis.definitionId, deck: specificDeckName(g) })]
      }
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} will gain cards from the ${specificDeckName(g)}`,
        'log.nemesisDecision.gainFromSpecificDeck',
        { playerMageType: player.mageType, deckOwner: g.nemesis.definitionId, deck: specificDeckName(g) }),
        ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_nemesis_supply_card' && effect.recipient === 'collective') {
      if (!g.players.some(candidate => candidate.id === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid player for collective supply gain', 'log.decisionError.invalidPlayerTarget')]
      }
      const totalAmount = Math.max(0, Math.floor(effect.amount))
      const remaining = resolution.remainingNemesisSupplyGains ?? totalAmount
      if (remaining <= 0) {
        restore()
        return [logMessage(g, 'There are no supply cards left to assign', 'log.blight.noSupplyCardsToAssign')]
      }
      resolution.remainingNemesisSupplyGains = remaining - 1 > 0 ? remaining - 1 : undefined
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [
        { ...effect, amount: 1, recipient: 'active' },
        ...(remaining - 1 > 0 ? [effect] : []),
      ])
      return [logMessage(g, `${player.mageType} will gain a ${getCard(effect.cardId).name} (${totalAmount - remaining + 1}/${totalAmount})`,
        'log.blight.willGainSupplyProgress',
        { playerMageType: player.mageType, card: effect.cardId, current: totalAmount - remaining + 1, total: totalAmount }),
        ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_nemesis_supply_card') {
      if (!g.players.some(candidate => candidate.id === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid supply card recipient', 'log.decisionError.invalidPlayerTarget')]
      }
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [{ ...effect, recipient: 'active' }])
      return [logMessage(g, `${player.mageType} will gain a ${getCard(effect.cardId).name}`,
        'log.blight.willGainSupply',
        { playerMageType: player.mageType, card: effect.cardId }),
        ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_corruptions') {
      if (!getEffectPlayerTargets(g, resolution, effectPlayerId(g, resolution), effect.target ?? 'self')
        .some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid Corruption recipient', 'log.decisionError.invalidCorruptionRecipient')]
      }
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [{ ...effect, target: 'self' }])
      return [logMessage(g, `${player.mageType} will gain Corruption(s)`,
        'log.nemesisDecision.gainCorruptions',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_corruptions_collectively') {
      if (!g.players.some(item => item.id === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid player for collective Corruption gain', 'log.decisionError.invalidPlayerForCollectiveCorruptionGain')]
      }
      const remaining = resolution.remainingCorruptionGains ?? Math.max(0, Math.floor(effect.amount))
      if (remaining <= 0) {
        restore()
        return [logMessage(g, 'There are no Corruptions left to assign', 'log.decisionError.noCorruptionsLeftToAssign')]
      }
      resolution.remainingCorruptionGains = remaining - 1
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [
        { kind: 'gain_corruptions', amount: 1, target: 'self', destination: effect.destination },
        effect,
      ])
      return [logMessage(g, `${player.mageType} will gain a Corruption (${effect.amount - remaining + 1}/${effect.amount})`,
        'log.nemesisDecision.gainCorruptionProgress',
        { playerMageType: player.mageType, current: effect.amount - remaining + 1, total: effect.amount }),
        ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'resolve_glinting_stinger') {
      const eligible = getExhaustBreachChoices(g, target.playerId).length > 0
      if (!eligible) {
        restore()
        return [logMessage(g, 'That player has no Breach that can be destroyed', 'log.decisionError.playerHasNoBreachThatCanBeDestroyed')]
      }
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} will choose a Breach to destroy`,
        'log.nemesisDecision.chooseBreachToDestroy',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'place_source_card_on_player_discard_top') {
      if (!getPlayerTargets(g, effectPlayerId(g, resolution), 'any_player')
        .some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid player whose discard pile receives the card', 'log.decisionError.invalidPlayerTarget')]
      }
      resolution.placementRecipientPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} will receive the card on top of their discard pile`,
        'log.wave1.placeOnDiscardTop.chosen',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'destroy_breach_of_any_player') {
      const eligible = getExhaustBreachChoices(g, target.playerId).length > 0
      if (!eligible) {
        restore()
        return [logMessage(g, 'That player has no Breach that can be destroyed', 'log.decisionError.playerHasNoBreachThatCanBeDestroyed')]
      }
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} will choose a Breach to destroy`,
        'log.nemesisDecision.chooseBreachToDestroy',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'discard_prepped_spells') {
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} is selected`, 'log.nemesisDecision.playerSelected',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'place_hand_card_on_ally_deck') {
      const actorId = resolution.selectedActionPlayerId
      if (actorId) {
        if (!getPlayerTargets(g, actorId, 'ally').some(item => item.playerId === target.playerId)) {
          restore()
          return [logMessage(g, 'Invalid ally to receive a card', 'log.decisionError.invalidAllyToReceiveCard')]
        }
        resolution.placementRecipientPlayerId = target.playerId
      } else {
        if (!getPlayerTargets(g, effectPlayerId(g, resolution), 'any_player')
          .some(item => item.playerId === target.playerId)) {
          restore()
          return [logMessage(g, 'Invalid player to choose a card from', 'log.decisionError.invalidPlayerToChooseCardFrom')]
        }
        resolution.selectedActionPlayerId = target.playerId
      }
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} will choose a card to place on an ally's deck`,
        'log.nemesisDecision.chooseCardForAllyDeck',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'tempt_highest_crystals') {
      if (!getSelectedPlayerTargets(g, effectPlayerId(g, resolution), 'any_player', 'most_crystals')
        .some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'The selected player no longer has the most Crystals', 'log.decisionError.selectedPlayerNoLongerHasMostCrystals')]
      }
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} is affected by Tempt`,
        'log.nemesisDecision.affectedByTempt',
        { playerMageType: player.mageType, ...(resolution.sourceCardId && getCard(resolution.sourceCardId) ? { targetCardId: resolution.sourceCardId } : {}) }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'discard_noncorruptions_and_gain_corruptions') {
      let targets = getPlayerTargets(g, effectPlayerId(g, resolution), 'any_player')
      if (effect.targetAvailability === 'full_or_max') {
        targets = retainFullyResolvableOrMaximumTargets(targets, effect.discardAmount, item =>
          getCardChoices(g, item.playerId, 'hand').filter(choice => getCard(choice.cardId).type !== 'corruption').length)
      }
      if (!targets.some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'The selected player can no longer resolve the most available Ruin Priest effect', 'log.decisionError.selectedPlayerCannotResolveRuinPriest')]
      }
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} is targeted by Ruin Priest`,
        'log.nemesisDecision.targetedByRuinPriest',
        { playerMageType: player.mageType, ...(resolution.sourceCardId && getCard(resolution.sourceCardId) ? { targetCardId: resolution.sourceCardId } : {}) }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'shuffle_hand_into_deck_and_draw') {
      if (!getPlayerTargets(g, effectPlayerId(g, resolution), 'any_player')
        .some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid player to shuffle their hand', 'log.decisionError.invalidPlayerToShuffleHand')]
      }
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} is targeted by Masticate`,
        'log.nemesisDecision.targetedByMasticate',
        { playerMageType: player.mageType, ...(resolution.sourceCardId && getCard(resolution.sourceCardId) ? { targetCardId: resolution.sourceCardId } : {}) }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'obliterate_most_open_breach_player') {
      if (!getSelectedPlayerTargets(g, effectPlayerId(g, resolution), 'any_player', 'most_opened_breaches')
        .some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'The selected player no longer has the most opened Breaches', 'log.decisionError.selectedPlayerNoLongerHasMostOpenedBreaches')]
      }
      resolution.selectedActionPlayerId = target.playerId
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} is targeted by Obliterate`,
        'log.nemesisDecision.targetedByObliterate',
        { playerMageType: player.mageType, ...(resolution.sourceCardId && getCard(resolution.sourceCardId) ? { targetCardId: resolution.sourceCardId } : {}) }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'discard_cards' && effect.targetAvailability === 'full_or_max') {
      let targets = getEffectPlayerTargets(g, resolution, effectPlayerId(g, resolution), effect.target ?? 'self', effect.selection)
      const candidatesFor = (targetId: string) => {
        let candidates = getCardChoices(g, targetId, effect.source).filter(choice =>
          (!effect.cardType || getCard(choice.cardId).type === effect.cardType) &&
          (!effect.cardIds || effect.cardIds.includes(choice.cardId)) &&
          getCard(choice.cardId).cost >= (effect.minCost ?? 0))
        if (effect.mostExpensive && candidates.length > 0) {
          const highestCost = Math.max(...candidates.map(choice => getCard(choice.cardId).cost))
          candidates = candidates.filter(choice => getCard(choice.cardId).cost === highestCost)
        }
        return candidates
      }
      targets = retainFullyResolvableOrMaximumTargets(targets, effect.maxAmount ?? effect.amount, item =>
        candidatesFor(item.playerId).length)
      if (!targets.some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'The selected player can no longer resolve the most available discard effect', 'log.decisionError.selectedPlayerCannotResolveDiscardEffect')]
      }
    }
    if (effect.kind === 'lose_charge' && effect.targetAvailability === 'full_or_max') {
      let targets = getEffectPlayerTargets(g, resolution, effectPlayerId(g, resolution), effect.target ?? 'self')
      targets = retainFullyResolvableOrMaximumTargets(targets, effect.amount, item => getPlayer(g, item.playerId).charge)
      if (!targets.some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'The selected player can no longer resolve the most available Charge loss', 'log.decisionError.selectedPlayerCannotResolveChargeLoss')]
      }
    }
    if (effect.kind === 'lose_all_charge') {
      const targets = getEffectPlayerTargets(g, resolution, effectPlayerId(g, resolution), effect.target, effect.selection)
      if (!targets.some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'The selected player no longer meets the Charge target rule', 'log.decisionError.selectedPlayerNoLongerMeetsChargeTargetRule')]
      }
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [{ ...effect, target: 'self' }])
      return [logMessage(g, `${player.mageType} is the player with the most charge`,
        'log.nemesisDecision.mostCharge',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'lose_charge') {
      const targets = effect.targetAvailability === 'full_or_max'
        ? retainFullyResolvableOrMaximumTargets(
          getEffectPlayerTargets(g, resolution, effectPlayerId(g, resolution), effect.target ?? 'self'),
          effect.amount,
          item => getPlayer(g, item.playerId).charge,
        )
        : getEffectPlayerTargets(g, resolution, effectPlayerId(g, resolution), effect.target ?? 'self')
      if (!targets.some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid player to lose charge', 'log.decisionError.invalidPlayerToLoseCharge')]
      }
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [{ ...effect, target: 'self' }])
      return [logMessage(g, `${player.mageType} is the target of Charge loss`,
        'log.nemesisDecision.targetOfChargeLoss',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'conjure') {
      const targetContextPlayerId = effectTargetPlayerId(
        resolution, effectPlayerId(g, resolution), effect.target ?? 'self', effect.relativeToSource === true,
      )
      if (!getEffectPlayerTargets(g, resolution, targetContextPlayerId, effect.target ?? 'self',
        undefined, effect.relativeToSource === true)
        .some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid player for Conjure', 'log.decisionError.invalidPlayerForConjure')]
      }
      resolution.conjureTargetPlayerId = target.playerId
      return [logMessage(g, `${player.mageType} will Conjure`, 'log.nemesisDecision.willConjure',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_corruption_and_shuffle_discard') {
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [
        { kind: 'gain_corruptions', amount: 1, target: 'self', destination: 'deck_top' },
        { kind: 'shuffle_discard_into_deck', target: 'self' },
      ])
      return [logMessage(g, `${player.mageType} gains a Corruption and shuffles their discard pile`,
        'log.nemesisDecision.gainCorruptionAndShuffle',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'afflict_two_players_with_corruptions') {
      const selected = resolution.afflictPlayerIds ?? []
      const required = Math.min(g.players.length, 2)
      if (selected.length >= required || selected.includes(target.playerId)) {
        restore()
        return [logMessage(g, 'Choose two different players', 'log.decisionError.chooseTwoDifferentPlayers')]
      }
      selected.push(target.playerId)
      resolution.afflictPlayerIds = selected
      addRemainingEffects(resolution, [effect])
      return runEffectResolution(g, resolution)
    }
    if (effect.kind === 'resolve_mage_form_supply_gain') {
      if (effect.step !== 'choose_ally' || effect.formSide !== 'giver' ||
        !getPlayerTargets(g, effect.formOwnerId ?? '', 'ally').some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid ally for the Mage Form supply effect', 'log.decisionError.invalidAllyForMageFormSupply')]
      }
      return [
        ...moveGainedSupplyCardToDeck(g, effect, target.playerId),
        ...runEffectResolution(g, resolution),
      ]
    }
    if (effect.kind === 'reveal_top_card_to_hand_if_spell') {
      if (!getPlayerTargets(g, resolution.sourcePlayerId ?? effectPlayerId(g, resolution), effect.target)
        .some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid player for the top card reveal', 'log.decisionError.invalidPlayerForTopCardReveal')]
      }
      const revealMessages = pauseRevealTopCard(g, resolution, effect, target.playerId)
      return g.pendingDecision ? revealMessages : [...revealMessages, ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'reveal_firethorns') {
      const selected = resolution.firethornPlayerIds ?? []
      if (selected.includes(target.playerId)) {
        restore()
        return [logMessage(g, 'Choose two different players', 'log.decisionError.chooseTwoDifferentPlayers')]
      }
      selected.push(target.playerId)
      resolution.firethornPlayerIds = selected
      addRemainingEffects(resolution, [effect])
      return [logMessage(g, `${player.mageType} will reveal Firethorns`,
        'log.nemesisDecision.willRevealFirethorns',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'place_cast_spell_in_ally_hand') {
      const pending = resolution.pendingSpellCast
      const casterPlayerId = pending?.casterPlayerId ?? pending?.playerId
      if (!pending || !pending.transferToAlly || !casterPlayerId ||
        !getPlayerTargets(g, casterPlayerId, 'ally').some(item => item.playerId === target.playerId)) {
        restore()
        return [logMessage(g, 'Invalid Transfer spell recipient', 'log.decisionError.invalidTransferSpellRecipient')]
      }
      pending.destinationPlayerId = target.playerId
      return [logMessage(g, `Transfer spell will return to ${player.mageType}'s hand`,
        'log.nemesisDecision.transferSpellReturns',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_aether_token') {
      const amount = Math.max(1, effect.amount ?? 1)
      player.aetherTokens = (player.aetherTokens ?? 0) + amount
      resolution.effectPlayerId = target.playerId
      return [logMessage(g, `${player.mageType} gains ${amount} Aether token${amount === 1 ? '' : 's'}`,
        'log.nemesisDecision.gainAetherToken',
        { playerMageType: player.mageType, amount }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_pulse_token') {
      const amount = Math.max(0, Math.floor(effect.amount ?? 1))
      const gained = gainPulseTokens(player, amount)
      const message = gained > 0
        ? logMessage(g, `${player.mageType} gains ${gained} Pulse token${gained === 1 ? '' : 's'} (${player.pulseTokens}/${MAX_PULSE_TOKENS})`,
          'log.nemesisDecision.gainedPulseTokens',
          { playerMageType: player.mageType, amount: gained, tokens: player.pulseTokens ?? 0, max: MAX_PULSE_TOKENS })
        : logMessage(g, `${player.mageType} cannot gain more Pulse tokens (${MAX_PULSE_TOKENS}/${MAX_PULSE_TOKENS})`,
          'log.nemesisDecision.cannotGainPulseTokens',
          { playerMageType: player.mageType, max: MAX_PULSE_TOKENS })
      resolution.effectPlayerId = target.playerId
      return [message, ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'lose_pulse_token') {
      const amount = Math.floor(amountValue(
        g, effectPlayerId(g, resolution), effect.amount, resolution.sourceCardId, resolution,
      ))
      const lost = losePulseTokens(player, amount)
      const message = lost > 0
        ? logMessage(g, `${player.mageType} loses ${lost} Pulse token${lost === 1 ? '' : 's'} (${player.pulseTokens}/${MAX_PULSE_TOKENS})`,
          'log.nemesisDecision.lostPulseTokens',
          { playerMageType: player.mageType, amount: lost, tokens: player.pulseTokens ?? 0, max: MAX_PULSE_TOKENS })
        : logMessage(g, `${player.mageType} does not have enough Pulse tokens`,
          'log.nemesisDecision.notEnoughPulseTokens',
          { playerMageType: player.mageType })
      resolution.effectPlayerId = target.playerId
      return [message, ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'gain_charge' || effect.kind === 'gain_specific_deck_top') {
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [{ ...effect, target: 'self' }])
      return [logMessage(g, `${player.mageType} is the target`, 'log.nemesisDecision.playerTarget',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'destroy_cards') {
      resolution.effectPlayerId = target.playerId
      addRemainingEffects(resolution, [{ ...effect, target: 'self' }])
      return [logMessage(g, `${player.mageType} is the target`, 'log.nemesisDecision.playerTarget',
        { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
    }
    resolution.effectPlayerId = target.playerId
    if (effect.kind === 'draw_cards') {
      resolution.effectPlayerId = effect.relativeToSource
        ? resolution.sourcePlayerId ?? target.playerId
        : target.playerId
      addRemainingEffects(resolution, [{
        kind: 'draw_cards_for_player', playerId: target.playerId,
        remaining: Math.max(0, effect.amount), drawn: 0,
      }])
      return [...runEffectResolution(g, resolution)]
    }
    if (effect.kind === 'deal_player_damage') {
      const damage = amountValue(g, effectPlayerId(g, resolution), effect.amount, resolution.sourceCardId)
      const message = sufferPlayerDamageWithTriggers(g, target.playerId, damage, resolution)
      const excess = Math.max(0, -player.hp)
      const death = checkPlayerDeath(g, target.playerId, true)
      if (death) queuePlayerExhaustion(resolution, target.playerId, excess)
      else if (player.exhausted) {
        const gameOver = checkGameOver(g)
        if (gameOver) resolution.remainingEffects = []
        return [message, ...(gameOver ? [gameOver] : []), ...runEffectResolution(g, resolution)]
      }
      return [message, ...(death ? [death] : []), ...runEffectResolution(g, resolution)]
    }
    resolution.effectPlayerId = target.playerId
    const targetedEffect = { ...effect, target: 'self' as const }
    addRemainingEffects(resolution, [targetedEffect])
    return [logMessage(g, `${player.mageType} is the target`, 'log.nemesisDecision.playerTarget',
      { playerMageType: player.mageType }), ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'select_life_target') {
    if (decision.kind !== 'select_life_target' || effect.kind !== 'gain_life') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const target = decision.targets.find(candidate => JSON.stringify(candidate) === JSON.stringify(answer.target))
    if (!target) {
      restore()
      return [logMessage(g, 'Invalid life target', 'log.decisionError.invalidLifeTarget')]
    }
    const message = gainLife(g, target, effect.amount)
    if (effect.continueAsTarget && target.kind === 'player') {
      resolution.effectPlayerId = target.playerId
    }
    const gameOver = target.kind === 'nemesis' ? checkGameOver(g) : null
    if (gameOver) resolution.remainingEffects = []
    return [ ...(message ? [message] : []), ...(gameOver ? [gameOver] : []), ...runEffectResolution(g, resolution) ]
  } else if (answer.kind === 'reorder_turn_order') {
    if (decision.kind !== 'reorder_turn_order' || effect.kind !== 'reveal_turn_order_deck') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const validIndexes = decision.cards.map(card => card.index)
    const selectedIndexes = answer.order
    if (
      selectedIndexes.length !== validIndexes.length ||
      new Set(selectedIndexes).size !== validIndexes.length ||
      selectedIndexes.some(index => !validIndexes.includes(index))
    ) {
      restore()
      return [logMessage(g, 'Turn order must include every revealed card exactly once', 'log.decisionError.turnOrderMustIncludeEveryRevealedCard')]
    }
    g.turnOrderDeck = selectedIndexes.map(index => decision.cards.find(card => card.index === index)!.cardId)
    return [logMessage(g, 'Turn order deck reordered', 'log.nemesisDecision.turnOrderReordered'),
      ...runEffectResolution(g, resolution)]
  } else if (decision.kind === 'select_turn_order_card' ||
    (decision.kind === 'select_player_target' && decision.wildShuffle)) {
    if (effect.kind !== 'shuffle_turn_order_card') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const choice = decision.kind === 'select_turn_order_card'
      ? answer.kind === 'select_turn_order_card' && decision.cards.find(candidate =>
        candidate.index === answer.choice.index && candidate.cardId === answer.choice.cardId)
      : decision.wildShuffle
    if (!choice || g.turnOrderDiscard[choice.index] !== choice.cardId) {
      restore()
      return [logMessage(g, 'The selected turn order card is no longer available', 'log.decisionError.selectedTurnOrderCardUnavailable')]
    }
    let targetId = choice.cardId
    if (choice.cardId === 'wild') {
      if (effect.target === 'self') targetId = g.currentTurn
      else if (decision.kind === 'select_turn_order_card') {
        const next = createDecision(g, 'Choose the Mage affected by the Wild card', 'select_player_target', {
          wildShuffle: choice, targets: g.players.map(player => ({ kind: 'player', playerId: player.id })),
        }, resolution.sourceCardId, { key: 'engine.prompt.wildTarget' })
        return pauseEffect(g, resolution, effect, next)
      } else if (answer.kind === 'select_player_target' && decision.targets.some(item => item.playerId === answer.target.playerId)) {
        targetId = answer.target.playerId
      } else {
        restore()
        return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
      }
    }
    const target = getPlayer(g, targetId)
    g.turnOrderDiscard.splice(choice.index, 1)
    g.turnOrderDeck = shuffle([...g.turnOrderDeck, choice.cardId], gameRandom(g))
    const damage = Math.max(0, effect.damage)
    const message = sufferPlayerDamageWithTriggers(g, target.id, damage, resolution)
    const excess = Math.max(0, -target.hp)
    const death = checkPlayerDeath(g, target.id, true)
    if (death) queuePlayerExhaustion(resolution, target.id, excess)
    const gameOver = !death && target.exhausted ? checkGameOver(g) : null
    if (gameOver) resolution.remainingEffects = []
    return [
      logMessage(g, `Shuffled ${target.mageType}'s turn order card back into the deck`,
        'log.nemesisDecision.shuffledTurnOrderCard', { playerMageType: target.mageType }),
      message,
      ...(death ? [death] : []),
      ...(gameOver ? [gameOver] : []),
      ...runEffectResolution(g, resolution),
    ]
  } else if (answer.kind === 'confirm_turn_order_reveal') {
    if (decision.kind !== 'confirm_turn_order_reveal' || effect.kind !== 'reveal_turn_order_card') {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const top = g.turnOrderDeck[0]
    if (!top || top !== decision.cardId) {
      restore()
      return [logMessage(g, 'The revealed turn order card is no longer available', 'log.decisionError.revealedTurnOrderCardUnavailable')]
    }
    const branchEffects = top === 'nemesis' ? effect.nemesisEffects : effect.playerEffects
    addRemainingEffects(
      resolution,
      effect.returnChoice
        ? [{ kind: 'place_revealed_turn_order_card' }, ...branchEffects]
        : branchEffects,
    )
    return [logMessage(g, `Revealed ${top === 'nemesis' ? 'Nemesis' : 'Player'} turn order card`,
      'log.nemesisDecision.revealedTurnOrderCard',
      { side: top === 'nemesis' ? 'nemesis' : 'player' }), ...runEffectResolution(g, resolution)]
  } else if (answer.kind === 'choose_turn_order_position') {
    if (decision.kind !== 'choose_turn_order_position' ||
      (effect.kind !== 'place_revealed_turn_order_card' &&
        !(effect.kind === 'reveal_turn_order_card' && effect.returnChoice))) {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const top = g.turnOrderDeck[0]
    if (!top || top !== decision.cardId) {
      restore()
      return [logMessage(g, 'The revealed turn order card is no longer available', 'log.decisionError.revealedTurnOrderCardUnavailable')]
    }
    if (answer.position === 'bottom') g.turnOrderDeck.push(g.turnOrderDeck.shift()!)
    if (effect.kind === 'reveal_turn_order_card') {
      const branchEffects = top === 'nemesis' ? effect.nemesisEffects : effect.playerEffects
      addRemainingEffects(resolution, branchEffects)
    }
    return [logMessage(g, `Placed the revealed turn order card on the ${answer.position}`,
      'log.nemesisDecision.placedTurnOrderCard',
      { position: answer.position }), ...runEffectResolution(g, resolution)]
  } else {
    if (answer.kind !== 'select_damage_target' || decision.kind !== 'select_damage_target' ||
      (effect.kind !== 'deal_damage' && effect.kind !== 'deal_damage_divided')) {
      restore()
      return [logMessage(g, 'Decision answer has the wrong type', 'log.decisionError.decisionAnswerWrongType')]
    }
    const target = decision.targets.find(candidate => candidate.id === answer.target.id)
    if (!target) {
      restore()
      return [logMessage(g, 'Invalid damage target', 'log.decisionError.invalidDamageTarget')]
    }
    if (effect.kind === 'deal_damage_divided') {
      const allocation = resolution.dividedDamageAllocation
      const currentTarget = getDamageTargets(g, allocation?.target ?? effect.target, resolution.sourceCardId, { resolution, divided: true })
        .find(candidate => candidate.id === target.id)
      if (!allocation || allocation.remaining <= 0 || !currentTarget) {
        restore()
        return [logMessage(g, 'The divided damage allocation is no longer available', 'log.decisionError.dividedDamageAllocationUnavailable')]
      }
      allocation.amounts[target.id] = (allocation.amounts[target.id] ?? 0) + 1
      allocation.remaining--
      if (allocation.remaining > 0) {
        const targets = getDamageTargets(g, allocation.target, resolution.sourceCardId, { resolution, divided: true })
        const nextDecision = createDecision(g,
          `Choose an enemy for 1 of ${allocation.remaining} remaining damage`,
          'select_damage_target', { targets }, resolution.sourceCardId,
          { key: 'engine.prompt.remainingDamage', params: { count: allocation.remaining } })
        return [logMessage(g, `Allocated 1 damage to ${target.label}`,
          'log.nemesisDecision.allocatedDamage',
          {
            target: target.label,
            targetKind: target.kind,
            ...(target.kind === 'minion' ? { targetCardId: target.cardId } : {}),
            ...(target.kind === 'player' ? { playerMageType: target.label } : {}),
          }),
          ...pauseEffect(g, resolution, effect, nextDecision)]
      }
      const queuedDamage: CardEffect[] = []
      const legalTargets = getDamageTargets(g, allocation.target, resolution.sourceCardId, { resolution, divided: true })
      const minimums = getDamageAllocationMinimums(g, allocation.target, legalTargets, resolution.sourceCardId, resolution)
      for (const legalTarget of legalTargets) {
        const minimum = minimums[legalTarget.id] ?? 0
        if (minimum > 0 && (allocation.amounts[legalTarget.id] ?? 0) < minimum) {
          restore()
          return [logMessage(g, `Must assign at least ${minimum} damage to ${legalTarget.label}`,
            'log.decisionError.invalidDividedDamageAllocation')]
        }
      }
      const messages: string[] = []
      for (const [targetId, amount] of Object.entries(allocation.amounts)) {
        const finalTarget = legalTargets
          .find(candidate => candidate.id === targetId)
        if (!finalTarget || amount <= 0) continue
        queuedDamage.push({
          kind: 'resolve_player_damage_to_target',
          target: finalTarget,
          amount,
          ...(allocation.suppressSubBoardSpread ? { skipSpread: true } : {}),
        })
      }
      resolution.dividedDamageAllocation = undefined
      if (queuedDamage.length > 0) addRemainingEffects(resolution, queuedDamage)
      return runEffectResolution(g, resolution)
    }
    const amount = damageEffectAmountValue(
      g, effectPlayerId(g, resolution), effect.amount, effect.additionalDamage,
      resolution.sourceCardId, resolution,
    )
    if (resolution.remainingEffects.some(next => next.kind === 'deal_damage' && next.excludeLastDamageTarget)) {
      resolution.lastDamageTargetId = target.id
    }
    addRemainingEffects(resolution, [{
      kind: 'resolve_player_damage_to_target',
      target,
      amount: applySpellDamageBonus(resolution, amount),
    }])
    return runEffectResolution(g, resolution)
  }
  return runEffectResolution(g, resolution)
  }
  return resolvePendingDecision
}
