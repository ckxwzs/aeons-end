import { getCard, MAGES, MAGE_UNIQUE_CARDS } from '../data'
import {
  activateAbility, activatePreppedSpellAction, castSpell, createGame, getPreppedCardActions,
  getSpellBreachTargets, playCard, resolveEffects, resolvePendingDecision, sufferPlayerDamage,
} from '../engine'
import type { GameState, PlayerState } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function freshGame(first: string, second = 'jian'): GameState {
  const game = createGame(first, second)
  game.currentTurn = game.players[0]!.id
  game.currentPhase = 'main'
  return game
}

function prepCard(game: GameState, player: PlayerState, breachIndex: number, cardId: string): void {
  const breach = player.breaches.find(candidate => candidate.index === breachIndex)
  assert(breach && breach.present !== false, `Breach ${breachIndex} is present`)
  breach.opened = true
  breach.prepSpells.push(cardId)
  breach.preppedThisTurn ??= []
  breach.preppedThisTurn.push(false)
  breach.preppedSpellFaceDown ??= []
  breach.preppedSpellFaceDown.push(false)
  breach.preppedSpellInstanceIds ??= []
  breach.preppedSpellInstanceIds.push(`test:${player.id}:${breachIndex}:${cardId}`)
}

function addMinion(game: GameState, cardId: string, placedAt: number, life: number): void {
  game.nemesis.playArea.push({
    cardId, cardType: 'minion', placedAt, lifeTokens: life, instanceId: `${cardId}:${placedAt}`,
  })
}

function resolveOptional(game: GameState, accepted: boolean): void {
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Expected a choose-optional decision')
  resolvePendingDecision(game, decision.id, { kind: 'choose_optional', accepted })
}

function resolveChoice(game: GameState, optionId: string): void {
  const decision = game.pendingDecision
  assert(decision?.kind === 'choose_one', 'Expected a choose-one decision')
  resolvePendingDecision(game, decision.id, { kind: 'choose_one', optionId })
}

