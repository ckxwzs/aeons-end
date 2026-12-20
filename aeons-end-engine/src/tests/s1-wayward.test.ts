import { ALL_NEMESIS_CARDS, NEMESES, createTwoPlayerScenario, getCard } from '../data'
import {
  castSpell, createGame, getDamageTargets, getPreppedSpellChoices, resolveEffects, resolvePendingDecision,
} from '../engine'
import { waywardOneRules } from '../nemesis/wayward-one'
import type {
  CardEffect, GameState, NemesisCardDef, PendingDecision, PlayerState,
} from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

const WAYWARD_CARDS = [
  'blinking_terror', 'irradiate', 'quantum_maze',
  'feedback_coil', 'fractured_nebula', 'warper',
  'aether_flux', 'netherspawn', 'shunt',
]

function waywardGame(difficulty: 'standard' | 'increased' = 'standard'): GameState {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'wayward_one', difficulty))
  for (const player of game.players) {
    for (const breach of player.breaches) {
      breach.present = true
      breach.opened = true
      breach.damageBonus = 0
      breach.prepSpells = []
      breach.preppedThisTurn = []
      breach.preppedSpellFaceDown = []
      breach.prepSpellPartnerBreach = []
      breach.dualBreachReservation = undefined
    }
  }
  return game
}

function position(game: GameState): string | undefined {
  return game.nemesis.subBoardTokens?.find(token => token.tokenId === 'wayward')?.regionId
}

function setPosition(game: GameState, regionId: string): void {
  const token = game.nemesis.subBoardTokens?.find(candidate => candidate.tokenId === 'wayward')
  assert(token, 'The Wayward One token exists')
  token.regionId = regionId
}

function prep(game: GameState, player: PlayerState, breachIndex: number, cardId: string): number {
  const breach = player.breaches.find(candidate => candidate.index === breachIndex)
  assert(breach, `Breach ${breachIndex} exists`)
  breach.opened = true
  const spellIndex = breach.prepSpells.length
  breach.prepSpells.push(cardId)
  breach.preppedThisTurn ??= []
  breach.preppedThisTurn.push(false)
  breach.preppedSpellFaceDown ??= []
  breach.preppedSpellFaceDown.push(false)
  return spellIndex
}

function addMinion(game: GameState, cardId: string, placedAt: number, lifeTokens: number): void {
  game.nemesis.playArea.push({
    cardId, cardType: 'minion', placedAt, instanceId: `${cardId}:test`, lifeTokens,
  })
}

function persistentEffects(cardId: string): CardEffect[] {
  const definition = getCard(cardId) as NemesisCardDef
  return definition.nemesisEffects?.find(block => block.trigger === 'persistent')?.effects ?? []
}

function powerEffects(cardId: string): CardEffect[] {
  const definition = getCard(cardId) as NemesisCardDef
  return definition.nemesisEffects?.find(block => block.trigger === 'power_resolved')?.effects ?? []
}

function immediateEffects(cardId: string): CardEffect[] {
  const definition = getCard(cardId) as NemesisCardDef
  return definition.nemesisEffects?.find(block => block.trigger === 'immediately')?.effects ?? []
}

function pending(game: GameState): PendingDecision {
  assert(game.pendingDecision, 'A decision is pending')
  return game.pendingDecision
}

function choosePlayer(game: GameState, playerId: string): void {
  const decision = pending(game)
  assert(decision.kind === 'select_player_target', `Expected select_player_target, got ${decision.kind}`)
  const target = decision.targets.find(candidate => candidate.playerId === playerId)
  assert(target, `Player ${playerId} is a valid target`)
  resolvePendingDecision(game, decision.id, { kind: 'select_player_target', target })
}

function chooseOne(game: GameState, optionId: string): void {
  const decision = pending(game)
  assert(decision.kind === 'choose_one', `Expected choose_one, got ${decision.kind}`)
  resolvePendingDecision(game, decision.id, { kind: 'choose_one', optionId })
}

function setMainPhase(game: GameState, playerId: string): void {
  game.currentTurn = playerId
  game.currentPhase = 'main'
}

