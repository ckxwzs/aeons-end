import {
  advanceNemesisTurn,
  canPlayerAct,
  createGame,
  discardNemesisPower,
  drawCardsForPlayer,
  getMainPhaseActionHint,
  getPlayerCardInstanceZone,
  isCorruptionDeckCardRevealed,
  isPlayerDeckCardRevealed,
  playCard,
  prepSpell,
  resolveDrawPhase,
  resolveEffects,
  resolvePendingDecision,
  startTurn,
} from '../engine'
import { execute } from '../engine/replay'
import { isCardInstanceRevealed } from '../engine/card-instances'
import {
  createMultiPlayerScenario,
  createTwoPlayerScenario,
  getCard,
} from '../data'
import type { GameState, PendingDecision, PendingDecisionAnswer } from '../types'

declare const console: { log(message?: unknown): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

const MAGES_BY_COUNT = ['jian', 'brama', 'xaxos', 'adelheim'] as const

function maskGame(
  count: 1 | 2 | 3 | 4,
  nemesisType: 'crooked_mask' | 'crooked_mask_core',
  difficulty: 'standard' | 'increased' | 'extinction' = 'standard',
): GameState {
  return createGame(createMultiPlayerScenario(MAGES_BY_COUNT.slice(0, count), nemesisType, difficulty))
}

function answerCurrent(game: GameState, value: PendingDecisionAnswer): string[] {
  const decision = game.pendingDecision
  assert(decision, 'A pending decision is required')
  return resolvePendingDecision(game, decision.id, value)
}

function removeFromCorruptionDeck(game: GameState, cardId: string): void {
  const index = game.nemesis.corruptionDeck!.indexOf(cardId)
  if (index >= 0) game.nemesis.corruptionDeck!.splice(index, 1)
  game.nemesis.corruptionDeckInstanceIds = undefined
  game.nemesis.corruptionDeckRevealed = undefined
}

function emptyCorruptionDeck(game: GameState): void {
  game.nemesis.corruptionDeck = []
  game.nemesis.corruptionDeckInstanceIds = []
  game.nemesis.corruptionDeckRevealed = []
}

function startNemesisDrawTurn(game: GameState, deck: string[]): void {
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_draw'
  game.nemesis.nemesisTurnNumber = 1
  game.nemesisResolution = null
  game.nemesis.deck = [...deck]
  game.nemesis.deckInstanceIds = undefined
}

function startNemesisMainTurn(game: GameState): void {
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesis.nemesisTurnNumber = 1
  game.nemesisResolution = null
  game.nemesis.deck = []
  game.nemesis.deckInstanceIds = undefined
}

function driveNemesisTurn(
  game: GameState,
  choose: (decision: PendingDecision) => PendingDecisionAnswer,
): string[] {
  const messages: string[] = []
  let started = false
  for (let step = 0; step < 80; step += 1) {
    const decision = game.pendingDecision
    if (decision) {
      if (decision.kind === 'confirm_nemesis_draw') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_draw', accepted: true }))
      } else if (decision.kind === 'confirm_nemesis_effect') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'confirm_nemesis_effect', accepted: true }))
      } else if (decision.kind === 'await_card_motions') {
        messages.push(...resolvePendingDecision(game, decision.id, { kind: 'await_card_motions', accepted: true }))
      } else {
        messages.push(...resolvePendingDecision(game, decision.id, choose(decision)))
      }
      continue
    }
    if (started && !game.nemesisResolution) break
    if (game.gameOver) break
    const batch = advanceNemesisTurn(game)
    messages.push(...batch)
    started = true
    if (!game.pendingDecision && !game.nemesisResolution) break
    if (batch.length === 0 && !game.pendingDecision) break
  }
  return messages
}

function defaultChoice(decision: PendingDecision): PendingDecisionAnswer {
  if (decision.kind === 'select_player_target') {
    return { kind: 'select_player_target', target: decision.targets[0]! }
  }
  if (decision.kind === 'select_cards') {
    return { kind: 'select_cards', choices: decision.candidates.slice(0, Math.max(decision.min, 1)) }
  }
  if (decision.kind === 'select_market_pile') {
    return { kind: 'select_market_pile', choice: decision.candidates[0]! }
  }
  if (decision.kind === 'select_breach') {
    return { kind: 'select_breach', choice: decision.candidates[0]! }
  }
  if (decision.kind === 'choose_optional') {
    return { kind: 'choose_optional', accepted: false }
  }
  if (decision.kind === 'choose_one') {
    return { kind: 'choose_one', optionId: decision.options[0]!.id }
  }
  if (decision.kind === 'select_turn_order_card') {
    return { kind: 'select_turn_order_card', choice: decision.cards[0]! }
  }
  if (decision.kind === 'select_damage_target') {
    return { kind: 'select_damage_target', target: decision.targets[0]! }
  }
  throw new Error(`Unhandled decision kind: ${decision.kind}`)
}

function testAfflictMultiplayerChoosesTwoDifferentPlayers(): void {
  for (const count of [3, 4] as const) {
    const game = maskGame(count, 'crooked_mask_core')
    for (const player of game.players) player.hp = player.maxHp - 4
    const hpBefore = game.players.map(player => player.hp)
    startNemesisDrawTurn(game, ['afflict_crooked_mask', 'crystal'])
    const corruptionNames = game.nemesis.corruptionDeck!.map(cardId => getCard(cardId).name)
    const decisions: Array<{ promptKey?: string; current?: number; total?: number; targetIds: string[] }> = []
    const chosen: string[] = []
    const messages = driveNemesisTurn(game, decision => {
      assert(decision.kind === 'select_player_target', 'Afflict asks players to choose a recipient')
      const targets = decision.targets
      const pick = decisions.length === 1 ? targets[targets.length - 1]! : targets[0]!
      chosen.push(pick.playerId)
      decisions.push({
        promptKey: decision.promptKey,
        current: decision.promptParams?.current as number | undefined,
        total: decision.promptParams?.total as number | undefined,
        targetIds: targets.map(target => target.playerId),
      })
      return { kind: 'select_player_target', target: pick }
    })
    assertEqual(decisions.length, 2, 'Afflict asks for two recipients in multiplayer')
    assertEqual(decisions[0]!.promptKey, 'engine.prompt.chooseDifferentPlayerToGainCorruption',
      'The first recipient prompt uses the unique localized key')
    assertEqual(decisions[0]!.current, 1, 'The first choice reports progress 1')
    assertEqual(decisions[0]!.total, 2, 'The first choice reports a total of two players')
    assertEqual(decisions[0]!.targetIds.length, count, 'Every player is offered for the first recipient')
    assertEqual(decisions[1]!.current, 2, 'The second choice reports progress 2')
    assertEqual(decisions[1]!.targetIds.length, count - 1, 'The already chosen player is not offered again')
    assert(!decisions[1]!.targetIds.includes(chosen[0]!),
      'The second recipient must be a different player')
    assert(chosen[0] !== chosen[1], 'Two different players receive the Corruptions')
    for (const [index, player] of game.players.entries()) {
      const isChosen = chosen.includes(player.id)
      const topCorruptions = player.deck.slice(0, 2).filter(cardId => getCard(cardId).type === 'corruption').length
      assertEqual(topCorruptions, isChosen ? 2 : 0, `${player.mageType} receives Corruptions only when chosen`)
      assertEqual(player.hp - hpBefore[index]!, isChosen ? 1 : 0, `${player.mageType} gains 1 life only when chosen`)
      if (isChosen) {
        assert(!isPlayerDeckCardRevealed(game, player.id, 0), 'A Corruption placed on top stays face-down')
        assert(!isPlayerDeckCardRevealed(game, player.id, 1), 'Both placed Corruptions stay face-down')
      }
    }
    assertEqual(game.nemesis.corruptionDeck!.length, 7, 'Four Corruptions leave the Corruption deck')
    assert(game.nemesis.discard.includes('afflict_crooked_mask'), 'The resolved Attack is discarded')
    assert(!messages.some(message => corruptionNames.some(name => message.includes(name))),
      'The hidden Corruptions are never named in the turn log')
    assertEqual(game.pendingDecision, null, 'Afflict completes its resolution')
  }

  // Two players: both are affected automatically without a recipient choice.
  const twoPlayer = maskGame(2, 'crooked_mask')
  for (const player of twoPlayer.players) player.hp = player.maxHp - 3
  const twoBefore = twoPlayer.players.map(player => player.hp)
  startNemesisDrawTurn(twoPlayer, ['afflict_crooked_mask_btb', 'crystal'])
  driveNemesisTurn(twoPlayer, decision => {
    throw new Error(`Two-player Afflict must not open ${decision.kind}`)
  })
  for (const [index, player] of twoPlayer.players.entries()) {
    assertEqual(player.deck.slice(0, 2).filter(cardId => getCard(cardId).type === 'corruption').length, 2,
      'Both players receive two Corruptions in a two-player game')
    assertEqual(player.hp - twoBefore[index]!, 1, 'Both players gain 1 life in a two-player game')
    assert(!isPlayerDeckCardRevealed(twoPlayer, player.id, 0), 'The placed Corruption stays hidden')
  }

  // Solo: the only player is affected once, without a recipient choice.
  const solo = maskGame(1, 'crooked_mask_core')
  solo.players[0]!.hp = solo.players[0]!.maxHp - 2
  const soloHp = solo.players[0]!.hp
  startNemesisDrawTurn(solo, ['afflict_crooked_mask', 'crystal'])
  driveNemesisTurn(solo, decision => {
    throw new Error(`Solo Afflict must not open ${decision.kind}`)
  })
  assertEqual(solo.players[0]!.deck.filter(cardId => getCard(cardId).type === 'corruption').length, 2,
    'The sole player receives two Corruptions once')
  assertEqual(solo.players[0]!.hp - soloHp, 1, 'The sole player gains 1 life once')
}