function testCatalogAndMageSetup(): void {
  const starters: Array<[string, string, string]> = [
    ['cinder', 'spell', 'Nym'],
    ['obsidian_shard', 'gem', 'Reeve'],
    ['eternal_ember', 'spell', "Z'hana"],
    ['immolate', 'spell', 'Malastar'],
  ]
  for (const [id, type] of starters) {
    const card = getCard(id)
    assert(card, `${id} is registered`)
    assertEqual(card.type, type, `${id} type`)
    assertEqual(card.cost, 0, `${id} costs 0`)
    assert((card.effects?.length ?? 0) > 0, `${id} has typed effects`)
  }
  assertEqual(getCard('cinder').name, 'Cinder', 'Cinder name')
  assertEqual(getCard('obsidian_shard').name, 'Obsidian Shard', 'Obsidian Shard name')
  assertEqual(getCard('eternal_ember').name, 'Eternal Ember', 'Eternal Ember name')
  assertEqual(getCard('immolate').name, 'Immolate', 'Immolate name')

  assertEqual(MAGES.nym?.abilityName, 'Terminus Barrier', 'Nym ability registered')
  assertEqual(MAGES.reeve?.abilityName, 'Quelling Blade', 'Reeve ability registered')
  assertEqual(MAGES.zhana?.abilityName, 'Sanctum Glyph', "Z'hana ability registered")
  assertEqual(MAGES.malastar?.abilityName, 'Gift of Aether', 'Malastar ability registered')
  assertEqual(MAGES.nym?.chargeThreshold, 5, 'Nym charge threshold')
  assertEqual(MAGES.reeve?.chargeThreshold, 4, 'Reeve charge threshold')
  assertEqual(MAGES.zhana?.chargeThreshold, 5, "Z'hana charge threshold")
  assertEqual(MAGES.malastar?.chargeThreshold, 6, 'Malastar charge threshold')
  assertEqual(MAGE_UNIQUE_CARDS.nym?.[0], 'cinder', 'Nym unique starter mapping')
  assertEqual(MAGE_UNIQUE_CARDS.reeve?.[0], 'obsidian_shard', 'Reeve unique starter mapping')
  assertEqual(MAGE_UNIQUE_CARDS.zhana?.[0], 'eternal_ember', "Z'hana unique starter mapping")
  assertEqual(MAGE_UNIQUE_CARDS.malastar?.[0], 'immolate', 'Malastar unique starter mapping')

  const nym = freshGame('nym').players[0]!
  assertEqual(nym.hand.join(','), 'cinder,crystal,crystal,crystal,crystal', 'Nym starting hand')
  assertEqual(nym.deck.join(','), 'crystal,crystal,crystal,spark,spark', 'Nym starting deck')
  const nymBreaches = freshGame('nym').players[0]!.breaches
  assertEqual(nymBreaches.map(b => `${b.present === false ? 'x' : b.opened ? 'o' : b.startingDirection ?? b.focusDirection}`).join(','),
    'o,east,south,south', 'Nym Breach setup')

  const reeve = freshGame('reeve').players[0]!
  assertEqual(reeve.hand.join(','), 'obsidian_shard,crystal,crystal,spark,spark', 'Reeve starting hand')
  assertEqual(reeve.deck.join(','), 'crystal,crystal,crystal,spark,spark', 'Reeve starting deck')
  const reeveBreaches = freshGame('reeve').players[0]!.breaches
  assertEqual(reeveBreaches.map(b => `${b.present === false ? 'x' : b.opened ? 'o' : b.startingDirection ?? b.focusDirection}`).join(','),
    'o,west,south,west', 'Reeve Breach setup')

  const zhana = freshGame('zhana').players[0]!
  assertEqual(zhana.hand.join(','), 'eternal_ember,crystal,crystal,crystal,crystal', "Z'hana starting hand")
  assertEqual(zhana.deck.join(','), 'crystal,crystal,crystal,crystal,spark', "Z'hana starting deck")
  const zhanaBreaches = freshGame('zhana').players[0]!.breaches
  assertEqual(zhanaBreaches.map(b => `${b.present === false ? 'x' : b.opened ? 'o' : b.startingDirection ?? b.focusDirection}`).join(','),
    'x,east,south,north', "Z'hana Breach setup")

  const malastar = freshGame('malastar').players[0]!
  assertEqual(malastar.hand.join(','), 'immolate,crystal,crystal,crystal,crystal', 'Malastar starting hand')
  assertEqual(malastar.deck.join(','), 'crystal,crystal,crystal,crystal,crystal', 'Malastar starting deck')
  const malastarBreaches = freshGame('malastar').players[0]!.breaches
  assertEqual(malastarBreaches.map(b => `${b.present === false ? 'x' : b.opened ? 'o' : b.startingDirection ?? b.focusDirection}`).join(','),
    'x,east,north,south', 'Malastar Breach setup')
}

function testNymAbility(): void {
  const attackGame = freshGame('nym')
  const nym = attackGame.players[0]!
  nym.charge = nym.chargeThreshold
  attackGame.nemesis.deck = ['skewer', 'agony_field', 'awaken']
  attackGame.nemesis.deckInstanceIds = undefined
  attackGame.nemesis.discard = []
  attackGame.nemesis.discardInstanceIds = undefined
  activateAbility(attackGame, nym.id)
  assertEqual(attackGame.nemesis.discard.slice(0, 2).sort().join(','), 'agony_field,skewer',
    'Nym discards an additional card when the top card is an attack')
  assertEqual(attackGame.nemesis.deck.join(','), 'awaken', 'Nym leaves the rest of the deck intact')
  assertEqual(nym.charge, 0, 'Nym spends her charge')

  const powerGame = freshGame('nym')
  const powerNym = powerGame.players[0]!
  powerNym.charge = powerNym.chargeThreshold
  powerGame.nemesis.deck = ['agony_field', 'skewer']
  powerGame.nemesis.deckInstanceIds = undefined
  powerGame.nemesis.discard = []
  powerGame.nemesis.discardInstanceIds = undefined
  activateAbility(powerGame, powerNym.id)
  assertEqual(powerGame.nemesis.discard.join(','), 'agony_field', 'Nym discards only one non-attack card')
  assertEqual(powerGame.nemesis.deck.join(','), 'skewer', 'Nym does not discard an extra card for a non-attack')
}