function testCatalogSetupAndCycleRoute(): void {
  const definition = NEMESES.wayward_one
  assert(definition, 'Wayward One is registered as a Nemesis')
  assertEqual(definition.hp, 60, 'Wayward One has 60 life')
  assertEqual(definition.difficultyLevel, 7, 'Wayward One has difficulty 7')
  assertEqual(definition.wave, 1, 'Wayward One is Wave 1')
  assertEqual(waywardOneRules.id, 'wayward_one', 'The rules module id matches the Nemesis definition')

  const expected = [
    ['blinking_terror', 'minion', 6, 3],
    ['irradiate', 'attack', undefined, undefined],
    ['quantum_maze', 'power', undefined, undefined],
    ['feedback_coil', 'power', undefined, undefined],
    ['fractured_nebula', 'power', undefined, undefined],
    ['warper', 'minion', 9, 4],
    ['aether_flux', 'power', undefined, undefined],
    ['netherspawn', 'minion', 15, 2],
    ['shunt', 'attack', undefined, undefined],
  ] as const
  for (const [id, type, life, alignedPosition] of expected) {
    const card = getCard(id) as NemesisCardDef
    assert(card, `${id} is registered`)
    assert(ALL_NEMESIS_CARDS[id], `${id} is in the Nemesis catalog`)
    assertEqual(card.type, type, `${id} has its printed type`)
    if (life !== undefined) assertEqual(card.life, life, `${id} has its printed life`)
    if (alignedPosition !== undefined) {
      assertEqual(card.alignedPosition, alignedPosition, `${id} has its aligned position`)
    }
  }
  assertEqual((getCard('quantum_maze') as NemesisCardDef).power, 2, 'Quantum Maze is Power 2')
  assertEqual((getCard('feedback_coil') as NemesisCardDef).power, 2, 'Feedback Coil is Power 2')
  assertEqual((getCard('fractured_nebula') as NemesisCardDef).power, 2, 'Fractured Nebula is Power 2')
  assertEqual((getCard('aether_flux') as NemesisCardDef).power, 2, 'Aether Flux is Power 2')

  const deck = definition.deckBuilder!(() => 0.5)
  for (const id of WAYWARD_CARDS) assert(deck.includes(id), `${id} is in the Wayward One deck`)
  assertEqual(deck.length, 24, 'Two-player Wayward One deck has 9 unique cards and 15 basic cards')

  const game = waywardGame()
  assertEqual(position(game), 'p1', 'Setup places the Wayward One token on position I')
  const sequence = ['p2', 'p3', 'p4', 'p1']
  for (const expectedRegion of sequence) {
    resolveEffects(game, game.players[0]!.id, [{ kind: 'advance_sub_board_token', tokenId: 'wayward' }],
      'wayward_one', 0, game.players[0]!.id)
    assertEqual(position(game), expectedRegion, `Shift advances the token to ${expectedRegion}`)
  }
}

function testMisalignedSpellDamageAndIncreasedDifficulty(): void {
  const aligned = waywardGame()
  const alignedPlayer = aligned.players[0]!
  setMainPhase(aligned, alignedPlayer.id)
  prep(aligned, alignedPlayer, 1, 'arcane_nexus')
  const alignedBefore = aligned.nemesis.hp
  castSpell(aligned, alignedPlayer.id, 1, 0)
  assertEqual(aligned.nemesis.hp, alignedBefore - 4, 'An aligned 4-damage spell deals full damage')

  const misaligned = waywardGame()
  const misalignedPlayer = misaligned.players[0]!
  setMainPhase(misaligned, misalignedPlayer.id)
  prep(misaligned, misalignedPlayer, 2, 'arcane_nexus')
  const misalignedBefore = misaligned.nemesis.hp
  castSpell(misaligned, misalignedPlayer.id, 2, 0)
  assertEqual(misaligned.nemesis.hp, misalignedBefore - 2, 'A misaligned 4-damage spell deals half rounded up')

  const increased = waywardGame('increased')
  const increasedPlayer = increased.players[0]!
  setMainPhase(increased, increasedPlayer.id)
  prep(increased, increasedPlayer, 2, 'arcane_nexus')
  const increasedBefore = increased.nemesis.hp
  castSpell(increased, increasedPlayer.id, 2, 0)
  assertEqual(increased.nemesis.hp, increasedBefore - 1, 'On increased difficulty a misaligned spell deals 1 damage')

  const nonSpell = waywardGame()
  const nonSpellPlayer = nonSpell.players[0]!
  const nonSpellBefore = nonSpell.nemesis.hp
  resolveEffects(nonSpell, nonSpellPlayer.id, [
    { kind: 'deal_damage', amount: 4, target: 'nemesis' },
  ], 'arcane_nexus', 0, nonSpellPlayer.id)
  assertEqual(nonSpell.nemesis.hp, nonSpellBefore - 4, 'Non-spell damage is never halved')
}

function testDualBreachSpellAlignmentUsesPartnerBreach(): void {
  const byPending = waywardGame()
  const player = byPending.players[0]!
  setPosition(byPending, 'p4')
  const beforePending = byPending.nemesis.hp
  resolveEffects(byPending, player.id, [
    { kind: 'deal_damage', amount: 4, target: 'nemesis' },
  ], 'arcane_nexus', 0, player.id, false, {
    playerId: player.id, breachIndex: 1, spellIndex: 0, cardId: 'arcane_nexus', discard: false,
    partnerBreachIndex: 4,
  })
  assertEqual(byPending.nemesis.hp, beforePending - 4,
    'A dual-breach spell is aligned through pendingSpellCast.partnerBreachIndex')

  const byBreach = waywardGame()
  const breachPlayer = byBreach.players[0]!
  setPosition(byBreach, 'p4')
  const breach = breachPlayer.breaches.find(candidate => candidate.index === 1)!
  breach.prepSpells.push('arcane_nexus')
  breach.prepSpellPartnerBreach = [4]
  const beforeBreach = byBreach.nemesis.hp
  resolveEffects(byBreach, breachPlayer.id, [
    { kind: 'deal_damage', amount: 4, target: 'nemesis' },
  ], 'arcane_nexus', 0, breachPlayer.id, false, {
    playerId: breachPlayer.id, breachIndex: 1, spellIndex: 0, cardId: 'arcane_nexus', discard: false,
  })
  assertEqual(byBreach.nemesis.hp, beforeBreach - 4,
    'A dual-breach spell falls back to prepSpellPartnerBreach when the pending cast has no partner index')

  const wrongPartner = waywardGame()
  const wrongPlayer = wrongPartner.players[0]!
  setPosition(wrongPartner, 'p3')
  const beforeWrong = wrongPartner.nemesis.hp
  resolveEffects(wrongPartner, wrongPlayer.id, [
    { kind: 'deal_damage', amount: 4, target: 'nemesis' },
  ], 'arcane_nexus', 0, wrongPlayer.id, false, {
    playerId: wrongPlayer.id, breachIndex: 1, spellIndex: 0, cardId: 'arcane_nexus', discard: false,
    partnerBreachIndex: 4,
  })
  assertEqual(wrongPartner.nemesis.hp, beforeWrong - 2,
    'A dual-breach spell is still misaligned when neither Breach matches the current position')
}