function testAfflictEmptyCorruptionDeckDamagesGravehold(): void {
  const game = maskGame(3, 'crooked_mask_core')
  for (const player of game.players) player.hp = player.maxHp - 3
  const hpBefore = game.players.map(player => player.hp)
  emptyCorruptionDeck(game)
  const graveholdBefore = game.gravehold.hp
  startNemesisDrawTurn(game, ['afflict_crooked_mask', 'crystal'])
  const chosen: string[] = []
  driveNemesisTurn(game, decision => {
    assert(decision.kind === 'select_player_target', 'Empty-deck Afflict still assigns its would-be recipients')
    const pick = decision.targets[0]!
    chosen.push(pick.playerId)
    return { kind: 'select_player_target', target: pick }
  })
  assertEqual(chosen.length, 2, 'Two recipients are still assigned')
  assertEqual(game.gravehold.hp, graveholdBefore - 8,
    'Each missing Corruption makes Gravehold suffer 2 damage (2 players x 2 Corruptions)')
  for (const [index, player] of game.players.entries()) {
    assertEqual(player.hp - hpBefore[index]!, chosen.includes(player.id) ? 1 : 0,
      'The chosen players still gain 1 life when the Corruption deck is empty')
    assert(!player.deck.some(cardId => getCard(cardId).type === 'corruption'),
      'No Corruption is placed when the Corruption deck is empty')
  }
}

function testCorruptionInHandIsNotOfferedAsPlayable(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  player.breaches.forEach(breach => { breach.opened = true; breach.present = true })
  game.market.piles.forEach(pile => { pile.remaining = 0 })
  player.charge = 0
  player.discard = []
  player.hand = ['lust_for_power_btb']
  player.handPreppedSpellInstanceIds = [null]
  assertEqual(getMainPhaseActionHint(game, player.id), null,
    'A Corruption in hand is not a legal Main Phase action')
  assertEqual(canPlayerAct(game, player.id), false,
    'A Corruption in hand must not keep the Main Phase open for auto-end purposes')

  player.hand = ['lust_for_power_btb', 'crystal']
  const hint = getMainPhaseActionHint(game, player.id)
  assert(hint, 'A playable Gem still produces a hint')
  assertEqual(hint.labelKey, 'engine.hint.play', 'The hint offers the playable Gem')
  assertEqual(hint.labelParams?.card, 'crystal', 'The hint names the Crystal instead of the Corruption')

  player.hand = ['lust_for_power_btb', 'spark']
  const prepHint = getMainPhaseActionHint(game, player.id)
  assert(prepHint && prepHint.labelKey === 'engine.hint.prepare' && prepHint.labelParams?.card === 'spark',
    'The hint skips the Corruption and offers the Spell')
  assertEqual(canPlayerAct(game, player.id), true, 'The preppable Spell keeps the Main Phase open')

  assert(playCard(game, player.id, 'lust_for_power_btb')?.includes('cannot be played'),
    'A Corruption still cannot be played from hand')
  assert(prepSpell(game, player.id, 'lust_for_power_btb', 0)?.includes('Only spell cards'),
    'A Corruption cannot be prepped as a Spell')

  // A Corruption drawn during the Main Phase is also not a playable card.
  player.hand = []
  player.handPreppedSpellInstanceIds = []
  removeFromCorruptionDeck(game, 'endless_hunger_btb')
  player.deck = ['endless_hunger_btb']
  drawCardsForPlayer(game, player.id, 1)
  assertEqual(player.hand[0], 'endless_hunger_btb', 'The drawn Corruption enters the hand')
  assertEqual(getMainPhaseActionHint(game, player.id), null,
    'A Corruption drawn during Main Phase does not produce a Play hint')
  assertEqual(canPlayerAct(game, player.id), false,
    'A Corruption drawn during Main Phase does not by itself keep the phase open')
}