function testReeveAbility(): void {
  const game = freshGame('reeve')
  const reeve = game.players[0]!
  reeve.charge = reeve.chargeThreshold
  addMinion(game, 'provoker', 1, 10)
  addMinion(game, 'provoker', 2, 10)
  activateAbility(game, reeve.id)
  const decision = game.pendingDecision
  assert(decision?.kind === 'select_damage_target', 'Quelling Blade asks for the first minion')
  resolvePendingDecision(game, decision.id, { kind: 'select_damage_target', target: decision.targets[0]! })
  assertEqual(game.nemesis.playArea.find(card => card.placedAt === 1)?.lifeTokens, 5, 'First minion takes 5 damage')
  assertEqual(game.nemesis.playArea.find(card => card.placedAt === 2)?.lifeTokens, 7,
    'Second minion takes 3 damage and must be different from the first')
  assertEqual(game.pendingDecision, null, 'Quelling Blade resolves without another decision when one minion remains')

  const singleGame = freshGame('reeve')
  const singleReeve = singleGame.players[0]!
  singleReeve.charge = singleReeve.chargeThreshold
  addMinion(singleGame, 'provoker', 1, 10)
  activateAbility(singleGame, singleReeve.id)
  assertEqual(singleGame.nemesis.playArea[0]?.lifeTokens, 5, 'Single-minion Quelling Blade deals only the 5 damage')
  assertEqual(singleGame.pendingDecision, null, 'Second Quelling Blade damage is skipped without a legal different minion')
}

function testZhanaAbility(): void {
  const game = freshGame('zhana')
  const zhana = game.players[0]!
  zhana.charge = zhana.chargeThreshold
  game.gravehold.hp = 10
  activateAbility(game, zhana.id)
  assertEqual(game.gravehold.hp, 17, 'Sanctum Glyph heals Gravehold for 7')
}