function testMinionAlignmentAndWarperTargetConstraint(): void {
  const misaligned = waywardGame()
  const misPlayer = misaligned.players[0]!
  addMinion(misaligned, 'blinking_terror', 501, 6)
  setMainPhase(misaligned, misPlayer.id)
  prep(misaligned, misPlayer, 1, 'arcane_nexus')
  castSpell(misaligned, misPlayer.id, 1, 0)
  let decision = pending(misaligned)
  assert(decision.kind === 'select_damage_target', 'Casting at a Minion asks for a target')
  const misMinion = decision.targets.find(target => target.kind === 'minion' && target.cardId === 'blinking_terror')
  assert(misMinion, 'Blinking Terror is a legal target')
  resolvePendingDecision(misaligned, decision.id, { kind: 'select_damage_target', target: misMinion })
  assertEqual(misaligned.nemesis.playArea.find(card => card.cardId === 'blinking_terror')?.lifeTokens, 4,
    'A spell on a Breach not matching III deals half rounded up to Blinking Terror')

  const aligned = waywardGame()
  const alignedPlayer = aligned.players[0]!
  addMinion(aligned, 'blinking_terror', 502, 6)
  setMainPhase(aligned, alignedPlayer.id)
  prep(aligned, alignedPlayer, 3, 'arcane_nexus')
  castSpell(aligned, alignedPlayer.id, 3, 0)
  decision = pending(aligned)
  assert(decision.kind === 'select_damage_target', 'Casting at a Minion asks for a target')
  const alignedMinion = decision.targets.find(target => target.kind === 'minion' && target.cardId === 'blinking_terror')
  assert(alignedMinion, 'Blinking Terror is a legal target')
  resolvePendingDecision(aligned, decision.id, { kind: 'select_damage_target', target: alignedMinion })
  assertEqual(aligned.nemesis.playArea.find(card => card.cardId === 'blinking_terror')?.lifeTokens, 2,
    'Blinking Terror is aligned to Breach III regardless of the Nemesis position')

  const unpositioned = waywardGame()
  const unpreppedPlayer = unpositioned.players[0]!
  addMinion(unpositioned, 'needlemaw', 503, 11)
  setMainPhase(unpositioned, unpreppedPlayer.id)
  prep(unpositioned, unpreppedPlayer, 2, 'arcane_nexus')
  castSpell(unpositioned, unpreppedPlayer.id, 2, 0)
  decision = pending(unpositioned)
  assert(decision.kind === 'select_damage_target', 'Casting at a Minion asks for a target')
  const needlemaw = decision.targets.find(target => target.kind === 'minion' && target.cardId === 'needlemaw')
  assert(needlemaw, 'Needlemaw is a legal target')
  resolvePendingDecision(unpositioned, decision.id, { kind: 'select_damage_target', target: needlemaw })
  assertEqual(unpositioned.nemesis.playArea.find(card => card.cardId === 'needlemaw')?.lifeTokens, 7,
    'All spells are aligned to Minions that have no position')

  const netherspawnAligned = waywardGame()
  const netherPlayer = netherspawnAligned.players[0]!
  addMinion(netherspawnAligned, 'netherspawn', 504, 15)
  setMainPhase(netherspawnAligned, netherPlayer.id)
  prep(netherspawnAligned, netherPlayer, 2, 'arcane_nexus')
  castSpell(netherspawnAligned, netherPlayer.id, 2, 0)
  decision = pending(netherspawnAligned)
  assert(decision.kind === 'select_damage_target', 'Casting at a Minion asks for a target')
  const netherTarget = decision.targets.find(target => target.kind === 'minion' && target.cardId === 'netherspawn')
  assert(netherTarget, 'Netherspawn is a legal target')
  resolvePendingDecision(netherspawnAligned, decision.id, { kind: 'select_damage_target', target: netherTarget })
  assertEqual(netherspawnAligned.nemesis.playArea.find(card => card.cardId === 'netherspawn')?.lifeTokens, 11,
    'Netherspawn is aligned to Breach II')

  const warper = waywardGame()
  const warperPlayer = warper.players[0]!
  addMinion(warper, 'warper', 505, 9)
  addMinion(warper, 'needlemaw', 506, 11)
  setMainPhase(warper, warperPlayer.id)
  prep(warper, warperPlayer, 1, 'arcane_nexus')
  const warperBefore = warper.nemesis.hp
  castSpell(warper, warperPlayer.id, 1, 0)
  assertEqual(warper.pendingDecision, null, 'Warper leaves only itself as a legal single damage target')
  assertEqual(warper.nemesis.playArea.find(card => card.cardId === 'warper')?.lifeTokens, 7,
    'Single-target spell damage is forced onto Warper and is halved because it is misaligned with Breach IV')
  assertEqual(warper.nemesis.hp, warperBefore, 'The Nemesis is not a legal single damage target while Warper is in play')
  assertEqual(warper.nemesis.playArea.find(card => card.cardId === 'needlemaw')?.lifeTokens, 11,
    'Other Minions are not legal single targets while Warper is in play')
  const targets = getDamageTargets(warper, 'nemesis_or_minion', 'arcane_nexus')
  assertEqual(targets.length, 1, 'The damage target list is replaced with Warper')
  assertEqual(targets[0]?.kind === 'minion' ? targets[0].cardId : '', 'warper', 'Warper is the only listed target')

  const forced = waywardGame()
  const forcedPlayer = forced.players[0]!
  addMinion(forced, 'warper', 507, 9)
  const forcedBefore = forced.nemesis.hp
  resolveEffects(forced, forcedPlayer.id, [{ kind: 'deal_damage', amount: 5, target: 'nemesis' }], 'shunt', 0, forcedPlayer.id)
  assertEqual(forced.nemesis.hp, forcedBefore, 'Damage aimed at the Nemesis is redirected to Warper')
  assertEqual(forced.nemesis.playArea.find(card => card.cardId === 'warper')?.lifeTokens, 4,
    'Warper receives non-spell damage aimed at the Nemesis')
}