function testCorruptionResolutionWindowsThroughTurnFlow(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask'))
  const player = game.players[0]!
  removeFromCorruptionDeck(game, 'endless_hunger_btb')
  player.hand = ['endless_hunger_btb', 'crystal', 'spark']
  player.discard = []
  const deckCrystals = ['crystal', 'crystal', 'spark', 'jade', 'crystal']
  player.deck = [...deckCrystals]
  game.turnOrderDeck = [player.id]
  startTurn(game)
  assertEqual(game.currentTurn, player.id, 'The first Mage turn begins')
  assertEqual(game.currentPhase, 'casting', 'The turn starts in Casting before corruptions resolve')
  assertEqual(game.pendingCorruptionStartPlayerId, player.id,
    'A Corruption in hand arms the start-of-turn resolution window')

  const graveholdBefore = game.gravehold.hp
  const hpBefore = player.hp
  execute(game, undefined, 'corruptions', player.id, 'turn_start')
  const startDecision = game.pendingDecision
  assert(startDecision?.kind === 'select_cards', 'Resolving a hand Corruption opens a card choice')
  assertEqual(startDecision.promptKey, 'engine.prompt.resolveCorruptionBeforeCasting',
    'The turn-start choice uses the before-Casting prompt')
  assertEqual(startDecision.candidates.length, 1, 'Only the Corruption in hand is offered')
  assertEqual(startDecision.candidates[0]!.cardId, 'endless_hunger_btb', 'The hand Corruption is the candidate')
  answerCurrent(game, { kind: 'select_cards', choices: [startDecision.candidates[0]!] })
  assertEqual(game.gravehold.hp, graveholdBefore - 3, 'Endless Hunger damages Gravehold by 3')
  assertEqual(player.hp, Math.min(player.maxHp, hpBefore + 2), 'Endless Hunger heals the resolving player by 2')
  assertEqual(game.nemesis.corruptionDeck!.filter(cardId => cardId === 'endless_hunger_btb').length, 1,
    'The resolved Corruption destroys itself back into the Corruption deck once')
  assertEqual(game.nemesis.corruptionDeck![game.nemesis.corruptionDeck!.length - 1], 'endless_hunger_btb',
    'The self-destroyed Corruption goes to the bottom of the Corruption deck')
  assert(isCorruptionDeckCardRevealed(game, game.nemesis.corruptionDeck!.length - 1),
    'The resolved Corruption is publicly known at the bottom of the deck')
  assert(!player.hand.includes('endless_hunger_btb'), 'The resolved Corruption left the hand')
  assert(!player.destroyedCards.includes('endless_hunger_btb'), 'Returned Corruptions are not permanently destroyed')
  execute(game, undefined, 'finishCorruption', 'turn_start')
  assertEqual(game.pendingCorruptionStartPlayerId, undefined, 'Finishing the turn-start window clears its marker')

  // Draw a Corruption during the Main Phase: it resolves at the end of Main Phase.
  execute(game, undefined, 'phase', 'main')
  removeFromCorruptionDeck(game, 'lust_for_power_btb')
  player.deck = ['lust_for_power_btb', 'crystal', 'jade']
  player.hand = ['crystal', 'spark']
  const hpBeforeDraw = player.hp
  const chargeBeforeDraw = player.charge
  drawCardsForPlayer(game, player.id, 1)
  assertEqual(player.hand[player.hand.length - 1], 'lust_for_power_btb', 'The Corruption was drawn during the turn')
  assert(player.corruptionsDrawnThisTurn?.includes('lust_for_power_btb'),
    'A Corruption drawn during Casting or Main is tracked for the end-of-Main window')
  execute(game, undefined, 'corruptions', player.id, 'end_main')
  const endDecision = game.pendingDecision
  assert(endDecision?.kind === 'select_cards', 'End of Main opens the drawn-Corruption choice')
  assertEqual(endDecision.promptKey, 'engine.prompt.resolveCorruptionDrawnThisTurn',
    'The end-of-Main choice uses the drawn-this-turn prompt')
  assertEqual(endDecision.candidates.length, 1, 'Only the Corruption drawn this turn is offered')
  assertEqual(endDecision.candidates[0]!.cardId, 'lust_for_power_btb', 'The drawn Corruption is offered')
  answerCurrent(game, { kind: 'select_cards', choices: [endDecision.candidates[0]!] })
  assertEqual(player.hp, hpBeforeDraw - 1, 'Lust for Power deals its 1 damage')
  assertEqual(player.charge, chargeBeforeDraw + 1, 'Lust for Power grants 1 charge')
  assertEqual(game.nemesis.corruptionDeck![game.nemesis.corruptionDeck!.length - 1], 'lust_for_power_btb',
    'The end-of-Main Corruption also returns to the Corruption deck bottom')
  assertEqual(player.corruptionsDrawnThisTurn?.length, 0, 'The resolved Corruption is cleared from the tracking list')
  execute(game, undefined, 'finishCorruption', 'end_main')
  assertEqual(game.pendingCorruptionEndTurnPlayerId, undefined, 'Finishing the end-of-Main window clears its marker')

  // A Corruption gained to hand without being drawn is not resolved at end of Main.
  removeFromCorruptionDeck(game, 'nothingness_btb')
  game.nemesis.corruptionDeck!.unshift('nothingness_btb')
  game.nemesis.corruptionDeckInstanceIds = undefined
  game.nemesis.corruptionDeckRevealed = undefined
  resolveEffects(game, player.id, [
    { kind: 'gain_corruptions', amount: 1, target: 'self', destination: 'hand' },
  ], undefined, 0, player.id)
  assert(player.hand.includes('nothingness_btb'), 'The Corruption is placed into hand')
  execute(game, undefined, 'corruptions', player.id, 'end_main')
  assertEqual(game.pendingDecision, null, 'A Corruption merely gained to hand is not resolved at end of Main')
  assert(player.hand.includes('nothingness_btb'), 'The gained Corruption remains in hand')

  // A Corruption drawn during the Draw Phase resolves at the start of the next turn instead.
  player.hand = ['crystal']
  player.handInstanceIds = undefined
  player.handPreppedSpellInstanceIds = []
  removeFromCorruptionDeck(game, 'endless_hunger_btb')
  player.deck = ['endless_hunger_btb']
  player.discard = []
  game.nemesisResolution = null
  const drawMessages = resolveDrawPhase(game, player.id)
  assert(drawMessages.some(message => message.includes('Consumes') || message.includes('Hand filled')),
    'The Draw Phase fills the hand')
  assert(player.hand.includes('nothingness_btb') || player.hand.includes('endless_hunger_btb'),
    'A Corruption stays in hand after the Draw Phase')
  assert(!(player.corruptionsDrawnThisTurn ?? []).includes('endless_hunger_btb'),
    'Cards drawn in the Draw Phase are not tracked as drawn during the Main Phase window')
  game.turnOrderDeck = [player.id]
  startTurn(game)
  assertEqual(game.pendingCorruptionStartPlayerId, player.id,
    'Corruptions held at the start of the next turn arm the start-of-turn window again')
  execute(game, undefined, 'corruptions', player.id, 'turn_start')
  assert(game.pendingDecision?.kind === 'select_cards', 'The carried-over Corruption is offered before Casting')
  const carried = game.pendingDecision.candidates.find(candidate => candidate.cardId === 'endless_hunger_btb') ??
    game.pendingDecision.candidates[0]!
  answerCurrent(game, { kind: 'select_cards', choices: [carried] })
  while (game.pendingDecision && game.pendingDecision.kind === 'select_cards') {
    answerCurrent(game, { kind: 'select_cards', choices: [game.pendingDecision.candidates[0]!] })
  }
  assert(!player.hand.includes('endless_hunger_btb'), 'The carried-over Corruption resolves at turn start')
}

function testEveryCorruptionSelfDestroysExactlyOnce(): void {
  const sets: Array<{ type: 'crooked_mask_core' | 'crooked_mask'; ids: string[] }> = [
    {
      type: 'crooked_mask_core',
      ids: ['blind_abandon', 'contagion', 'delirium_veil', 'dire_wisdom', 'endless_hunger', 'fever_of_war',
        'grim_sight', 'insatiable_avarice', 'lust_for_power', 'nothingness', 'reckless_might'],
    },
    {
      type: 'crooked_mask',
      ids: ['blind_abandon_btb', 'contagion_btb', 'delirium_veil_btb', 'dire_wisdom_btb', 'endless_hunger_btb',
        'fever_of_war_btb', 'grim_sight_btb', 'insatiable_avarice_btb', 'lust_for_power_btb', 'nothingness_btb',
        'reckless_might_btb'],
    },
  ]
  for (const set of sets) {
    for (const cardId of set.ids) {
      const game = maskGame(2, set.type)
      const player = game.players[0]!
      removeFromCorruptionDeck(game, cardId)
      player.hand = [cardId, 'crystal', 'spark']
      player.discard = ['crystal']
      player.deck = ['jade', 'crystal', 'spark']
      game.currentTurn = player.id
      game.currentPhase = 'main'
      game.turnOrderDiscard = [player.id]
      game.nemesis.playArea = []
      game.market.piles.forEach(pile => { pile.remaining = Math.max(1, pile.remaining) })
      player.corruptionsDrawnThisTurn = [cardId]
          execute(game, undefined, 'corruptions', player.id, 'end_main')
      let guard = 0
      while (game.pendingDecision && guard < 12) {
        guard += 1
        const decision = game.pendingDecision
        if (decision.kind === 'select_cards') {
          const corruptionChoice = decision.candidates.find(candidate => candidate.cardId === cardId)
          const picks = corruptionChoice && decision.min === 1 && decision.max === 1
            ? [corruptionChoice]
            : decision.candidates.slice(0, decision.min)
          answerCurrent(game, { kind: 'select_cards', choices: picks })
        } else if (decision.kind === 'select_market_pile') {
          answerCurrent(game, { kind: 'select_market_pile', choice: decision.candidates[0]! })
        } else if (decision.kind === 'select_breach') {
          answerCurrent(game, { kind: 'select_breach', choice: decision.candidates[0]! })
        } else if (decision.kind === 'choose_optional') {
          answerCurrent(game, { kind: 'choose_optional', accepted: false })
        } else if (decision.kind === 'select_player_target') {
          answerCurrent(game, { kind: 'select_player_target', target: decision.targets[0]! })
        } else if (decision.kind === 'select_turn_order_card') {
          answerCurrent(game, { kind: 'select_turn_order_card', choice: decision.cards[0]! })
        } else {
          throw new Error(`${cardId} opened an unexpected ${decision.kind} decision`)
        }
      }
      assertEqual(game.pendingDecision, null, `${cardId} finishes resolving`)
      assertEqual(game.nemesis.corruptionDeck!.filter(id => id === cardId).length, 1,
        `${cardId} appears exactly once in the Corruption deck after self-destruction`)
      assertEqual(game.nemesis.corruptionDeck![game.nemesis.corruptionDeck!.length - 1], cardId,
        `${cardId} is placed on the bottom of the Corruption deck`)
      assert(isCorruptionDeckCardRevealed(game, game.nemesis.corruptionDeck!.length - 1),
        `${cardId} is known once it returns to the Corruption deck`)
      assert(!player.hand.includes(cardId), `${cardId} left the hand`)
      assert(!player.destroyedCards.includes(cardId), `${cardId} is not recorded as permanently destroyed`)
    }
  }

  // Core increased difficulty sends every self-destroyed Corruption to a chosen player's discard pile.
  const increased = maskGame(3, 'crooked_mask_core', 'increased')
  const [first, second, third] = increased.players
  assert(first && second && third, 'Three Mages are available')
  removeFromCorruptionDeck(increased, 'lust_for_power')
  first.hand = ['lust_for_power', 'crystal']
  increased.currentTurn = first.id
  increased.currentPhase = 'casting'
  increased.pendingCorruptionStartPlayerId = first.id
  const thirdDiscardBefore = third.discard.length
  execute(increased, undefined, 'corruptions', first.id, 'turn_start')
  const choose = increased.pendingDecision
  assert(choose?.kind === 'select_cards', 'The Corruption is chosen for resolution')
  answerCurrent(increased, { kind: 'select_cards', choices: [choose.candidates[0]!] })
  const destination = increased.pendingDecision
  assert(destination?.kind === 'select_player_target', 'Increased difficulty asks which discard pile receives it')
  assertEqual(destination.promptKey, 'engine.prompt.choosePlayerForDestroyedCorruption',
    'The destination prompt is localized')
  assertEqual(destination.targets.length, 3, 'Any player can receive the destroyed Corruption')
  answerCurrent(increased, { kind: 'select_player_target', target: destination.targets.find(target => target.playerId === third.id)! })
  assertEqual(third.discard.length, thirdDiscardBefore + 1, 'The chosen player discard pile gains the Corruption')
  assertEqual(third.discard[third.discard.length - 1], 'lust_for_power', 'The chosen discard pile receives the Corruption')
  assert(!increased.nemesis.corruptionDeck!.includes('lust_for_power'),
    'Increased difficulty does not return the Corruption to the Corruption deck')
  assert(!first.destroyedCards.includes('lust_for_power'), 'The routed Corruption is not permanently destroyed')
}