function testMalastarAbility(): void {
  const soloOpen = freshGame('malastar', 'zhana')
  const malastar = soloOpen.players[0]!
  const zhana = soloOpen.players[1]!
  malastar.charge = malastar.chargeThreshold
  // Keep a same-named copy in hand so the test proves the gained discard copy is the one prepped.
  malastar.hand = ['lava_tendril']
  const openBreach = malastar.breaches.find(breach => breach.index === 2)!
  openBreach.opened = true
  // A focused but still-closed Breach is not an opened Breach and must not be offered.
  const focusedClosed = malastar.breaches.find(breach => breach.index === 3)!
  focusedClosed.focusedThisTurn = true
  activateAbility(soloOpen, malastar.id)
  let decision = soloOpen.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'Gift of Aether asks for a spell supply pile')
  const spellChoice = decision.candidates.find(candidate => candidate.cardId === 'lava_tendril')
  assert(spellChoice, 'A spell supply pile is offered')
  resolvePendingDecision(soloOpen, decision.id, { kind: 'select_market_pile', choice: spellChoice })
  assertEqual(malastar.discard[0], spellChoice.cardId, 'The gained spell enters the discard pile, not the hand')
  assertEqual(malastar.hand.join(','), 'lava_tendril', 'The existing same-named hand copy stays in hand')
  decision = soloOpen.pendingDecision
  assert(decision?.kind === 'choose_optional', 'Gift of Aether asks whether to prep the gained spell')
  resolveOptional(soloOpen, true)
  assertEqual(soloOpen.pendingDecision, null, 'The only opened Breach is chosen automatically')
  assert(openBreach.prepSpells.includes(spellChoice.cardId), 'The gained spell is prepped on the opened Breach')
  assertEqual(focusedClosed.prepSpells.length, 0, 'A focused closed Breach cannot receive the gained spell')
  assert(!malastar.discard.includes(spellChoice.cardId), 'The gained entity leaves the discard pile')
  assertEqual(malastar.hand.join(','), 'lava_tendril', 'Prepping the gained discard copy leaves the hand copy untouched')
  assert(!zhana.breaches.some(breach => breach.prepSpells.length > 0), 'Z\'hana has no opened Breach')

  const anyPlayer = freshGame('malastar', 'jian')
  const anyMalastar = anyPlayer.players[0]!
  const jian = anyPlayer.players[1]!
  anyMalastar.charge = anyMalastar.chargeThreshold
  const closedFocused = anyMalastar.breaches.find(breach => breach.index === 2)!
  closedFocused.focusedThisTurn = true
  activateAbility(anyPlayer, anyMalastar.id)
  decision = anyPlayer.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'Gift of Aether asks for a supply pile')
  const spell = decision.candidates.find(candidate => getCard(candidate.cardId).type === 'spell')!
  resolvePendingDecision(anyPlayer, decision.id, { kind: 'select_market_pile', choice: spell })
  resolveOptional(anyPlayer, true)
  decision = anyPlayer.pendingDecision
  assert(decision?.kind === 'select_breach', 'Multiple opened Breaches open a Breach choice')
  assert(decision.candidates.every(candidate => candidate.playerId !== anyMalastar.id),
    'Malastar\'s focused closed Breach is not a candidate')
  assert(decision.candidates.some(candidate => candidate.playerId === jian.id),
    'An ally\'s opened Breach is a candidate')
  const jianBreach = decision.candidates.find(candidate => candidate.playerId === jian.id)!
  resolvePendingDecision(anyPlayer, decision.id, { kind: 'select_breach', choice: jianBreach })
  const targetBreach = jian.breaches.find(breach => breach.index === jianBreach.breachIndex)!
  assert(targetBreach.prepSpells.includes(spell.cardId), 'The gained spell can be prepped to an ally\'s opened Breach')
  assert(!anyMalastar.hand.includes(spell.cardId), 'The gained spell is still not in hand')
  assertEqual(targetBreach.preppedThisTurn?.[targetBreach.prepSpells.length - 1], true,
    'A spell prepped by the ability counts as prepped this turn')

  const declined = freshGame('malastar', 'jian')
  const declineMalastar = declined.players[0]!
  declineMalastar.charge = declineMalastar.chargeThreshold
  activateAbility(declined, declineMalastar.id)
  decision = declined.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'Gift of Aether asks for a supply pile')
  const declinedSpell = decision.candidates.find(candidate => getCard(candidate.cardId).type === 'spell')!
  resolvePendingDecision(declined, decision.id, { kind: 'select_market_pile', choice: declinedSpell })
  resolveOptional(declined, false)
  assert(declined.players[1]!.breaches.every(breach => !breach.prepSpells.includes(declinedSpell.cardId)),
    'Declining the optional prep leaves every Breach empty')
  assert(declineMalastar.discard.includes(declinedSpell.cardId), 'Declining keeps the gained spell in the discard pile')

  const noBreach = freshGame('malastar', 'zhana')
  const noBreachMalastar = noBreach.players[0]!
  noBreachMalastar.charge = noBreachMalastar.chargeThreshold
  activateAbility(noBreach, noBreachMalastar.id)
  decision = noBreach.pendingDecision
  assert(decision?.kind === 'select_market_pile', 'Gift of Aether asks for a supply pile')
  const noBreachSpell = decision.candidates.find(candidate => getCard(candidate.cardId).type === 'spell')!
  resolvePendingDecision(noBreach, decision.id, { kind: 'select_market_pile', choice: noBreachSpell })
  assertEqual(noBreach.pendingDecision, null, 'The optional prep is skipped when no opened Breach exists')
  assert(noBreachMalastar.discard.includes(noBreachSpell.cardId), 'The gained spell stays in the discard pile when no Breach is opened')

  // The Breach target rules are shared with getSpellBreachTargets.
  const targetGame = freshGame('malastar', 'jian')
  const targetMalastar = targetGame.players[0]!
  targetMalastar.hand = ['spark']
  const malastarBreach = targetMalastar.breaches.find(breach => breach.index === 2)!
  malastarBreach.opened = true
  assertEqual(getSpellBreachTargets(targetGame, targetMalastar.id, 'spark').join(','), '2',
    'getSpellBreachTargets uses the shared spell prep rules')
}