function testWarperDividedDamageMinimumAllocation(): void {
  const game = waywardGame()
  const player = game.players[0]!
  addMinion(game, 'warper', 601, 9)
  addMinion(game, 'needlemaw', 602, 11)
  resolveEffects(game, player.id, [
    { kind: 'deal_damage_divided', amount: 5, target: 'nemesis_or_minion' },
  ], 'arcane_nexus', 0, player.id)
  const decision = pending(game)
  assert(decision.kind === 'allocate_divided_damage', 'Divided damage opens the allocation decision')
  const warperTarget = decision.targets.find(target => target.kind === 'minion' && target.cardId === 'warper')
  const otherTarget = decision.targets.find(target => target.kind === 'minion' && target.cardId === 'needlemaw')
  assert(warperTarget && otherTarget, 'Warper and Needlemaw are both legal divided-damage targets')
  const allocation = game.pendingEffect!.dividedDamageAllocation!
  assert((allocation.amounts[warperTarget.id] ?? 0) >= 1,
    'Automatic allocation reserves at least 1 damage for Warper')

  while ((allocation.amounts[warperTarget.id] ?? 0) > 0) {
    resolvePendingDecision(game, decision.id, {
      kind: 'allocate_divided_damage', action: 'remove', targetId: warperTarget.id,
    })
  }
  for (let index = 0; index < 5; index++) {
    resolvePendingDecision(game, decision.id, {
      kind: 'allocate_divided_damage', action: 'add', targetId: otherTarget.id,
    })
  }
  const rejected = resolvePendingDecision(game, decision.id, {
    kind: 'allocate_divided_damage', action: 'confirm',
  })
  assert(rejected.some(message => message.includes('at least 1 damage')),
    'Confirmation is rejected without at least 1 point on Warper')
  assert(game.pendingDecision?.kind === 'allocate_divided_damage', 'The allocation stays open after rejection')

  resolvePendingDecision(game, decision.id, {
    kind: 'allocate_divided_damage', action: 'remove', targetId: otherTarget.id,
  })
  resolvePendingDecision(game, decision.id, {
    kind: 'allocate_divided_damage', action: 'add', targetId: warperTarget.id,
  })
  const beforeNemesis = game.nemesis.hp
  resolvePendingDecision(game, decision.id, {
    kind: 'allocate_divided_damage', action: 'confirm',
  })
  assertEqual(game.nemesis.playArea.find(card => card.cardId === 'warper')?.lifeTokens, 8,
    'The confirmed allocation deals the required 1 damage to Warper')
  assertEqual(game.nemesis.playArea.find(card => card.cardId === 'needlemaw')?.lifeTokens, 7,
    'The remaining 4 damage is dealt to the other Minion')
  assertEqual(game.nemesis.hp, beforeNemesis, 'No damage is assigned to the Nemesis')

  const kill = waywardGame()
  const killer = kill.players[0]!
  addMinion(kill, 'warper', 603, 9)
  addMinion(kill, 'needlemaw', 604, 11)
  resolveEffects(kill, killer.id, [{ kind: 'deal_damage', amount: 9, target: 'minion' }], 'shunt', 0, killer.id)
  assert(!kill.nemesis.playArea.some(card => card.cardId === 'warper'), 'Warper is defeated by 9 damage')
  const afterDeathTargets = getDamageTargets(kill, 'nemesis_or_minion', 'arcane_nexus')
  assert(afterDeathTargets.some(target => target.kind === 'nemesis'), 'After Warper dies the Nemesis is a legal target again')
  assert(afterDeathTargets.some(target => target.kind === 'minion' && target.cardId === 'needlemaw'),
    'After Warper dies other Minions are legal targets again')
}