function testIncreasedDifficultySetupAndRouting(): void {
  for (const count of [1, 2, 3, 4] as const) {
    const game = maskGame(count, 'crooked_mask', 'increased')
    for (const player of game.players) {
      const corruptions = player.deck.filter(cardId => getCard(cardId).type === 'corruption')
      assertEqual(corruptions.length, 1, `${count}-player increased setup seeds one Corruption per deck`)
      const lastIndex = player.deck.length - 1
      assertEqual(getCard(player.deck[lastIndex]!).type, 'corruption',
        'The seeded Corruption sits at the bottom of the starting deck')
      assert(!isPlayerDeckCardRevealed(game, player.id, lastIndex),
        'The seeded Corruption stays face-down in the deck')
      assert(isPlayerDeckCardRevealed(game, player.id, 0), 'The rest of the starting deck remains known')
    }
    assertEqual(game.nemesis.corruptionDeck!.length, 11 - count,
      'The Corruption deck loses one card per seeded player')
    for (let index = 0; index < game.nemesis.corruptionDeck!.length; index += 1) {
      assert(!isCorruptionDeckCardRevealed(game, index), 'Every Corruption deck card stays face-down at setup')
    }
  }
  const extinction = maskGame(2, 'crooked_mask', 'extinction')
  for (const player of extinction.players) {
    assertEqual(player.deck.filter(cardId => getCard(cardId).type === 'corruption').length, 1,
      'Extinction uses the increased difficulty setup')
    assert(!isPlayerDeckCardRevealed(extinction, player.id, player.deck.length - 1),
      'The seeded Corruption stays hidden on Extinction')
  }
  const standard = maskGame(2, 'crooked_mask')
  assertEqual(standard.nemesis.corruptionDeck!.length, 11, 'Standard difficulty seeds no Corruption into decks')
  for (const player of standard.players) {
    assertEqual(player.deck.filter(cardId => getCard(cardId).type === 'corruption').length, 0,
      'Standard difficulty leaves starting decks free of Corruption')
  }

  // Core increased difficulty does not seed Corruptions but routes destroyed ones to discard piles.
  const coreIncreased = maskGame(3, 'crooked_mask_core', 'increased')
  for (const player of coreIncreased.players) {
    assertEqual(player.deck.filter(cardId => getCard(cardId).type === 'corruption').length, 0,
      'Core increased difficulty does not seed Corruptions')
  }
  const [destroyer, ally] = coreIncreased.players
  assert(destroyer && ally, 'Two Mages are available')
  removeFromCorruptionDeck(coreIncreased, 'blind_abandon')
  destroyer.hand = ['blind_abandon', 'crystal', 'spark']
  resolveEffects(coreIncreased, destroyer.id, [
    { kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 },
  ], undefined, 0, destroyer.id)
  let decision = coreIncreased.pendingDecision
  assert(decision?.kind === 'select_cards', 'Destroying a hand Corruption asks for the card')
  answerCurrent(coreIncreased, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  decision = coreIncreased.pendingDecision
  assert(decision?.kind === 'select_player_target', 'Core increased routes the destroyed Corruption to any discard pile')
  const saved = JSON.parse(JSON.stringify(coreIncreased)) as GameState
  assertEqual(saved.pendingDecision?.kind, 'select_player_target', 'A save preserves the destination decision')
  answerCurrent(coreIncreased, { kind: 'select_player_target', target: decision.targets.find(target => target.playerId === ally.id)! })
  assertEqual(coreIncreased.pendingDecision, null, 'The destination choice completes')
  assert(ally.discard.includes('blind_abandon'), 'The chosen player discard pile receives the destroyed Corruption')
  assert(!coreIncreased.nemesis.corruptionDeck!.includes('blind_abandon'),
    'The destroyed Corruption is not returned to the Corruption deck')
  assert(!destroyer.destroyedCards.includes('blind_abandon'), 'The routed Corruption is not permanently destroyed')

  // Beyond the Breach increased difficulty still returns destroyed Corruptions to the deck bottom.
  const btbIncreased = maskGame(3, 'crooked_mask', 'increased')
  const btbPlayer = btbIncreased.players[0]!
  const btbId = 'blind_abandon_btb'
  // The Corruption may be seeded in a deck; remove any copies from decks first.
  for (const player of btbIncreased.players) {
    const index = player.deck.indexOf(btbId)
    if (index >= 0) {
      player.deck.splice(index, 1)
      player.deckInstanceIds = undefined
    }
  }
  removeFromCorruptionDeck(btbIncreased, btbId)
  btbPlayer.hand = [btbId]
  resolveEffects(btbIncreased, btbPlayer.id, [
    { kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 },
  ], undefined, 0, btbPlayer.id)
  decision = btbIncreased.pendingDecision
  assert(decision?.kind === 'select_cards', 'Destroying a BTB Corruption asks for the card')
  answerCurrent(btbIncreased, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  assertEqual(btbIncreased.pendingDecision, null, 'BTB increased difficulty does not ask for a discard recipient')
  assertEqual(btbIncreased.nemesis.corruptionDeck![btbIncreased.nemesis.corruptionDeck!.length - 1], btbId,
    'BTB increased difficulty returns the destroyed Corruption to the deck bottom')
}

function testHiddenCorruptionGainsDoNotLeak(): void {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask'))
  const player = game.players[0]!
  const corruptionId = 'dire_wisdom_btb'
  removeFromCorruptionDeck(game, corruptionId)
  game.nemesis.corruptionDeck!.unshift(corruptionId)
  game.nemesis.corruptionDeckInstanceIds = undefined
  game.nemesis.corruptionDeckRevealed = undefined
  const corruptName = getCard(corruptionId).name
  const messages = resolveEffects(game, player.id, [
    { kind: 'gain_corruptions', amount: 1, target: 'self', destination: 'deck_top' },
  ], undefined, 0, player.id)
  assert(!messages.some(message => message.includes(corruptionId) || message.includes(corruptName)),
    'Gaining a hidden Corruption does not name it in the log')
  assertEqual(player.deck[0], corruptionId, 'The Corruption is placed on top of the deck')
  assert(!isPlayerDeckCardRevealed(game, player.id, 0), 'A Corruption placed on top of a deck is face-down')
  assert(isPlayerDeckCardRevealed(game, player.id, 1), 'Known deck cards below it stay face-up')
  const targetDeck = getPlayerCardInstanceZone(game, player.id, 'deck')
  assertEqual(targetDeck.instanceIds.length, targetDeck.cards.length, 'Deck copies keep parallel physical identities')
  assertEqual(game.nemesis.corruptionDeck!.filter(id => id === corruptionId).length, 0,
    'The gained Corruption left the Corruption deck')

  // A save preserves hidden state; the drawn Corruption becomes known only in hand.
  const saved = JSON.parse(JSON.stringify(game)) as GameState
  assert(!isPlayerDeckCardRevealed(saved, player.id, 0), 'Serialization preserves the face-down Corruption')
  saved.currentTurn = player.id
  saved.currentPhase = 'main'
  drawCardsForPlayer(saved, player.id, 2)
  const handInstances = getPlayerCardInstanceZone(saved, player.id, 'hand').instanceIds
  const handIndex = saved.players[0]!.hand.indexOf(corruptionId)
  assert(handIndex >= 0, 'The hidden Corruption is drawn from the top into hand')
  assert(isCardInstanceRevealed(saved, handInstances[handIndex]), 'A Corruption is revealed once it is in hand')
  assertEqual(saved.players[0]!.corruptionsDrawnThisTurn?.filter(id => id === corruptionId).length, 1,
    'The drawn Corruption is tracked for the end-of-Main window')

  // A save without instance memory (legacy) cannot leak hidden deck cards.
  const legacy = JSON.parse(JSON.stringify(game)) as GameState
  const strip = (value: unknown): void => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      value.forEach(strip)
      return
    }
    const record = value as Record<string, unknown>
    for (const key of Object.keys(record)) {
      if (key.endsWith('InstanceIds') || key === 'instanceId' || key === 'cardInstanceStates' || key === 'cardInstanceCounter') {
        delete record[key]
      } else {
        strip(record[key])
      }
    }
  }
  strip(legacy)
  const legacyPlayer = legacy.players[0]!
  for (let index = 0; index < legacyPlayer.deck.length; index += 1) {
    assert(!isPlayerDeckCardRevealed(legacy, legacyPlayer.id, index),
      'A legacy save without instance memory shows the deck face-down')
  }
  legacy.currentTurn = legacyPlayer.id
  legacy.currentPhase = 'main'
  drawCardsForPlayer(legacy, legacyPlayer.id, legacyPlayer.deck.length)
  assert(legacyPlayer.hand.includes(corruptionId), 'The legacy deck still hides the Corruption in its original position')
  const legacyHand = getPlayerCardInstanceZone(legacy, legacyPlayer.id, 'hand').instanceIds
  const legacyHandIndex = legacyPlayer.hand.indexOf(corruptionId)
  assert(legacyHandIndex >= 0 && isCardInstanceRevealed(legacy, legacyHand[legacyHandIndex]),
    'A drawn Corruption is revealed in hand even from a legacy save')
}