function testCinder(): void {
  const damageGame = freshGame('nym')
  const nym = damageGame.players[0]!
  prepCard(damageGame, nym, 1, 'cinder')
  const hpBefore = damageGame.nemesis.hp
  castSpell(damageGame, nym.id, 1, 0)
  resolveChoice(damageGame, 'damage')
  assertEqual(damageGame.nemesis.hp, hpBefore - 1, 'Cinder damage branch deals 1 damage')
  assertEqual(damageGame.pendingDecision, null, 'Cinder damage branch finishes')

  const aetherGame = freshGame('nym')
  const aetherNym = aetherGame.players[0]!
  prepCard(aetherGame, aetherNym, 3, 'cinder')
  const aetherHpBefore = aetherGame.nemesis.hp
  castSpell(aetherGame, aetherNym.id, 3, 0)
  resolveChoice(aetherGame, 'aether')
  assertEqual(aetherNym.bonusAether, 2, 'Cinder Aether branch grants 2 Aether')
  assertEqual(aetherGame.nemesis.hp, aetherHpBefore - 1,
    'A spell cast from Breach III keeps the +1 damage bonus on its no-damage branch')
}

function testObsidianShard(): void {
  const game = freshGame('reeve')
  const reeve = game.players[0]!
  reeve.hand = ['obsidian_shard']
  const hpBefore = reeve.hp
  playCard(game, reeve.id, 'obsidian_shard')
  assertEqual(reeve.bonusAether, 1, 'Obsidian Shard always grants 1 Aether first')
  resolveOptional(game, true)
  assertEqual(reeve.hp, hpBefore - 1, 'Accepting Obsidian Shard suffers 1 damage')
  assertEqual(reeve.bonusAether, 3, 'Accepting Obsidian Shard grants 2 additional Aether')
  assertEqual(game.pendingDecision, null, 'Obsidian Shard finishes')

  const declineGame = freshGame('reeve')
  const declineReeve = declineGame.players[0]!
  declineReeve.hand = ['obsidian_shard']
  const declineHp = declineReeve.hp
  playCard(declineGame, declineReeve.id, 'obsidian_shard')
  resolveOptional(declineGame, false)
  assertEqual(declineReeve.hp, declineHp, 'Declining Obsidian Shard suffers no damage')
  assertEqual(declineReeve.bonusAether, 1, 'Declining Obsidian Shard grants only 1 Aether')
}