function testNetherspawnPreventionAndBreachDestruction(): void {
  const game = waywardGame()
  const [first, second] = game.players
  assert(first && second, 'Two players exist')
  addMinion(game, 'netherspawn', 701, 15)
  const nemesisBefore = game.nemesis.hp
  resolveEffects(game, first.id, [{ kind: 'deal_damage', amount: 6, target: 'nemesis' }], 'arcane_nexus', 0, first.id)
  assertEqual(game.nemesis.hp, nemesisBefore, 'Netherspawn prevents all damage to Wayward One')

  const beforeGravehold = game.gravehold.hp
  const effects = persistentEffects('netherspawn')
  assertEqual(effects[0]?.kind, 'destroy_breach_of_any_player', 'Netherspawn persistent destroys a Breach')
  resolveEffects(game, first.id, effects, 'netherspawn', 0, first.id)
  let decision = pending(game)
  assert(decision.kind === 'select_player_target', 'The players choose which Mage destroys a Breach')
  const secondTarget = decision.targets.find(target => target.playerId === second.id)
  assert(secondTarget, 'The second Mage can be chosen')
  resolvePendingDecision(game, decision.id, { kind: 'select_player_target', target: secondTarget })
  decision = pending(game)
  assert(decision.kind === 'select_breach', 'The chosen Mage chooses which Breach to destroy')
  const choice = decision.candidates.find(candidate => candidate.breachIndex === 3)
  assert(choice, 'Breach III is a candidate')
  resolvePendingDecision(game, decision.id, { kind: 'select_breach', choice })
  assertEqual(second.breaches.find(breach => breach.index === 3)?.present, false,
    'The chosen Breach is destroyed')
  assertEqual(game.gravehold.hp, beforeGravehold - 4, 'Gravehold suffers 4 damage after the Breach is destroyed')

  const dead = waywardGame()
  const deadPlayer = dead.players[0]!
  addMinion(dead, 'netherspawn', 702, 15)
  const beforeKill = dead.nemesis.hp
  resolveEffects(dead, deadPlayer.id, [{ kind: 'deal_damage', amount: 15, target: 'minion' }], 'shunt', 0, deadPlayer.id)
  assert(!dead.nemesis.playArea.some(card => card.cardId === 'netherspawn'), 'Netherspawn is defeated by 15 damage')
  resolveEffects(dead, deadPlayer.id, [{ kind: 'deal_damage', amount: 3, target: 'nemesis' }], 'shunt', 0, deadPlayer.id)
  assertEqual(dead.nemesis.hp, beforeKill - 3, 'Defeating Netherspawn removes the damage prevention')

  const noBreach = waywardGame()
  for (const player of noBreach.players) {
    for (const breach of player.breaches) breach.indestructible = true
  }
  addMinion(noBreach, 'netherspawn', 703, 15)
  const graveholdBefore = noBreach.gravehold.hp
  resolveEffects(noBreach, noBreach.players[0]!.id, effects, 'netherspawn', 0, noBreach.players[0]!.id)
  assertEqual(noBreach.pendingDecision, null, 'No Breach choice is offered when none can be destroyed')
  assertEqual(noBreach.gravehold.hp, graveholdBefore - 4, 'Gravehold still suffers 4 damage')
}

function testBlinkingTerrorPersistent(): void {
  const game = waywardGame()
  const [first, second] = game.players
  assert(first && second, 'Two players exist')
  first.charge = 2
  second.charge = 0
  resolveEffects(game, first.id, persistentEffects('blinking_terror'), 'blinking_terror', 0, first.id)
  assertEqual(pending(game).kind, 'choose_one', 'Blinking Terror offers the charge or damage choice')
  chooseOne(game, 'lose_charge')
  assertEqual(first.charge, 1, 'Any player loses 1 charge')
  assertEqual(second.hp, second.maxHp, 'No damage is dealt when charge is lost')

  const noCharge = waywardGame()
  const [ncFirst, ncSecond] = noCharge.players
  assert(ncFirst && ncSecond, 'Two players exist')
  ncFirst.charge = 0
  ncSecond.charge = 0
  resolveEffects(noCharge, ncFirst.id, persistentEffects('blinking_terror'), 'blinking_terror', 0, ncFirst.id)
  const damageDecision = pending(noCharge)
  assert(damageDecision.kind === 'select_player_target',
    'With no charge available the life-loss option auto-resolves into a player choice')
  choosePlayer(noCharge, ncSecond.id)
  assertEqual(ncSecond.hp, ncSecond.maxHp - 2, 'The chosen player suffers 2 damage')
}