function testCrookedMaskRealTurnMechanics(): void {
  // Empty Nemesis deck unleashes three times; each Unleash hides the gained Corruption and shuffles discard.
  const unleashGame = maskGame(2, 'crooked_mask')
  startNemesisDrawTurn(unleashGame, [])
  for (const player of unleashGame.players) player.discard = ['crystal']
  const unleashDeckSize = unleashGame.nemesis.corruptionDeck!.length
  const unleashes: string[] = []
  driveNemesisTurn(unleashGame, decision => {
    assert(decision.kind === 'select_player_target', 'Unleash asks any player')
    assertEqual(decision.promptKey, 'engine.prompt.choosePlayerToGainCorruptionAndShuffle',
      'Unleash uses the localized any-player prompt')
    const pick = decision.targets[unleashes.length % decision.targets.length]!
    unleashes.push(pick.playerId)
    return { kind: 'select_player_target', target: pick }
  })
  assertEqual(unleashes.length, 3, 'An empty Nemesis deck unleashes three times')
  assertEqual(unleashGame.nemesis.corruptionDeck!.length, unleashDeckSize - 3,
    'Each Unleash removes one Corruption')
  for (const player of unleashGame.players) {
    assertEqual(player.discard.length, 0, 'The chosen player discard pile is shuffled into the deck')
    assert(player.deck.every((_, index) => !isPlayerDeckCardRevealed(unleashGame, player.id, index)),
      'Shuffled deck cards stay face-down')
  }

  // Twisting Madness To Discard draws a Corruption during Main Phase; it resolves at end of Main.
  const madnessGame = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask'))
  const mage = madnessGame.players[0]!
  madnessGame.currentTurn = mage.id
  madnessGame.currentPhase = 'main'
  removeFromCorruptionDeck(madnessGame, 'fever_of_war_btb')
  mage.hand = ['crystal', 'crystal', 'spark', 'crystal']
  mage.deck = ['fever_of_war_btb', 'jade', 'crystal']
  mage.discard = []
  madnessGame.nemesis.playArea = [{
    cardId: 'twisting_madness_btb', cardType: 'power', placedAt: 9001,
    instanceId: 'twisting-madness:real-turn', powerTokens: 2,
  }]
  discardNemesisPower(madnessGame, mage.id, 'twisting-madness:real-turn')
  for (let step = 0; step < 10 && madnessGame.pendingDecision; step += 1) {
    const decision = madnessGame.pendingDecision
    if (decision.kind === 'select_cards') {
      answerCurrent(madnessGame, { kind: 'select_cards', choices: [decision.candidates[0]!] })
    } else if (decision.kind === 'await_card_motions') {
      answerCurrent(madnessGame, { kind: 'await_card_motions', accepted: true })
    } else {
      throw new Error(`Twisting Madness To Discard opened unexpected ${decision.kind}`)
    }
  }
  assertEqual(madnessGame.pendingDecision, null, 'The To Discard cost completes')
  assertEqual(madnessGame.nemesis.playArea.length, 0, 'To Discard removes Twisting Madness from play')
  assertEqual(mage.hand[0], 'fever_of_war_btb', 'To Discard draws one card, here a Corruption')
  assert(mage.corruptionsDrawnThisTurn?.includes('fever_of_war_btb'),
    'A Corruption drawn by To Discard is tracked for end of Main')
  const nemesisHpBefore = madnessGame.nemesis.hp
  execute(madnessGame, undefined, 'corruptions', mage.id, 'end_main')
  let madnessDecision = madnessGame.pendingDecision
  assert(madnessDecision?.kind === 'select_cards', 'The drawn Corruption is offered at end of Main')
  answerCurrent(madnessGame, { kind: 'select_cards', choices: [madnessDecision.candidates[0]!] })
  madnessDecision = madnessGame.pendingDecision
  if (madnessDecision) {
    assert(madnessDecision.kind === 'select_damage_target', 'Fever of War asks for its damage target when needed')
    answerCurrent(madnessGame, { kind: 'select_damage_target', target: madnessDecision.targets[0]! })
  }
  assertEqual(madnessGame.nemesis.hp, nemesisHpBefore - 2, 'Fever of War deals 2 damage to the Nemesis')
  assert(!mage.hand.includes('fever_of_war_btb'), 'Fever of War self-destroys')

  // Corrupter grants a hidden Corruption to the attacker and damages Gravehold on an empty Corruption deck.
  const corrupterGame = maskGame(2, 'crooked_mask')
  const attacker = corrupterGame.players[0]!
  removeFromCorruptionDeck(corrupterGame, 'contagion')
  corrupterGame.nemesis.corruptionDeck!.unshift('contagion')
  corrupterGame.nemesis.corruptionDeckInstanceIds = undefined
  corrupterGame.nemesis.corruptionDeckRevealed = undefined
  corrupterGame.nemesis.playArea = [{
    cardId: 'corrupter', cardType: 'minion', placedAt: 1,
    instanceId: 'corrupter:turn-test', lifeTokens: 6, nemesisTokens: 0,
  }]
  resolveEffects(corrupterGame, attacker.id, [
    { kind: 'deal_damage', amount: 1, target: 'nemesis_or_minion' },
  ], 'test-spell', 0, attacker.id)
  let corrupterDecision = corrupterGame.pendingDecision
  assert(corrupterDecision?.kind === 'select_damage_target', 'The damage must choose the Corrupter')
  answerCurrent(corrupterGame, {
    kind: 'select_damage_target',
    target: corrupterDecision.targets.find(target => target.kind === 'minion')!,
  })
  assertEqual(corrupterGame.nemesis.playArea[0]!.lifeTokens, 5, 'Corrupter lost 1 life')
  assertEqual(attacker.deck[0], 'contagion', 'The damaging player gains a Corruption on top of their deck')
  assert(!isPlayerDeckCardRevealed(corrupterGame, attacker.id, 0), 'The gained Corruption is face-down')
  emptyCorruptionDeck(corrupterGame)
  const ghBefore = corrupterGame.gravehold.hp
  resolveEffects(corrupterGame, attacker.id, [
    { kind: 'deal_damage', amount: 1, target: 'nemesis_or_minion' },
  ], 'test-spell', 0, attacker.id)
  corrupterDecision = corrupterGame.pendingDecision
  assert(corrupterDecision?.kind === 'select_damage_target', 'The second hit targets the Corrupter')
  answerCurrent(corrupterGame, {
    kind: 'select_damage_target',
    target: corrupterDecision.targets.find(target => target.kind === 'minion')!,
  })
  assertEqual(corrupterGame.gravehold.hp, ghBefore - 2,
    'An empty Corruption deck makes Gravehold suffer 2 instead of the Corruption')
}