function testEternalEmber(): void {
  const game = freshGame('zhana')
  const zhana = game.players[0]!
  prepCard(game, zhana, 2, 'eternal_ember')
  prepCard(game, zhana, 3, 'spark')
  const hpBefore = game.nemesis.hp
  castSpell(game, zhana.id, 2, 0)
  resolveChoice(game, 'cast_prepped_spell')
  let decision = game.pendingDecision
  assert(decision?.kind === 'select_prepped_spell', 'Eternal Ember asks for a prepped spell to cast')
  const spark = decision.candidates.find(candidate => candidate.cardId === 'spark')
  assert(spark, 'The other prepped spell is offered')
  assert(!decision.candidates.some(candidate => candidate.cardId === 'eternal_ember'), 'Eternal Ember cannot target itself')
  resolvePendingDecision(game, decision.id, { kind: 'select_prepped_spell', choice: spark })
  const sparkBreach = zhana.breaches.find(breach => breach.index === 3)!
  assert(sparkBreach.prepSpells.includes('spark'), 'The spell cast by Eternal Ember is not discarded')
  const emberBreach = zhana.breaches.find(breach => breach.index === 2)!
  assert(!emberBreach.prepSpells.includes('eternal_ember'), 'Eternal Ember itself is discarded after casting')
  assertEqual(game.nemesis.hp, hpBefore - 2, 'Spark deals 2 damage from Breach III (1 base + 1 Breach bonus)')
  assertEqual(game.pendingDecision, null, 'Eternal Ember resolves fully')

  const bonusGame = freshGame('zhana')
  const bonusZhana = bonusGame.players[0]!
  prepCard(bonusGame, bonusZhana, 3, 'eternal_ember')
  prepCard(bonusGame, bonusZhana, 2, 'spark')
  const bonusHpBefore = bonusGame.nemesis.hp
  castSpell(bonusGame, bonusZhana.id, 3, 0)
  resolveChoice(bonusGame, 'cast_prepped_spell')
  decision = bonusGame.pendingDecision
  assert(decision?.kind === 'select_prepped_spell', 'Eternal Ember asks for the prepped Spark')
  resolvePendingDecision(bonusGame, decision.id, { kind: 'select_prepped_spell', choice: decision.candidates[0]! })
  assertEqual(bonusGame.nemesis.hp, bonusHpBefore - 2,
    'Eternal Ember keeps its own +1 Breach bonus on the no-damage branch while Spark deals 1')

  // Casting Eternal Ember without discarding it must not allow it to target itself.
  const loopGame = freshGame('zhana')
  const loopZhana = loopGame.players[0]!
  prepCard(loopGame, loopZhana, 2, 'eternal_ember')
  const loopHpBefore = loopGame.nemesis.hp
  resolveEffects(loopGame, loopZhana.id, [{
    kind: 'cast_prepped_spell', source: 'any_prepped_spell', discard: false,
  }], undefined, 0, loopZhana.id)
  decision = loopGame.pendingDecision
  assert(decision?.kind === 'select_prepped_spell', 'Casting Ember without discarding asks which prepped spell to cast')
  resolvePendingDecision(loopGame, decision.id, { kind: 'select_prepped_spell', choice: decision.candidates[0]! })
  decision = loopGame.pendingDecision
  assert(decision?.kind === 'choose_one', 'Eternal Ember offers its Cast choice')
  const selfCast = decision.options.find(option => option.id === 'cast_prepped_spell')
  assert(selfCast?.disabled === true, 'Eternal Ember cannot choose itself as the prepped spell')
  resolvePendingDecision(loopGame, decision.id, { kind: 'choose_one', optionId: 'cast_prepped_spell' })
  assertEqual(loopGame.pendingDecision?.kind, 'choose_one', 'Selecting the disabled self-target option is rejected')
  resolveChoice(loopGame, 'damage')
  const loopBreach = loopZhana.breaches.find(breach => breach.index === 2)!
  assert(loopBreach.prepSpells.includes('eternal_ember'), 'Ember remains prepped because it was cast without discarding')
  assertEqual(loopGame.nemesis.hp, loopHpBefore - 1, 'Only the damage branch resolves without a loop')
}