function testIrradiateDiscardsOnlyMisalignedSpell(): void {
  const game = waywardGame()
  const player = game.players[0]!
  prep(game, player, 1, 'arcane_nexus')
  prep(game, player, 2, 'spark')
  const beforeHp = player.hp
  resolveEffects(game, player.id, immediateEffects('irradiate'), 'irradiate', 0, player.id)
  choosePlayer(game, player.id)
  assertEqual(player.hp, beforeHp - 2, 'Irradiate deals 2 damage to a chosen player')
  const breach1 = player.breaches.find(breach => breach.index === 1)!
  const breach2 = player.breaches.find(breach => breach.index === 2)!
  assertEqual(breach1.prepSpells[0], 'arcane_nexus', 'The aligned spell is not discarded')
  assertEqual(breach2.prepSpells.length, 0, 'The misaligned prepped spell is discarded')
}

function testQuantumMazeOnlyTargetsAlignedSpellOwners(): void {
  const game = waywardGame()
  const [first, second] = game.players
  assert(first && second, 'Two players exist')
  prep(game, first, 1, 'spark')
  prep(game, second, 2, 'spark')
  const firstHp = first.hp
  const secondHp = second.hp
  resolveEffects(game, first.id, powerEffects('quantum_maze'), 'quantum_maze', 0, first.id)
  assertEqual(first.hp, firstHp - 5, 'A player with an aligned spell suffers 5 damage')
  assertEqual(second.hp, secondHp, 'A player with only a misaligned spell is not targeted')

  const none = waywardGame()
  const [noneFirst, noneSecond] = none.players
  assert(noneFirst && noneSecond, 'Two players exist')
  prep(none, noneFirst, 2, 'spark')
  prep(none, noneSecond, 3, 'spark')
  const beforeFirst = noneFirst.hp
  const beforeSecond = noneSecond.hp
  resolveEffects(none, noneFirst.id, powerEffects('quantum_maze'), 'quantum_maze', 0, noneFirst.id)
  assertEqual(none.pendingDecision, null, 'No choice is made when nobody has an aligned spell')
  assertEqual(noneFirst.hp, beforeFirst, 'No player is damaged without an aligned spell')
  assertEqual(noneSecond.hp, beforeSecond, 'No player is damaged without an aligned spell')
}

function testFeedbackCoilTargetsMostMisalignedAndDiscards(): void {
  const game = waywardGame()
  const [first, second] = game.players
  assert(first && second, 'Two players exist')
  prep(game, first, 2, 'spark')
  prep(game, first, 3, 'spark')
  prep(game, second, 2, 'spark')
  first.hand = ['spark', 'spark']
  const firstHp = first.hp
  const secondHp = second.hp
  resolveEffects(game, first.id, powerEffects('feedback_coil'), 'feedback_coil', 0, first.id)
  assertEqual(first.hp, firstHp - 3, 'The player with the most misaligned spells suffers 3 damage')
  assertEqual(second.hp, secondHp, 'Other players are not damaged')
  while (game.pendingDecision) {
    const decision = game.pendingDecision
    if (decision.kind === 'await_card_motions') {
      resolvePendingDecision(game, decision.id, { kind: 'await_card_motions', accepted: true })
    } else {
      assert(decision.kind === 'select_cards', `Unexpected decision ${decision.kind}`)
      resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices: [decision.candidates[0]!] })
    }
  }
  assertEqual(first.hand.length, 0, 'The damaged player discards two cards')
  assertEqual(first.discard.filter(cardId => cardId === 'spark').length, 2, 'Two Sparks were discarded')
}

function testFracturedNebulaShiftsAndReducesDamageWithAlignedSpells(): void {
  const full = waywardGame()
  const fullFirst = full.players[0]!
  prep(full, fullFirst, 1, 'arcane_nexus')
  const beforeFull = full.gravehold.hp
  resolveEffects(full, fullFirst.id, powerEffects('fractured_nebula'), 'fractured_nebula', 0, fullFirst.id)
  assertEqual(position(full), 'p4', 'Fractured Nebula shifts Wayward One to IV')
  assertEqual(full.pendingDecision, null, 'No choice is offered with no aligned spells after the shift to IV')
  assertEqual(full.gravehold.hp, beforeFull - 8, 'With no aligned spells Gravehold suffers the full 8 damage')

  const partial = waywardGame()
  const partialFirst = partial.players[0]!
  prep(partial, partialFirst, 4, 'arcane_nexus')
  prep(partial, partialFirst, 2, 'flare')
  const beforePartial = partial.gravehold.hp
  resolveEffects(partial, partialFirst.id, powerEffects('fractured_nebula'), 'fractured_nebula', 0, partialFirst.id)
  assertEqual(position(partial), 'p4', 'Wayward One is at IV after the shift')
  const partialDecision = pending(partial)
  assert(partialDecision.kind === 'select_prepped_spells', 'Fractured Nebula offers aligned spells to discard')
  assertEqual(partialDecision.candidates.length, 1, 'Only the Breach IV spell is aligned after the shift to IV')
  assertEqual(partialDecision.candidates[0]?.cardId, 'arcane_nexus', 'The Breach IV spell is the candidate')
  resolvePendingDecision(partial, partialDecision.id, {
    kind: 'select_prepped_spells', choices: [partialDecision.candidates[0]!],
  })
  assertEqual(partial.gravehold.hp, beforePartial - 4, 'Discarding one aligned spell prevents 4 of the 8 damage')
  assertEqual(partialFirst.breaches.find(breach => breach.index === 4)?.prepSpells.length, 0,
    'The aligned spell is discarded')

  const both = waywardGame()
  const [bothFirst, bothSecond] = both.players
  assert(bothFirst && bothSecond, 'Two players exist')
  prep(both, bothFirst, 4, 'arcane_nexus')
  prep(both, bothSecond, 4, 'arcane_nexus')
  const beforeBoth = both.gravehold.hp
  resolveEffects(both, bothFirst.id, powerEffects('fractured_nebula'), 'fractured_nebula', 0, bothFirst.id)
  const bothDecision = pending(both)
  assert(bothDecision.kind === 'select_prepped_spells', 'Fractured Nebula offers both aligned spells collectively')
  assertEqual(bothDecision.candidates.length, 2, 'Aligned spells from every player are offered')
  resolvePendingDecision(both, bothDecision.id, {
    kind: 'select_prepped_spells', choices: bothDecision.candidates,
  })
  assertEqual(both.gravehold.hp, beforeBoth, 'Discarding two aligned spells prevents all 8 damage')
}