function testEmptyCorruptionDeckAcrossOtherGainPaths(): void {
  // Unleash through a real Nemesis turn with an empty Corruption deck: each missing
  // Corruption deals 2 to Gravehold, and the chosen player's discard is still shuffled in.
  const unleash = maskGame(2, 'crooked_mask')
  startNemesisDrawTurn(unleash, [])
  emptyCorruptionDeck(unleash)
  for (const player of unleash.players) player.discard = ['crystal']
  const graveholdBefore = unleash.gravehold.hp
  let unleashChoices = 0
  driveNemesisTurn(unleash, decision => {
    assert(decision.kind === 'select_player_target', 'Empty-deck Unleash still chooses any player')
    unleashChoices += 1
    return { kind: 'select_player_target', target: decision.targets[0]! }
  })
  assertEqual(unleashChoices, 3, 'Three Unleashes each choose a player')
  assertEqual(unleash.gravehold.hp, graveholdBefore - 6,
    'Each empty-deck Unleash makes Gravehold suffer 2 damage')
  assertEqual(unleash.players[0]!.discard.length, 0,
    'The chosen player shuffle still resolves on the empty deck fallback')
  assertEqual(unleash.players[1]!.discard.length, 1, 'The player who was never chosen keeps their discard pile')
  for (const player of unleash.players) {
    assert(![...player.hand, ...player.deck].some(cardId => getCard(cardId).type === 'corruption'),
      'No Corruption is gained when the Corruption deck is empty')
  }

  // Ruin Priest with an empty Corruption deck still discards and then damages Gravehold 2 per missing Corruption.
  const ruin = maskGame(3, 'crooked_mask')
  for (const player of ruin.players) player.hand = ['crystal', 'crystal', 'spark', 'jade']
  emptyCorruptionDeck(ruin)
  const ruinGravehold = ruin.gravehold.hp
  ruin.currentTurn = 'nemesis'
  ruin.currentPhase = 'nemesis_main'
  resolveEffects(ruin, undefined, [
    { kind: 'discard_noncorruptions_and_gain_corruptions', discardAmount: 1, corruptionAmount: 3, destination: 'hand', targetAvailability: 'full_or_max' },
  ], 'ruin_priest_btb', 0, undefined)
  const ruinChoice = ruin.pendingDecision
  assert(ruinChoice?.kind === 'select_player_target', 'Ruin Priest chooses any player')
  answerCurrent(ruin, { kind: 'select_player_target', target: ruinChoice.targets[0]! })
  const discardChoice = ruin.pendingDecision
  if (discardChoice) {
    assert(discardChoice.kind === 'select_cards', 'Ruin Priest asks for the non-Corruption discard')
    answerCurrent(ruin, { kind: 'select_cards', choices: discardChoice.candidates.slice(0, discardChoice.min) })
  }
  assertEqual(ruin.gravehold.hp, ruinGravehold - 6,
    'Ruin Priest makes Gravehold suffer 2 damage for each missing Corruption')

  // Dire Wisdom: gain a Spell, then each of its three Corruptions hits Gravehold for 2 when the deck is empty.
  const dire = maskGame(2, 'crooked_mask')
  const direPlayer = dire.players[0]!
  emptyCorruptionDeck(dire)
  const direGravehold = dire.gravehold.hp
  dire.currentTurn = direPlayer.id
  dire.currentPhase = 'main'
  direPlayer.hand = ['dire_wisdom_btb', 'crystal']
  direPlayer.deck = ['jade']
  direPlayer.corruptionsDrawnThisTurn = ['dire_wisdom_btb']
  execute(dire, undefined, 'corruptions', direPlayer.id, 'end_main')
  let direDecision = dire.pendingDecision
  assert(direDecision?.kind === 'select_cards', 'The Corruption is chosen for resolution')
  answerCurrent(dire, { kind: 'select_cards', choices: [direDecision.candidates[0]!] })
  direDecision = dire.pendingDecision
  assert(direDecision?.kind === 'select_market_pile', 'Dire Wisdom gains a Spell from a spell supply pile')
  assert(direDecision.candidates.every(candidate => getCard(candidate.cardId).type === 'spell'),
    'Only spell supply piles are offered')
  answerCurrent(dire, { kind: 'select_market_pile', choice: direDecision.candidates[0]! })
  assertEqual(dire.pendingDecision, null, 'Dire Wisdom completes')
  assertEqual(dire.gravehold.hp, direGravehold - 6,
    'Three Corruptions with an empty deck make Gravehold suffer 6 damage')
  assert(direPlayer.discard.includes('dire_wisdom_btb') ||
    dire.nemesis.corruptionDeck!.includes('dire_wisdom_btb'),
  'Dire Wisdom self-destroys after resolving')

  // Burden's collective gain with an empty deck also routes each missing Corruption to Gravehold.
  const burden = maskGame(2, 'crooked_mask')
  emptyCorruptionDeck(burden)
  const burdenGravehold = burden.gravehold.hp
  burden.currentTurn = 'nemesis'
  burden.currentPhase = 'nemesis_main'
  burden.players.forEach(player => { for (const breach of player.breaches) { breach.opened = true } })
  resolveEffects(burden, undefined, [
    { kind: 'gain_corruptions_collectively', amount: 2, destination: 'deck_top' },
  ], 'burden_btb', 0, undefined)
  let burdenDecision = burden.pendingDecision
  assert(burdenDecision?.kind === 'select_player_target', 'Collective Corruption gain chooses a player each time')
  answerCurrent(burden, { kind: 'select_player_target', target: burdenDecision.targets[0]! })
  burdenDecision = burden.pendingDecision
  assert(burdenDecision?.kind === 'select_player_target', 'The second collective Corruption also chooses a player')
  answerCurrent(burden, { kind: 'select_player_target', target: burdenDecision.targets[0]! })
  assertEqual(burden.gravehold.hp, burdenGravehold - 4,
    'Two missing collective Corruptions make Gravehold suffer 4 damage')
  assertEqual(burden.pendingDecision, null, 'Burden completes')
}