function testImmolate(): void {
  const game = freshGame('malastar')
  const malastar = game.players[0]!
  prepCard(game, malastar, 2, 'immolate')
  malastar.charge = 0
  const hpBefore = malastar.hp
  resolveEffects(game, malastar.id, [{ kind: 'deal_player_damage', amount: 1, target: 'self' }],
    undefined, 0, malastar.id)
  assertEqual(malastar.hp, hpBefore - 1, 'Immolate owner still suffers the damage')
  assertEqual(malastar.charge, 1, 'A prepped Immolate gains 1 charge when its owner suffers damage')

  const directGame = freshGame('malastar')
  const directMalastar = directGame.players[0]!
  prepCard(directGame, directMalastar, 2, 'immolate')
  directMalastar.charge = 0
  sufferPlayerDamage(directGame, directMalastar.id, 1)
  assertEqual(directMalastar.charge, 1, 'Direct player damage also triggers a prepped Immolate')

  const preventedGame = freshGame('malastar')
  const preventedMalastar = preventedGame.players[0]!
  prepCard(preventedGame, preventedMalastar, 2, 'immolate')
  preventedMalastar.charge = 0
  preventedGame.damagePrevention = true
  resolveEffects(preventedGame, preventedMalastar.id, [{ kind: 'deal_player_damage', amount: 1, target: 'self' }],
    undefined, 0, preventedMalastar.id)
  assertEqual(preventedMalastar.charge, 0, 'Prevented damage does not trigger Immolate')

  const unPreppedGame = freshGame('malastar')
  const unPrepped = unPreppedGame.players[0]!
  unPrepped.charge = 0
  const unPreppedHp = unPrepped.hp
  resolveEffects(unPreppedGame, unPrepped.id, [{ kind: 'deal_player_damage', amount: 1, target: 'self' }],
    undefined, 0, unPrepped.id)
  assertEqual(unPrepped.hp, unPreppedHp - 1, 'Unprepped owner suffers damage normally')
  assertEqual(unPrepped.charge, 0, 'Immolate does not trigger outside a Breach')

  const zeroGame = freshGame('malastar')
  const zeroMalastar = zeroGame.players[0]!
  prepCard(zeroGame, zeroMalastar, 2, 'immolate')
  zeroMalastar.charge = 0
  const zeroHp = zeroMalastar.hp
  resolveEffects(zeroGame, zeroMalastar.id, [{ kind: 'deal_player_damage', amount: 0, target: 'self' }],
    undefined, 0, zeroMalastar.id)
  assertEqual(zeroMalastar.hp, zeroHp, 'Zero damage leaves life unchanged')
  assertEqual(zeroMalastar.charge, 0, 'Zero damage does not trigger a prepped Immolate')

  const manualGame = freshGame('malastar')
  const manualMalastar = manualGame.players[0]!
  prepCard(manualGame, manualMalastar, 2, 'immolate')
  manualMalastar.charge = 0
  const manualActions = getPreppedCardActions(manualGame, manualMalastar.id)
  assert(!manualActions.some(action => action.cardId === 'immolate'),
    'Immolate is not exposed as an arbitrary Main Phase action')
  const manualResult = activatePreppedSpellAction(manualGame, manualMalastar.id, 2, 0)
  assert(manualResult.some(message => message.includes('no available Main Phase action')),
    'Immolate cannot be triggered manually without suffering damage')
  assertEqual(manualMalastar.charge, 0, 'Manual Immolate attempt does not gain charge')

  const castGame = freshGame('malastar')
  const castMalastar = castGame.players[0]!
  prepCard(castGame, castMalastar, 2, 'immolate')
  const castHpBefore = castGame.nemesis.hp
  castSpell(castGame, castMalastar.id, 2, 0)
  assertEqual(castGame.nemesis.hp, castHpBefore - 1, 'Immolate Cast deals 1 damage')
}

function main(): void {
  testCatalogAndMageSetup()
  testNymAbility()
  testReeveAbility()
  testZhanaAbility()
  testMalastarAbility()
  testCinder()
  testObsidianShard()
  testEternalEmber()
  testImmolate()
  console.log('s1-mages tests passed')
}

main()