function testAetherFluxOffersEveryPlayerWithTwoMisalignedSpells(): void {
  const game = waywardGame()
  const [first, second] = game.players
  assert(first && second, 'Two players exist')
  prep(game, first, 2, 'spark')
  prep(game, first, 3, 'spark')
  prep(game, first, 4, 'spark')
  prep(game, second, 2, 'spark')
  prep(game, second, 2, 'spark')
  resolveEffects(game, first.id, powerEffects('aether_flux'), 'aether_flux', 0, first.id)
  const decision = pending(game)
  assert(decision.kind === 'select_player_target', 'Aether Flux asks which qualifying player suffers 7 damage')
  assertEqual(decision.targets.length, 2, 'Every player with two or more misaligned spells is offered, not only the maximum')
  choosePlayer(game, second.id)
  assertEqual(second.hp, second.maxHp - 7, 'The chosen qualifying player suffers 7 damage')
  assertEqual(first.hp, first.maxHp, 'The other qualifying player is not damaged')

  const single = waywardGame()
  const [singleFirst, singleSecond] = single.players
  assert(singleFirst && singleSecond, 'Two players exist')
  prep(single, singleFirst, 2, 'spark')
  prep(single, singleFirst, 3, 'spark')
  prep(single, singleSecond, 2, 'spark')
  resolveEffects(single, singleFirst.id, powerEffects('aether_flux'), 'aether_flux', 0, singleFirst.id)
  assertEqual(single.pendingDecision, null, 'A sole qualifying player is damaged without a choice')
  assertEqual(singleFirst.hp, singleFirst.maxHp - 7, 'The sole qualifying player suffers 7 damage')
  assertEqual(singleSecond.hp, singleSecond.maxHp, 'A player with one misaligned spell is not damaged')

  const none = waywardGame()
  const noneFirst = none.players[0]!
  prep(none, noneFirst, 2, 'spark')
  resolveEffects(none, noneFirst.id, powerEffects('aether_flux'), 'aether_flux', 0, noneFirst.id)
  assertEqual(none.pendingDecision, null, 'No effect resolves when nobody has two misaligned spells')
  assertEqual(noneFirst.hp, noneFirst.maxHp, 'No damage is dealt without two misaligned spells')
}

function testShuntDestroysAllPreppedSpellsOfChosenPlayer(): void {
  const damageGame = waywardGame()
  const [dFirst, dSecond] = damageGame.players
  assert(dFirst && dSecond, 'Two players exist')
  resolveEffects(damageGame, dFirst.id, immediateEffects('shunt'), 'shunt', 0, dFirst.id)
  assertEqual(pending(damageGame).kind, 'select_player_target',
    'With no prepped spells the damage mode auto-resolves into a player choice')
  choosePlayer(damageGame, dSecond.id)
  assertEqual(dSecond.hp, dSecond.maxHp - 5, 'The chosen player suffers 5 damage')

  const game = waywardGame()
  const [first, second] = game.players
  assert(first && second, 'Two players exist')
  prep(game, first, 1, 'spark')
  prep(game, first, 2, 'flare')
  prep(game, second, 1, 'spark')
  const secondBreachSpells = [...second.breaches.find(breach => breach.index === 1)!.prepSpells]
  resolveEffects(game, first.id, immediateEffects('shunt'), 'shunt', 0, first.id)
  chooseOne(game, 'destroy_spells')
  assertEqual(game.pendingDecision, null, 'A unique most-prepped player destroys all spells without another choice')
  assertEqual(first.breaches.find(breach => breach.index === 1)!.prepSpells.length, 0, 'Breach I spells are destroyed')
  assertEqual(first.breaches.find(breach => breach.index === 2)!.prepSpells.length, 0, 'Breach II spells are destroyed')
  assertEqual(first.destroyedCards.filter(cardId => cardId === 'spark' || cardId === 'flare').length, 2,
    'The destroyed spells are recorded as destroyed rather than discarded')
  assertEqual(first.discard.length, 0, 'Destroyed spells are not placed in the discard pile')
  assertEqual(second.breaches.find(breach => breach.index === 1)!.prepSpells.join(','), secondBreachSpells.join(','),
    'The other player keeps their prepped spells')

  const tie = waywardGame()
  const [tFirst, tSecond] = tie.players
  assert(tFirst && tSecond, 'Two players exist')
  prep(tie, tFirst, 1, 'spark')
  prep(tie, tSecond, 1, 'spark')
  resolveEffects(tie, tFirst.id, immediateEffects('shunt'), 'shunt', 0, tFirst.id)
  chooseOne(tie, 'destroy_spells')
  const tieDecision = pending(tie)
  assert(tieDecision.kind === 'select_player_target', 'Tied most-prepped players are chosen by the players')
  choosePlayer(tie, tFirst.id)
  assertEqual(tie.pendingDecision, null, 'The tied choosing resolves completely')
  assertEqual(tFirst.breaches.find(breach => breach.index === 1)!.prepSpells.length, 0,
    'The chosen tied player destroys all prepped spells')
  assertEqual(tSecond.breaches.find(breach => breach.index === 1)!.prepSpells.length, 1,
    'The other tied player keeps their prepped spell')
}