function testUniqueMaskCardsInRealTurn(): void {
  // Tempt: the player with the most Crystals discards them, suffers 3, and gains a card costing 4 or less.
  const temptGame = maskGame(3, 'crooked_mask')
  const [temptFirst, temptSecond, temptThird] = temptGame.players
  assert(temptFirst && temptSecond && temptThird, 'Three Mages are available')
  temptSecond.hand = ['crystal', 'crystal', 'crystal', 'spark']
  temptFirst.hand = ['crystal', 'spark']
  temptThird.hand = ['spark']
  temptGame.market.piles = [
    { cardId: 'vriswood_amber', remaining: 5 },
    { cardId: 'diamond_cluster', remaining: 5 },
    { cardId: 'obliterating_arc', remaining: 5 },
  ]
  const temptHp = temptSecond.hp
  const temptGravehold = temptGame.gravehold.hp
  resolveEffects(temptGame, undefined, [{ kind: 'tempt_highest_crystals' }], 'tempt_btb', 0, undefined)
  let temptDecision = temptGame.pendingDecision
  assert(temptDecision?.kind === 'select_market_pile', 'Tempt offers supply piles costing 4 or less')
  assert(temptDecision.candidates.every(candidate => getCard(candidate.cardId).cost <= 4),
    'Only supply piles costing 4 or less are eligible')
  assert(temptDecision.candidates.some(candidate => candidate.cardId === 'vriswood_amber') &&
    temptDecision.candidates.some(candidate => candidate.cardId === 'diamond_cluster'),
  'Both affordable supply piles are offered')
  answerCurrent(temptGame, { kind: 'select_market_pile', choice: temptDecision.candidates.find(candidate => candidate.cardId === 'diamond_cluster')! })
  temptDecision = temptGame.pendingDecision
  if (temptDecision) {
    assert(temptDecision.kind === 'choose_optional', 'An on-gain choice from the gained card is offered')
    answerCurrent(temptGame, { kind: 'choose_optional', accepted: false })
  }
  assertEqual(temptSecond.hp, temptHp - 3, 'The target suffers 3 damage')
  assertEqual(temptSecond.discard.filter(cardId => cardId === 'crystal').length, 3, 'All Crystals in hand are discarded')
  assert(temptSecond.hand.includes('diamond_cluster') || temptSecond.discard.includes('diamond_cluster'),
    'The target gains the chosen supply card')
  assertEqual(temptGame.gravehold.hp, temptGravehold, 'Tempt does not damage Gravehold')

  // Vex: discards the top two Nemesis cards and damages Gravehold 4 per tier-3 card.
  const vexGame = maskGame(2, 'crooked_mask')
  startNemesisMainTurn(vexGame)
  vexGame.nemesis.deck = ['obliterate', 'burden', 'crystal']
  vexGame.nemesis.deckInstanceIds = undefined
  const vexGravehold = vexGame.gravehold.hp
  resolveEffects(vexGame, undefined, [
    { kind: 'discard_nemesis_top_cards', amount: 2, graveholdDamagePerTierThree: 4 },
  ], 'vex_btb', 0, undefined)
  assertEqual(vexGame.nemesis.deck.length, 1, 'Vex discards the top two Nemesis cards')
  assert(vexGame.nemesis.discard.includes('obliterate') && vexGame.nemesis.discard.includes('burden'),
    'Both discarded Nemesis cards enter the Nemesis discard pile')
  assertEqual(vexGame.gravehold.hp, vexGravehold - 4, 'One tier-3 card makes Gravehold suffer 4 damage')

  // Ruin Priest: limited to players who can discard the most non-Corruption cards; Corruptions stay in hand.
  const ruinGame = maskGame(3, 'crooked_mask')
  const [ruinFirst, ruinSecond, ruinThird] = ruinGame.players
  assert(ruinFirst && ruinSecond && ruinThird, 'Three Mages are available')
  ruinFirst.hand = ['crystal', 'crystal', 'spark', 'jade']
  ruinSecond.hand = ['crystal', 'crystal', 'spark', 'jade', 'lust_for_power_btb']
  ruinThird.hand = ['crystal', 'spark']
  ruinGame.currentTurn = 'nemesis'
  ruinGame.currentPhase = 'nemesis_main'
  resolveEffects(ruinGame, undefined, [
    { kind: 'discard_noncorruptions_and_gain_corruptions', discardAmount: 3, corruptionAmount: 3, destination: 'hand', targetAvailability: 'full_or_max' },
  ], 'ruin_priest_btb', 0, undefined)
  let ruinDecision = ruinGame.pendingDecision
  assert(ruinDecision?.kind === 'select_player_target', 'Ruin Priest asks any player with the most non-Corruption cards')
  assert(!ruinDecision.targets.some(target => target.playerId === ruinThird.id),
    'A player with only two non-Corruption cards is not eligible while others have three or more')
  answerCurrent(ruinGame, { kind: 'select_player_target', target: ruinDecision.targets.find(target => target.playerId === ruinSecond.id)! })
  ruinDecision = ruinGame.pendingDecision
  assert(ruinDecision?.kind === 'select_cards', 'Ruin Priest asks the target to discard three non-Corruption cards')
  assert(ruinDecision.candidates.every(candidate => getCard(candidate.cardId).type !== 'corruption'),
    'Corruption cards in hand cannot be discarded for Ruin Priest')
  assertEqual(ruinDecision.candidates.length, 4, 'Only the four non-Corruption cards are candidates')
  answerCurrent(ruinGame, { kind: 'select_cards', choices: ruinDecision.candidates.slice(0, 3) })
  const corruptionsInHand = ruinSecond.hand.filter(cardId => getCard(cardId).type === 'corruption')
  assertEqual(corruptionsInHand.length, 4, 'The existing Corruption stays and three new Corruptions enter hand')
  assert(!ruinSecond.hand.includes('crystal') || ruinSecond.hand.length >= 4, 'Three non-Corruption cards were discarded')
  assertEqual(ruinSecond.hand.filter(cardId => getCard(cardId).type !== 'corruption').length, 1,
    'Exactly one non-Corruption card remains in the target hand')
}

function testInsatiableAvariceCorePlaceVersusBtbGain(): void {
  // Core: "Place a gem ... into your hand" is not a gain and triggers no on-gain effect.
  const core = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask_core'))
  const corePlayer = core.players[0]!
  core.market.piles = [{ cardId: 'vriswood_amber', remaining: 5 }]
  removeFromCorruptionDeck(core, 'insatiable_avarice')
  corePlayer.hand = ['insatiable_avarice', 'crystal', 'spark']
  corePlayer.deck = ['jade']
  corePlayer.discard = []
  core.currentTurn = corePlayer.id
  core.currentPhase = 'main'
  corePlayer.corruptionsDrawnThisTurn = ['insatiable_avarice']
  const coreHp = corePlayer.hp
  execute(core, undefined, 'corruptions', corePlayer.id, 'end_main')
  let decision = core.pendingDecision
  assert(decision?.kind === 'select_cards', 'The Corruption is chosen for resolution')
  answerCurrent(core, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  decision = core.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'Insatiable Avarice chooses the least expensive gem pile')
  assertEqual(decision.promptKey, 'engine.action.chooseLeastExpensiveSupplyCardToPlace',
    'The Core version uses the unique place-into-hand prompt key')
  answerCurrent(core, { kind: 'select_market_pile', choice: decision.candidates[0]! })
  assertEqual(core.pendingDecision, null,
    'Placing the gem into hand does not trigger the gem on-gain choice')
  assert(corePlayer.hand.includes('vriswood_amber'), 'The placed gem is in the player hand')
  assert(!corePlayer.discard.includes('vriswood_amber'), 'The Core gem is not left in the discard pile')
  assert(corePlayer.deck[0] !== 'vriswood_amber', 'The Core gem is not placed on top of the deck')
  assertEqual(coreHp - corePlayer.hp, 2, 'Insatiable Avarice deals 2 damage')
  assert(core.nemesis.corruptionDeck!.includes('insatiable_avarice'), 'Insatiable Avarice self-destroys')

  // Beyond the Breach: "Gain a gem ... and place it into your hand" triggers on-gain effects.
  const btb = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask'))
  const btbPlayer = btb.players[0]!
  btb.market.piles = [{ cardId: 'vriswood_amber', remaining: 5 }]
  removeFromCorruptionDeck(btb, 'insatiable_avarice_btb')
  btbPlayer.hand = ['insatiable_avarice_btb', 'crystal', 'spark']
  btbPlayer.deck = ['jade']
  btbPlayer.discard = []
  btb.currentTurn = btbPlayer.id
  btb.currentPhase = 'main'
  btbPlayer.corruptionsDrawnThisTurn = ['insatiable_avarice_btb']
  execute(btb, undefined, 'corruptions', btbPlayer.id, 'end_main')
  decision = btb.pendingDecision
  assert(decision?.kind === 'select_cards', 'The Corruption is chosen for resolution')
  answerCurrent(btb, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  decision = btb.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'The BTB version also picks the least expensive gem pile')
  assertEqual(decision.promptKey, 'engine.action.chooseLeastExpensiveSupplyCard',
    'The BTB gain keeps the existing gain prompt key')
  answerCurrent(btb, { kind: 'select_market_pile', choice: decision.candidates[0]! })
  decision = btb.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Gaining V\'riswood Amber triggers its on-gain choice')
  assertEqual(decision.promptKey, 'engine.wave1.vriswoodAmber.prompt', 'The on-gain choice is the Amber prompt')
  answerCurrent(btb, { kind: 'choose_optional', accepted: true })
  assertEqual(btbPlayer.deck[0], 'vriswood_amber', 'Accepting the on-gain effect places the gem on top of the deck')
  assert(!btbPlayer.hand.includes('vriswood_amber'), 'The gem moved from hand to the deck top')
  assertEqual(btb.pendingDecision, null, 'The BTB resolution completes')

  // Declining the on-gain effect leaves the BTB gem in hand.
  const btbDecline = createGame(createTwoPlayerScenario(['jian', 'brama'], 'crooked_mask'))
  const declinePlayer = btbDecline.players[0]!
  btbDecline.market.piles = [{ cardId: 'vriswood_amber', remaining: 5 }]
  removeFromCorruptionDeck(btbDecline, 'insatiable_avarice_btb')
  declinePlayer.hand = ['insatiable_avarice_btb', 'crystal', 'spark']
  declinePlayer.deck = ['jade']
  declinePlayer.discard = []
  btbDecline.currentTurn = declinePlayer.id
  btbDecline.currentPhase = 'main'
  declinePlayer.corruptionsDrawnThisTurn = ['insatiable_avarice_btb']
  execute(btbDecline, undefined, 'corruptions', declinePlayer.id, 'end_main')
  decision = btbDecline.pendingDecision
  assert(decision?.kind === 'select_cards', 'The Corruption is chosen for resolution')
  answerCurrent(btbDecline, { kind: 'select_cards', choices: [decision.candidates[0]!] })
  decision = btbDecline.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'The market choice is offered')
  answerCurrent(btbDecline, { kind: 'select_market_pile', choice: decision.candidates[0]! })
  decision = btbDecline.pendingDecision
  assert(decision?.kind === 'choose_optional', 'The on-gain choice is offered')
  answerCurrent(btbDecline, { kind: 'choose_optional', accepted: false })
  assert(declinePlayer.hand.includes('vriswood_amber'), 'Declining leaves the gained gem in hand')
  assertEqual(btbDecline.pendingDecision, null, 'The declined resolution completes')
}