function testWaywardUnleashShiftsThenChooses(): void {
  const gravehold = waywardGame()
  const ghPlayer = gravehold.players[0]!
  const beforeGh = gravehold.gravehold.hp
  resolveEffects(gravehold, ghPlayer.id, [{ kind: 'unleash', amount: 1 }], 'wayward_one', 0, ghPlayer.id)
  assertEqual(position(gravehold), 'p2', 'Unleash shifts the position first')
  assertEqual(gravehold.pendingDecision, null, 'With no aligned spell the Gravehold option resolves automatically')
  assertEqual(gravehold.gravehold.hp, beforeGh - 3, 'Gravehold suffers 3 damage')

  const discard = waywardGame()
  const discardPlayer = discard.players[0]!
  prep(discard, discardPlayer, 2, 'spark')
  const beforeDiscardGh = discard.gravehold.hp
  resolveEffects(discard, discardPlayer.id, [{ kind: 'unleash', amount: 1 }], 'wayward_one', 0, discardPlayer.id)
  assertEqual(position(discard), 'p2', 'The token moves to II before the choice')
  const decision = pending(discard)
  assert(decision.kind === 'choose_one', 'The players choose between discarding an aligned spell and Gravehold damage')
  chooseOne(discard, 'discard_aligned')
  assertEqual(discardPlayer.breaches.find(breach => breach.index === 2)!.prepSpells.length, 0,
    'The aligned spell on Breach II is discarded after the shift')
  assertEqual(discard.gravehold.hp, beforeDiscardGh, 'Gravehold takes no damage when a spell is discarded')

  const keep = waywardGame()
  const keepPlayer = keep.players[0]!
  prep(keep, keepPlayer, 2, 'spark')
  const beforeKeepGh = keep.gravehold.hp
  resolveEffects(keep, keepPlayer.id, [{ kind: 'unleash', amount: 1 }], 'wayward_one', 0, keepPlayer.id)
  chooseOne(keep, 'gravehold')
  assertEqual(keep.gravehold.hp, beforeKeepGh - 3, 'Choosing the Gravehold option deals 3 damage')
  assertEqual(keepPlayer.breaches.find(breach => breach.index === 2)!.prepSpells.length, 1,
    'The aligned spell is kept when the Gravehold option is chosen')
}

function testMisalignedSpellCountConditionCountsPreppedSpellsOnly(): void {
  const game = waywardGame()
  const player = game.players[0]!
  prep(game, player, 2, 'spark')
  prep(game, player, 2, 'flare')
  prep(game, player, 1, 'arcane_nexus')
  assertEqual(getPreppedSpellChoices(game).filter(choice => choice.playerId === player.id).length, 3,
    'Three spells are prepped')
  assertEqual(waywardOneRules.misalignedPreppedSpellCount!(game, player.id), 2,
    'Only spells not in the current position Breach are misaligned')
  setPosition(game, 'p2')
  assertEqual(waywardOneRules.misalignedPreppedSpellCount!(game, player.id), 1,
    'Changing position changes which prepped spells are aligned')
}

testCatalogSetupAndCycleRoute()
testMisalignedSpellDamageAndIncreasedDifficulty()
testDualBreachSpellAlignmentUsesPartnerBreach()
testMinionAlignmentAndWarperTargetConstraint()
testWarperDividedDamageMinimumAllocation()
testNetherspawnPreventionAndBreachDestruction()
testBlinkingTerrorPersistent()
testIrradiateDiscardsOnlyMisalignedSpell()
testQuantumMazeOnlyTargetsAlignedSpellOwners()
testFeedbackCoilTargetsMostMisalignedAndDiscards()
testFracturedNebulaShiftsAndReducesDamageWithAlignedSpells()
testAetherFluxOffersEveryPlayerWithTwoMisalignedSpells()
testShuntDestroysAllPreppedSpellsOfChosenPlayer()
testWaywardUnleashShiftsThenChooses()
testMisalignedSpellCountConditionCountsPreppedSpellsOnly()

console.log('Wayward One tests passed')