function testContagionForcesZeroCostReturnWhenAvailable(): void {
  const sets: Array<{ type: 'crooked_mask_core' | 'crooked_mask'; id: string }> = [
    { type: 'crooked_mask_core', id: 'contagion' },
    { type: 'crooked_mask', id: 'contagion_btb' },
  ]
  for (const { type, id } of sets) {
    const game = createGame(createTwoPlayerScenario(['jian', 'brama'], type))
    const player = game.players[0]!
    removeFromCorruptionDeck(game, id)
    player.hand = [id, 'crystal', 'spark']
    player.handInstanceIds = undefined
    player.discard = ['crystal', 'jade']
    player.discardInstanceIds = undefined
    player.deck = ['spark']
    player.deckInstanceIds = undefined
    game.currentTurn = player.id
    game.currentPhase = 'main'
    player.corruptionsDrawnThisTurn = [id]
    const hpBefore = player.hp
    execute(game, undefined, 'corruptions', player.id, 'end_main')
    let decision = game.pendingDecision
    assert(decision?.kind === 'select_cards', `${id} is chosen for resolution`)
    answerCurrent(game, { kind: 'select_cards', choices: [decision.candidates[0]!] })
    decision = game.pendingDecision
    assert(decision?.kind === 'select_cards', `${id} asks the player to return a 0-cost discard card`)
    assertEqual(decision.min, 1, `${id} requires returning a card when one is legal`)
    assertEqual(decision.max, 1, `${id} returns one 0-cost card`)
    assertEqual(decision.promptKey, 'engine.action.chooseCardsToReturnToHand',
      `${id} uses the mandatory return-to-hand prompt`)
    assertEqual(decision.candidates.length, 1, `${id} only offers the 0-cost card in discard`)
    assertEqual(decision.candidates[0]!.cardId, 'crystal', `${id} filters out the cost-2 Jade`)
    const rejected = answerCurrent(game, { kind: 'select_cards', choices: [] })
    assert(rejected.some(message => message.includes('Choose between 1 and 1')),
      `${id} rejects skipping the mandatory return`)
    decision = game.pendingDecision
    assert(decision?.kind === 'select_cards', `${id} stays pending after the rejected skip`)
    answerCurrent(game, { kind: 'select_cards', choices: [decision.candidates[0]!] })
    assertEqual(player.hand.filter(cardId => cardId === 'crystal').length, 2,
      `${id} returns the 0-cost card to the player hand`)
    assert(!player.discard.includes('crystal'), `${id} removes the returned card from discard`)
    assert(player.discard.includes('jade'), `${id} leaves the cost-2 card in discard`)
    assertEqual(player.hp, hpBefore - 1, `${id} still deals its 1 damage`)
    assert(game.nemesis.corruptionDeck!.includes(id), `${id} self-destroys after returning the card`)
    assertEqual(game.pendingDecision, null, `${id} completes its resolution`)

    const none = createGame(createTwoPlayerScenario(['jian', 'brama'], type))
    const nonePlayer = none.players[0]!
    removeFromCorruptionDeck(none, id)
    nonePlayer.hand = [id, 'crystal', 'spark']
    nonePlayer.handInstanceIds = undefined
    nonePlayer.discard = ['jade']
    nonePlayer.discardInstanceIds = undefined
    nonePlayer.deck = ['spark']
    nonePlayer.deckInstanceIds = undefined
    none.currentTurn = nonePlayer.id
    none.currentPhase = 'main'
    nonePlayer.corruptionsDrawnThisTurn = [id]
    execute(none, undefined, 'corruptions', nonePlayer.id, 'end_main')
    let noneDecision = none.pendingDecision
    assert(noneDecision?.kind === 'select_cards', `${id} is chosen for resolution without a legal return`)
    answerCurrent(none, { kind: 'select_cards', choices: [noneDecision.candidates[0]!] })
    noneDecision = none.pendingDecision
    if (noneDecision) {
      assert(noneDecision.kind === 'select_cards', `${id} has no non-Corruption follow-up`)
      assert(noneDecision.candidates.every(candidate => candidate.cardId !== 'jade'),
        `${id} never offers the cost-2 card`)
      answerCurrent(none, { kind: 'select_cards', choices: [noneDecision.candidates[0]!] })
    }
    assert(nonePlayer.discard.includes('jade'), `${id} keeps the cost-2 card when no 0-cost card exists`)
    assert(none.nemesis.corruptionDeck!.includes(id), `${id} still self-destroys when the return is skipped`)
  }
}

function testPainSowerAndBedlamSagePersistentInMultiplayer(): void {
  const pain = maskGame(3, 'crooked_mask')
  const [painDefender, painOther] = pain.players
  assert(painDefender && painOther, 'Two Mages are available')
  startNemesisMainTurn(pain)
  pain.nemesis.playArea = [{
    cardId: 'pain_sower', cardType: 'minion', placedAt: 1,
    instanceId: 'pain-sower:test', enteredOnNemesisTurn: 0, lifeTokens: 11, nemesisTokens: 0,
  }]
  for (const player of pain.players) {
    for (const breach of player.breaches) { breach.opened = false; breach.focusCount = 0; breach.focusToOpen = 3 }
  }
  const painHp = pain.players.map(player => player.hp)
  const focusBefore = painOther.breaches.find(breach => breach.present && !breach.opened)?.focusCount ?? 0
  driveNemesisTurn(pain, decision => {
    if (decision.kind === 'select_player_target') {
      return { kind: 'select_player_target', target: decision.targets.find(target => target.playerId === painDefender.id)! }
    }
    if (decision.kind === 'select_breach') {
      assert(!decision.candidates.some(candidate => candidate.playerId === painDefender.id),
        'A different player focuses the breach than the one who suffered damage')
      return { kind: 'select_breach', choice: decision.candidates.find(candidate => candidate.playerId === painOther.id)! }
    }
    return defaultChoice(decision)
  })
  assertEqual(pain.players[0]!.hp, painHp[0]! - 2, 'Pain Sower deals 2 damage to the chosen player')
  const focused = painOther.breaches.find(breach => breach.present && !breach.opened)
  assert(focused && focused.focusCount >= focusBefore, 'The different player focused their breach')
  assertEqual(pain.players[0]!.breaches.reduce((total, breach) => total + breach.focusCount, 0), 0,
    'The damaged player does not focus their own breach')

  const bedlam = maskGame(3, 'crooked_mask')
  const [bedlamFirst, bedlamSecond, bedlamThird] = bedlam.players
  assert(bedlamFirst && bedlamSecond && bedlamThird, 'Three Mages are available')
  startNemesisMainTurn(bedlam)
  bedlam.nemesis.playArea = [{
    cardId: 'bedlam_sage', cardType: 'minion', placedAt: 1,
    instanceId: 'bedlam-sage:test', enteredOnNemesisTurn: 0, lifeTokens: 14, nemesisTokens: 0,
  }]
  bedlam.players.forEach((player, index) => { player.hp = 10 - index })
  bedlam.gravehold.hp = 20
  const bedlamHp = bedlam.players.map(player => player.hp)
  driveNemesisTurn(bedlam, defaultChoice)
  assertEqual(bedlam.gravehold.hp, 22, 'Bedlam Sage heals Gravehold for 2')
  assertEqual(bedlamFirst.hp, bedlamHp[0]! - 3,
    'The player with the most life suffers 3 damage')
  assertEqual(bedlamSecond.hp, bedlamHp[1]!, 'Other players are not damaged by Bedlam Sage')
  assertEqual(bedlamThird.hp, bedlamHp[2]!, 'Other players are not damaged by Bedlam Sage')
}

testAfflictMultiplayerChoosesTwoDifferentPlayers()
testAfflictEmptyCorruptionDeckDamagesGravehold()
testCorruptionInHandIsNotOfferedAsPlayable()
testCorruptionResolutionWindowsThroughTurnFlow()
testEveryCorruptionSelfDestroysExactlyOnce()
testIncreasedDifficultySetupAndRouting()
testHiddenCorruptionGainsDoNotLeak()
testCrookedMaskRealTurnMechanics()
testEmptyCorruptionDeckAcrossOtherGainPaths()
testUniqueMaskCardsInRealTurn()
testInsatiableAvariceCorePlaceVersusBtbGain()
testContagionForcesZeroCostReturnWhenAvailable()
testPainSowerAndBedlamSagePersistentInMultiplayer()
console.log('S1 nemesis12 Crooked Mask tests passed.')
