import { createMultiPlayerScenario, getCard, MAGES } from '../data'
import {
  activateAbility, activatePlayerCardInPlayAction, canActivateAbilityDuringMain, createGame,
  getPlayerCardInPlayActions, getPrepSpellLimit, playCard, prepSpell, resolveEffects,
  resolvePendingDecision,
} from '../engine'
import type { CardEffect, GameState, NemesisCardDef } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

function mainPhase(game: GameState, playerId: string): void {
  game.currentTurn = playerId
  game.currentPhase = 'main'
}

function clearSetupDecision(game: GameState): void {
  game.pendingDecision = null
  game.pendingEffect = null
}

function testQuCannotBypassFormOrSpendChargeWithoutAnAvailableOption(): void {
  const game = createGame('qu', 'brama')
  const qu = game.players[0]!
  const ally = game.players[1]!
  qu.mageFormSide = 'taker'
  qu.charge = qu.chargeThreshold
  ally.hand = ['crystal']
  ally.deck = ['crystal', 'crystal', 'crystal', 'crystal']
  mainPhase(game, qu.id)

  assert(!canActivateAbilityDuringMain(game, qu.id),
    'Qu cannot activate Taker form when no ally has a prepped spell')
  const blocked = activateAbility(game, qu.id)
  assert(blocked !== null && !blocked.includes('Twinned Retrieval activated'),
    'Qu rejects activation when neither form option is available')
  assertEqual(qu.charge, qu.chargeThreshold, 'Qu keeps her charge after the rejected activation')
  assertEqual(qu.mageFormSide, 'taker', 'Qu stays in Taker form after the rejected activation')
  assertEqual(ally.hand.join(','), 'crystal', 'A rejected activation does not draw ally cards through Giver')
  assertEqual(ally.deck.length, 4, 'A rejected activation does not consume the ally deck')
  assertEqual(game.pendingDecision, null, 'A rejected activation opens no choice')

  const direct = resolveEffects(game, qu.id, MAGES.qu!.abilityEffects, 'ability:Twinned Retrieval', 0, qu.id)
  assert(!direct.some(message => message.includes('draws')),
    'Direct ability resolution cannot fall back to Giver while Qu is Taker')
  assertEqual(qu.mageFormSide, 'taker', 'Direct resolution keeps Taker form')
  assertEqual(ally.deck.length, 4, 'Direct resolution has no hidden Giver draw')
  assertEqual(game.pendingDecision, null, 'No all-disabled choose_one decision is created')
}

function testQuGiverAndTakerLegalBranchesRemainAvailable(): void {
  const giverGame = createGame('qu', 'brama')
  const giverQu = giverGame.players[0]!
  const giverAlly = giverGame.players[1]!
  giverQu.mageFormSide = 'giver'
  giverQu.charge = giverQu.chargeThreshold
  giverAlly.hand = []
  giverAlly.deck = ['crystal', 'crystal', 'crystal', 'crystal']
  mainPhase(giverGame, giverQu.id)

  assert(canActivateAbilityDuringMain(giverGame, giverQu.id), 'Giver form is available')
  activateAbility(giverGame, giverQu.id)
  assertEqual(giverQu.charge, 0, 'Giver activation spends Qu charge')
  const giverChoice = giverGame.pendingDecision
  assert(giverChoice?.kind === 'choose_one', 'Giver offers the ability choice')
  assert(!giverChoice.options.find(option => option.id === 'giver')?.disabled, 'Giver option is enabled')
  assert(giverChoice.options.find(option => option.id === 'taker')?.disabled === true, 'Taker option is disabled')
  resolvePendingDecision(giverGame, giverChoice.id, { kind: 'choose_one', optionId: 'giver' })
  assertEqual(giverAlly.hand.length, 3, 'Giver draws three cards for the ally in a two-player game')
  assertEqual(giverAlly.deck.length, 1, 'Giver draws come from the ally deck')
  assertEqual(giverQu.mageFormSide, 'taker', 'Giver flips Qu to Taker')
  assertEqual(giverGame.pendingDecision, null, 'Giver finishes cleanly')

  const takerGame = createGame('qu', 'brama')
  const takerQu = takerGame.players[0]!
  const takerAlly = takerGame.players[1]!
  takerQu.mageFormSide = 'taker'
  takerQu.charge = takerQu.chargeThreshold
  takerQu.hand = []
  takerAlly.hand = ['spark']
  takerAlly.discard = []
  const allyBreach = takerAlly.breaches.find(breach => breach.index === 1)!
  allyBreach.opened = true
  mainPhase(takerGame, takerAlly.id)
  prepSpell(takerGame, takerAlly.id, 'spark', 1)
  mainPhase(takerGame, takerQu.id)

  assert(canActivateAbilityDuringMain(takerGame, takerQu.id),
    'Taker form is available when an ally has a prepped spell')
  activateAbility(takerGame, takerQu.id)
  assertEqual(takerQu.charge, 0, 'Taker activation spends Qu charge')
  const takerChoice = takerGame.pendingDecision
  assert(takerChoice?.kind === 'choose_one', 'Taker offers the ability choice')
  assert(takerChoice.options.find(option => option.id === 'giver')?.disabled === true, 'Giver option is disabled')
  assert(!takerChoice.options.find(option => option.id === 'taker')?.disabled, 'Taker option is enabled')
  const takerAllyDeckBefore = takerAlly.deck.length
  const rejectedGiver = resolvePendingDecision(takerGame, takerChoice.id, {
    kind: 'choose_one', optionId: 'giver',
  })
  assert(rejectedGiver.some(message => message.includes('not available')),
    'Choosing the disabled Giver option while Qu is Taker is rejected')
  assertEqual(takerQu.mageFormSide, 'taker', 'The rejected Giver choice leaves Qu in Taker form')
  assertEqual(takerAlly.deck.length, takerAllyDeckBefore, 'The rejected Giver choice draws no ally cards')
  assertEqual(takerGame.pendingDecision?.kind, 'choose_one', 'The rejected choice leaves the Taker decision open')
  resolvePendingDecision(takerGame, takerChoice.id, { kind: 'choose_one', optionId: 'taker' })

  const spellChoice = takerGame.pendingDecision
  assert(spellChoice?.kind === 'select_prepped_spell', 'Taker asks which ally prepped spell to cast')
  assertEqual(spellChoice.candidates[0]?.cardId, 'spark', 'The ally Spark is offered')
  resolvePendingDecision(takerGame, spellChoice.id, {
    kind: 'select_prepped_spell', choice: spellChoice.candidates[0]!,
  })
  const damageChoice = takerGame.pendingDecision
  if (damageChoice?.kind === 'select_damage_target') {
    resolvePendingDecision(takerGame, damageChoice.id, {
      kind: 'select_damage_target', target: damageChoice.targets[0]!,
    })
  }
  assertEqual(takerGame.pendingDecision, null, 'Taker cast finishes cleanly')
  assert(takerQu.hand.includes('spark'), 'The ally spell goes into Qu\'s hand')
  assert(!takerAlly.hand.includes('spark'), 'The cast spell leaves the ally hand')
  assertEqual(takerAlly.discard.length, 0, 'The cast spell is not placed in the ally discard pile')
  assertEqual(takerAlly.breaches.find(breach => breach.index === 1)!.prepSpells.length, 0,
    'The ally breach no longer holds the spell')
  assertEqual(takerQu.mageFormSide, 'giver', 'Taker flips Qu back to Giver')
}

function testStakeTinkerRejectsActivationsWithNoLegalOption(): void {
  const game = createGame('stake', 'brama')
  const stake = game.players[0]!
  stake.charge = stake.chargeThreshold
  stake.knowledge = 0
  stake.discard = ['crystal']
  mainPhase(game, stake.id)

  assert(!canActivateAbilityDuringMain(game, stake.id),
    'Stake cannot activate Tinker with no discard spell and no affordable upgrade')
  const blocked = activateAbility(game, stake.id)
  assert(blocked !== null && !blocked.includes('Tinker activated'),
    'Stake rejects Tinker when neither option is legal')
  assertEqual(stake.charge, stake.chargeThreshold, 'Stake keeps charge after the rejected activation')
  assertEqual(getPrepSpellLimit(stake, 4), 1, 'No unlimited Prototype preparation is granted')
  assertEqual(game.pendingDecision, null, 'No empty Tinker choice is opened')

  stake.knowledge = 10
  stake.specificDeck = []
  stake.charge = stake.chargeThreshold
  assert(!canActivateAbilityDuringMain(game, stake.id),
    'Stake cannot activate Tinker when the upgrade deck is empty and no discard spell exists')
  activateAbility(game, stake.id)
  assertEqual(stake.charge, stake.chargeThreshold, 'Stake still keeps charge with an empty upgrade deck')
  assertEqual(getPrepSpellLimit(stake, 4), 1, 'The rejected second attempt grants no preparation limit')
}

function testStakeTinkerLegalPrepareAndInstallBranches(): void {
  const prepareGame = createGame('stake', 'brama')
  const preparer = prepareGame.players[0]!
  preparer.charge = preparer.chargeThreshold
  preparer.knowledge = 0
  preparer.discard = ['spark']
  preparer.hand = ['spark', 'crystal']
  const prototype = preparer.breaches.find(breach => breach.index === 4)!
  prototype.opened = true
  mainPhase(prepareGame, preparer.id)

  assert(canActivateAbilityDuringMain(prepareGame, preparer.id),
    'Tinker is available when a discard spell can be returned')
  activateAbility(prepareGame, preparer.id)
  const prepareChoice = prepareGame.pendingDecision
  assert(prepareChoice?.kind === 'choose_one', 'Tinker offers its choice')
  assert(!prepareChoice.options.find(option => option.id === 'prepare_spells')?.disabled,
    'Prepare spells is enabled')
  assert(prepareChoice.options.find(option => option.id === 'install_upgrade')?.disabled === true,
    'Install upgrade is disabled without an affordable upgrade')
  const rejected = resolvePendingDecision(prepareGame, prepareChoice.id, {
    kind: 'choose_one', optionId: 'install_upgrade',
  })
  assert(rejected.some(message => message.includes('not available')),
    'Choosing the disabled Tinker option is rejected')
  assertEqual(prepareGame.pendingDecision?.kind, 'choose_one', 'The rejected choice leaves the Tinker decision open')
  resolvePendingDecision(prepareGame, prepareChoice.id, { kind: 'choose_one', optionId: 'prepare_spells' })
  const returnChoice = prepareGame.pendingDecision
  assert(returnChoice?.kind === 'select_cards', 'Tinker asks which discard spell to return')
  resolvePendingDecision(prepareGame, returnChoice.id, {
    kind: 'select_cards', choices: [returnChoice.candidates.find(candidate => candidate.cardId === 'spark')!],
  })
  assertEqual(preparer.hand.filter(cardId => cardId === 'spark').length, 2,
    'Tinker returns the discard spell to hand')
  assertEqual(getPrepSpellLimit(preparer, 4), Number.POSITIVE_INFINITY,
    'The prepare branch grants unlimited preparation on the Prototype breach this turn')
  assert(prepSpell(prepareGame, preparer.id, 'spark', 4), 'First spell preps to Prototype')
  assert(prepSpell(prepareGame, preparer.id, 'spark', 4), 'Second spell preps to Prototype under the limit')
  assertEqual(prototype.prepSpells.length, 2, 'Prototype holds both prepped spells')

  const installGame = createGame('stake', 'brama')
  const installer = installGame.players[0]!
  installer.charge = installer.chargeThreshold
  installer.knowledge = 2
  installer.discard = ['crystal']
  mainPhase(installGame, installer.id)
  assert(canActivateAbilityDuringMain(installGame, installer.id),
    'Tinker is available when an affordable upgrade exists')
  activateAbility(installGame, installer.id)
  const installChoice = installGame.pendingDecision
  assert(installChoice?.kind === 'choose_one', 'Tinker offers its choice with an upgrade')
  assert(installChoice.options.find(option => option.id === 'prepare_spells')?.disabled === true,
    'Prepare spells is disabled without a discard spell')
  assert(!installChoice.options.find(option => option.id === 'install_upgrade')?.disabled,
    'Install upgrade is enabled with two Knowledge')
  resolvePendingDecision(installGame, installChoice.id, { kind: 'choose_one', optionId: 'install_upgrade' })
  const upgradeChoice = installGame.pendingDecision
  assert(upgradeChoice?.kind === 'select_cards', 'Install upgrade offers breach upgrade cards')
  const efficiency = upgradeChoice.candidates.find(candidate => candidate.cardId === 'upgraded_efficiency')
  assert(efficiency && !efficiency.disabled, 'Upgraded Efficiency is selectable for two Knowledge')
  resolvePendingDecision(installGame, upgradeChoice.id, { kind: 'select_cards', choices: [efficiency] })
  assertEqual(installer.knowledge, 0, 'Installing an upgrade spends Knowledge equal to its cost')
  assert(installer.breaches.find(breach => breach.index === 4)?.installedUpgrades?.includes('upgraded_efficiency'),
    'The chosen upgrade is installed on the Prototype breach')
}

function testTressaArtifactStanceUsesPrintedCostLimitWithCreatorDiscount(): void {
  const game = createGame('tressa', 'brama')
  clearSetupDecision(game)
  const tressa = game.players[0]!
  tressa.playerCardsInPlay = ['artifact_stance', 'creator_stance']
  tressa.playerCardSupplyTargets = [null, null]
  tressa.playerCardPowerTokens = [0, 0]
  tressa.hand = ['jade']
  game.market.piles = [
    { cardId: 'blasting_staff', remaining: 5 },
    { cardId: 'burning_opal', remaining: 5 },
  ]
  mainPhase(game, tressa.id)

  assertEqual(getCard('jade').cost, 2, 'Jade prints cost 2')
  assertEqual(getCard('blasting_staff').cost, 4, 'Blasting Staff prints cost 4')
  assertEqual(getCard('burning_opal').cost, 5, 'Burning Opal prints cost 5')
  const action = getPlayerCardInPlayActions(game, tressa.id)
    .find(candidate => candidate.cardId === 'artifact_stance')
  assert(action, 'Artifact Stance is available')
  activatePlayerCardInPlayAction(game, tressa.id, action.cardIndex)
  const option = game.pendingDecision
  assert(option?.kind === 'choose_one', 'Artifact Stance asks which card type to destroy')
  resolvePendingDecision(game, option.id, { kind: 'choose_one', optionId: 'gem' })
  const destroy = game.pendingDecision
  assert(destroy?.kind === 'select_cards', 'Artifact Stance asks for the Gem to destroy')
  resolvePendingDecision(game, destroy.id, {
    kind: 'select_cards', choices: [destroy.candidates.find(candidate => candidate.cardId === 'jade')!],
  })
  const gain = game.pendingDecision
  assert(gain?.kind === 'select_market_pile', 'Artifact Stance offers a supply card after destroying Jade')
  assert(gain.candidates.some(candidate => candidate.cardId === 'blasting_staff'),
    'A printed cost-4 card is within Jade\'s printed cost plus 2')
  assert(!gain.candidates.some(candidate => candidate.cardId === 'burning_opal'),
    'Creator Stance\'s discount does not expand the printed cost limit to a cost-5 card')
  resolvePendingDecision(game, gain.id, {
    kind: 'select_market_pile', choice: gain.candidates.find(candidate => candidate.cardId === 'blasting_staff')!,
  })
  assert(tressa.discard.includes('blasting_staff'), 'The legal printed-cost card is gained')

  const fungalGame = createGame('dezmodia', 'brama')
  const dezmodia = fungalGame.players[0]!
  dezmodia.playerCardsInPlay = ['creator_stance']
  dezmodia.playerCardSupplyTargets = [null]
  dezmodia.playerCardPowerTokens = [0]
  fungalGame.market.piles = [
    { cardId: 'burning_opal', remaining: 5 },
    { cardId: 'blasting_staff', remaining: 5 },
  ]
  mainPhase(fungalGame, dezmodia.id)
  resolveEffects(fungalGame, dezmodia.id, [{ kind: 'gain_card_from_market', maxCost: 4 }])
  const fungalChoice = fungalGame.pendingDecision
  assert(fungalChoice?.kind === 'select_market_pile', 'A cost-4 budget still offers a legal printed cost-4 card')
  assert(!fungalChoice.candidates.some(candidate => candidate.cardId === 'burning_opal'),
    'A cost-4 budget excludes a discounted printed cost-5 card')
}

function testDezmodiaEmptyPileTreasuresAreUsableDuringAnyPlayersMainPhase(): void {
  const game = createGame('dezmodia', 'brama')
  const dezmodia = game.players[0]!
  const ally = game.players[1]!
  dezmodia.playerCardsInPlay = ['calcified_electinium', 'polished_dyaminium']
  dezmodia.playerCardSupplyTargets = [0, 1]
  dezmodia.playerCardPowerTokens = [0, 0]
  dezmodia.charge = 0
  ally.charge = 0
  game.gravehold.hp = 10
  game.market.piles[0]!.remaining = 5
  game.market.piles[1]!.remaining = 5
  mainPhase(game, ally.id)

  assert(!getPlayerCardInPlayActions(game, dezmodia.id).some(action =>
    action.cardId === 'calcified_electinium' || action.cardId === 'polished_dyaminium'),
  'Neither treasure is actionable while its attached supply pile is non-empty')

  game.market.piles[0]!.remaining = 0
  game.market.piles[1]!.remaining = 0
  const actions = getPlayerCardInPlayActions(game, dezmodia.id)
  const calcified = actions.find(action => action.cardId === 'calcified_electinium')
  const polished = actions.find(action => action.cardId === 'polished_dyaminium')
  assert(calcified, 'Calcified Electinium is actionable during an ally\'s Main Phase when its pile is empty')
  assert(polished, 'Polished Dyaminium is actionable during an ally\'s Main Phase when its pile is empty')

  activatePlayerCardInPlayAction(game, dezmodia.id, calcified.cardIndex)
  assert(!dezmodia.playerCardsInPlay.includes('calcified_electinium'),
    'Calcified Electinium is destroyed from Dezmodia\'s play area')
  assert(dezmodia.destroyedCards.includes('calcified_electinium'), 'Calcified Electinium is recorded as destroyed')
  assertEqual(ally.charge, Math.min(4, ally.chargeThreshold),
    'The acting player gains the four charges from Calcified Electinium')
  assertEqual(dezmodia.charge, 0, 'Dezmodia does not gain the acting player\'s charges')

  const remaining = getPlayerCardInPlayActions(game, dezmodia.id)
    .find(action => action.cardId === 'polished_dyaminium')
  assert(remaining, 'Polished Dyaminium remains actionable after Calcified Electinium is destroyed')
  activatePlayerCardInPlayAction(game, dezmodia.id, remaining.cardIndex)
  assert(!dezmodia.playerCardsInPlay.includes('polished_dyaminium'),
    'Polished Dyaminium is destroyed from Dezmodia\'s play area')
  assert(dezmodia.destroyedCards.includes('polished_dyaminium'), 'Polished Dyaminium is recorded as destroyed')
  assertEqual(game.gravehold.hp, 13, 'Polished Dyaminium heals Gravehold for three life')

  const threePlayer = createGame(createMultiPlayerScenario(['dezmodia', 'brama', 'jian'], 'rageborne', 'standard', 11))
  const threeDezmodia = threePlayer.players[0]!
  const thirdAlly = threePlayer.players[2]!
  threeDezmodia.playerCardsInPlay = ['calcified_electinium']
  threeDezmodia.playerCardSupplyTargets = [0]
  threeDezmodia.playerCardPowerTokens = [0]
  threePlayer.market.piles[0]!.remaining = 0
  mainPhase(threePlayer, thirdAlly.id)
  const threeAction = getPlayerCardInPlayActions(threePlayer, threeDezmodia.id)
    .find(action => action.cardId === 'calcified_electinium')
  assert(threeAction, 'Calcified Electinium is actionable for any of three players\' Main Phases')

  const ownerGame = createGame('dezmodia', 'brama')
  const owner = ownerGame.players[0]!
  owner.playerCardsInPlay = ['calcified_electinium']
  owner.playerCardSupplyTargets = [0]
  owner.playerCardPowerTokens = [0]
  ownerGame.market.piles[0]!.remaining = 0
  mainPhase(ownerGame, owner.id)
  assert(getPlayerCardInPlayActions(ownerGame, owner.id)
    .some(action => action.cardId === 'calcified_electinium'),
  'The original owner-turn action remains available')
}

function testIncoGenesisEmeraldRequiresFirethornDeckForDiscardBranch(): void {
  const emptyGame = createGame('inco', 'qu')
  const emptyInco = emptyGame.players[0]!
  emptyInco.specificDeck = []
  emptyInco.specificDeckInstanceIds = []
  emptyInco.hand = ['genesis_emerald', 'crystal', 'crystal']
  mainPhase(emptyGame, emptyInco.id)

  assert(playCard(emptyGame, emptyInco.id, 'genesis_emerald')?.includes('Played Genesis Emerald'),
    'Genesis Emerald plays with an empty Firethorn deck')
  const emptyChoice = emptyGame.pendingDecision
  assert(emptyChoice?.kind === 'choose_one', 'Genesis Emerald offers its choice')
  assert(!emptyChoice.options.find(option => option.id === 'aether')?.disabled,
    'Gain 1 Aether remains enabled')
  assert(emptyChoice.options.find(option => option.id === 'firethorn')?.disabled === true,
    'The discard-two branch is disabled while the Firethorn deck is empty')
  const rejected = resolvePendingDecision(emptyGame, emptyChoice.id, {
    kind: 'choose_one', optionId: 'firethorn',
  })
  assert(rejected.some(message => message.includes('not available')),
    'Choosing the disabled Firethorn branch is rejected')
  assertEqual(emptyInco.hand.length, 2, 'No cards are discarded by the rejected branch')
  assertEqual(emptyGame.pendingDecision?.kind, 'choose_one', 'The Genesis Emerald choice stays pending')
  resolvePendingDecision(emptyGame, emptyChoice.id, { kind: 'choose_one', optionId: 'aether' })
  assertEqual(emptyInco.bonusAether, 1, 'The legal Aether branch still resolves')
  assertEqual(emptyGame.pendingDecision, null, 'The legal Aether branch finishes cleanly')

  const oneCardGame = createGame('inco', 'qu')
  const oneCardInco = oneCardGame.players[0]!
  oneCardInco.specificDeck = ['arcing_firethorn']
  oneCardInco.specificDeckInstanceIds = undefined
  oneCardInco.hand = ['genesis_emerald', 'crystal']
  mainPhase(oneCardGame, oneCardInco.id)
  playCard(oneCardGame, oneCardInco.id, 'genesis_emerald')
  const oneCardChoice = oneCardGame.pendingDecision
  assert(oneCardChoice?.kind === 'choose_one', 'Genesis Emerald offers its choice with one card in hand')
  assert(oneCardChoice.options.find(option => option.id === 'firethorn')?.disabled === true,
    'The discard-two branch is still disabled with fewer than two hand cards')

  const deckGame = createGame('inco', 'qu')
  const inco = deckGame.players[0]!
  const ally = deckGame.players[1]!
  inco.specificDeck = ['arcing_firethorn']
  inco.specificDeckInstanceIds = undefined
  inco.hand = ['genesis_emerald', 'crystal', 'crystal']
  inco.discard = []
  mainPhase(deckGame, inco.id)
  playCard(deckGame, inco.id, 'genesis_emerald')
  const deckChoice = deckGame.pendingDecision
  assert(deckChoice?.kind === 'choose_one', 'Genesis Emerald offers its choice with a non-empty Firethorn deck')
  assert(!deckChoice.options.find(option => option.id === 'firethorn')?.disabled,
    'The discard-two branch is enabled with two hand cards and a Firethorn available')
  resolvePendingDecision(deckGame, deckChoice.id, { kind: 'choose_one', optionId: 'firethorn' })

  for (let step = 0; step < 6 && deckGame.pendingDecision; step++) {
    const pending = deckGame.pendingDecision
    if (pending.kind === 'await_card_motions') {
      resolvePendingDecision(deckGame, pending.id, { kind: 'await_card_motions', accepted: true })
    } else if (pending.kind === 'select_cards') {
      resolvePendingDecision(deckGame, pending.id, {
        kind: 'select_cards', choices: pending.candidates.slice(0, pending.min),
      })
    } else if (pending.kind === 'select_player_target') {
      resolvePendingDecision(deckGame, pending.id, {
        kind: 'select_player_target', target: pending.targets.find(target => target.playerId === inco.id) ?? pending.targets[0]!,
      })
    } else {
      throw new Error(`Unexpected decision while resolving Genesis Emerald: ${pending.kind}`)
    }
  }
  assertEqual(deckGame.pendingDecision, null, 'Genesis Emerald finishes after choosing the receiver')
  assertEqual(inco.hand.length, 0, 'Both hand cards are discarded')
  assert(inco.discard.includes('arcing_firethorn'), 'The top Firethorn goes to the chosen player\'s discard pile')
  assertEqual(inco.specificDeck?.length ?? -1, 0, 'The Firethorn deck loses its top card')
  assertEqual(ally.discard.length, 0, 'The unchosen player receives no card')
}

function testServantOfBrassResolvesDamageWhenNoTokenOrGem(): void {
  const game = createGame('inco', 'qu', 'standard', 'the_terror_in_brass')
  const players = game.players
  for (const player of players) player.hand = ['spark']
  game.nemesis.subBoardTokens = []
  const card = getCard('servant_of_brass') as NemesisCardDef
  const persistent = card.nemesisEffects!.find(block => block.trigger === 'persistent')!
  const effect = JSON.parse(JSON.stringify(persistent.effects[0])) as CardEffect
  const hpBefore = players.map(player => player.hp)
  const initial = resolveEffects(game, players[0]!.id, [effect], 'test:servant_of_brass', 0, players[0]!.id)
  assert(!initial.some(message => message.includes('No effect option is currently available')),
    'Servant of Brass does not skip its whole effect without a token or Gem')
  const targetChoice = game.pendingDecision
  assert(targetChoice?.kind === 'select_player_target',
    'Servant of Brass auto-selects its damage branch and asks for a damage target')
  resolvePendingDecision(game, targetChoice.id, {
    kind: 'select_player_target', target: targetChoice.targets[0]!,
  })
  assertEqual(game.pendingDecision, null, 'Servant of Brass finishes after choosing the damage target')
  assertEqual(players.reduce((sum, player, index) => sum + (hpBefore[index]! - player.hp), 0), 1,
    'Servant of Brass resolves exactly 1 damage when no token or Gem is available')

  const tokenGame = createGame('inco', 'qu', 'standard', 'the_terror_in_brass')
  for (const player of tokenGame.players) player.hand = ['spark']
  tokenGame.nemesis.subBoardTokens = [{ instanceId: 'probe-token', tokenId: 'nemesis', regionId: 'a1' }]
  const tokenCard = getCard('servant_of_brass') as NemesisCardDef
  const tokenPersistent = tokenCard.nemesisEffects!.find(block => block.trigger === 'persistent')!
  const tokenEffect = JSON.parse(JSON.stringify(tokenPersistent.effects[0])) as CardEffect
  const tokenHpBefore = tokenGame.players.map(player => player.hp)
  resolveEffects(tokenGame, tokenGame.players[0]!.id, [tokenEffect], 'test:servant_of_brass', 0, tokenGame.players[0]!.id)
  assertEqual(tokenGame.pendingDecision, null, 'A fully resolvable token removal resolves without a choice')
  assertEqual(tokenGame.nemesis.subBoardTokens?.length ?? 0, 0,
    'The fully resolvable Armor Chart branch is preferred over the fallback')
  assertEqual(tokenGame.players.reduce((sum, player, index) => sum + (tokenHpBefore[index]! - player.hp), 0), 0,
    'No damage is dealt when the token-removal branch can fully resolve')
}

function setupIncoGenesis(handBeforePlay: string[], firethornDeck: string[]): {
  game: GameState
  inco: GameState['players'][number]
} {
  const game = createGame('inco', 'qu')
  const inco = game.players[0]!
  game.currentTurn = inco.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  inco.hand = handBeforePlay.slice()
  inco.discard = []
  inco.specificDeck = firethornDeck.slice()
  inco.specificDeckInstanceIds = undefined
  return { game, inco }
}

function resolveGenesisEmerald(
  game: GameState,
  incoId: string,
  optionId: string,
  pickCardIds: (candidateIds: string[], min: number, max: number) => string[],
): { picks: Array<{ candidates: string[]; chosen: string[]; min: number; max: number }> } {
  const choice = game.pendingDecision
  assert(choice?.kind === 'choose_one', 'Genesis Emerald offers its choice')
  resolvePendingDecision(game, choice.id, { kind: 'choose_one', optionId })
  const picks: Array<{ candidates: string[]; chosen: string[]; min: number; max: number }> = []
  let guard = 0
  while (game.pendingDecision && guard++ < 20) {
    const decision = game.pendingDecision
    if (decision.kind === 'select_cards') {
      const candidateIds = decision.candidates.map(candidate => candidate.cardId)
      const chosenIds = pickCardIds(candidateIds, decision.min, decision.max)
      picks.push({ candidates: candidateIds, chosen: chosenIds, min: decision.min, max: decision.max })
      const choices = chosenIds.map(id => decision.candidates.find(candidate => candidate.cardId === id)!)
      resolvePendingDecision(game, decision.id, { kind: 'select_cards', choices })
    } else if (decision.kind === 'select_player_target') {
      const target = decision.targets.find(item => item.playerId === incoId) ?? decision.targets[0]!
      resolvePendingDecision(game, decision.id, { kind: 'select_player_target', target })
    } else if (decision.kind === 'await_card_motions') {
      resolvePendingDecision(game, decision.id, { kind: 'await_card_motions', accepted: true })
    } else {
      throw new Error(`Unexpected Genesis Emerald decision: ${decision.kind}`)
    }
  }
  assertEqual(game.pendingDecision, null, 'Genesis Emerald finishes cleanly')
  return { picks }
}

function testIncoGenesisEmeraldCountsAllHandCardsForDiscardBranch(): void {
  {
    const { game, inco } = setupIncoGenesis(['genesis_emerald', 'crystal', 'blind_abandon'], [])
    playCard(game, inco.id, 'genesis_emerald')
    const choice = game.pendingDecision
    assert(choice?.kind === 'choose_one', 'Genesis Emerald offers its choice with an empty Firethorn deck')
    assert(choice.options.find(option => option.id === 'firethorn')?.disabled === true,
      'An empty Firethorn deck still disables the discard branch')
    assert(!choice.options.find(option => option.id === 'aether')?.disabled,
      'Gain 1 Aether remains enabled with an empty Firethorn deck')
  }

  {
    const { game, inco } = setupIncoGenesis(['genesis_emerald', 'blind_abandon'], ['arcing_firethorn'])
    playCard(game, inco.id, 'genesis_emerald')
    const choice = game.pendingDecision
    assert(choice?.kind === 'choose_one', 'Genesis Emerald offers its choice with one hand card')
    assert(choice.options.find(option => option.id === 'firethorn')?.disabled === true,
      'One hand card, even a Corruption, still disables the discard branch')
  }

  {
    const { game, inco } = setupIncoGenesis(['genesis_emerald', 'crystal', 'blind_abandon'], ['arcing_firethorn'])
    playCard(game, inco.id, 'genesis_emerald')
    const choice = game.pendingDecision
    assert(choice?.kind === 'choose_one', 'Genesis Emerald offers its choice with a normal card and a Corruption')
    assert(!choice.options.find(option => option.id === 'firethorn')?.disabled,
      'One normal card plus one Corruption enables the discard-two branch')
    const { picks } = resolveGenesisEmerald(game, inco.id, 'firethorn', (ids, min) => {
      const corruption = ids.find(id => id === 'blind_abandon')
      return corruption ? [corruption] : ids.slice(0, min)
    })
    assert(picks.length === 0 || picks.some(pick => pick.candidates.includes('blind_abandon')),
      'Corruption is among the selectable hand cards for the discard branch')
    assertEqual(inco.hand.length, 0, 'Both hand cards are discarded')
    assert(inco.discard.includes('blind_abandon'), 'The selected Corruption reaches the discard pile')
    assert(inco.discard.includes('crystal'), 'The normal hand card also reaches the discard pile')
    assert(inco.discard.includes('arcing_firethorn'), 'The top Firethorn is gained into the discard pile')
    assertEqual(inco.specificDeck?.length ?? -1, 0, 'The Firethorn deck loses its top card')
  }

  {
    const { game, inco } = setupIncoGenesis(['genesis_emerald', 'blind_abandon', 'blind_abandon'], ['arcing_firethorn'])
    playCard(game, inco.id, 'genesis_emerald')
    const choice = game.pendingDecision
    assert(choice?.kind === 'choose_one', 'Genesis Emerald offers its choice with two Corruptions in hand')
    assert(!choice.options.find(option => option.id === 'firethorn')?.disabled,
      'Two Corruptions in hand enable the discard-two branch')
    resolveGenesisEmerald(game, inco.id, 'firethorn', (ids, min) => ids.slice(0, min))
    assertEqual(inco.hand.length, 0, 'Both Corruptions are discarded')
    assert(inco.discard.filter(cardId => cardId === 'blind_abandon').length === 2,
      'Both Corruption cards reach the discard pile')
    assert(inco.discard.includes('arcing_firethorn'), 'The top Firethorn is gained after discarding two Corruptions')
    assertEqual(inco.specificDeck?.length ?? -1, 0, 'The Firethorn deck is emptied')
  }

  {
    const { game, inco } = setupIncoGenesis(
      ['genesis_emerald', 'crystal', 'crystal', 'blind_abandon'], ['arcing_firethorn'],
    )
    playCard(game, inco.id, 'genesis_emerald')
    const choice = game.pendingDecision
    assert(choice?.kind === 'choose_one', 'Genesis Emerald offers its choice with three hand cards')
    assert(!choice.options.find(option => option.id === 'firethorn')?.disabled,
      'Three hand cards including a Corruption enable the discard-two branch')
    const { picks } = resolveGenesisEmerald(game, inco.id, 'firethorn', (ids, min, max) => {
      if (min === 1 && max === 1) {
        const corruption = ids.find(id => id === 'blind_abandon')
        return corruption ? [corruption] : [ids[0]!]
      }
      const preferred = ['blind_abandon', 'crystal'].filter(id => ids.includes(id))
      return preferred.slice(0, min)
    })
    assert(picks.some(pick => pick.candidates.length === 3 && pick.candidates.includes('blind_abandon')),
      'With three hand cards the discard selection offers two Gems and the Corruption')
    assertEqual(picks.reduce((sum, pick) => sum + pick.chosen.length, 0), 1,
      'The one-at-a-time discard flow asks for the Corruption first and completes the second discard')
    assertEqual(inco.hand.join(','), 'crystal', 'Exactly one card remains in hand after discarding two of three')
    assert(inco.discard.includes('blind_abandon'), 'The chosen Corruption is discarded')
    assertEqual(inco.discard.filter(cardId => cardId === 'crystal').length, 1,
      'One of the two Gems is also discarded')
    assert(inco.discard.includes('arcing_firethorn'), 'The top Firethorn is gained into the discard pile')
    assertEqual(inco.specificDeck?.length ?? -1, 0, 'The Firethorn deck is emptied')
  }
}

function main(): void {
  testQuCannotBypassFormOrSpendChargeWithoutAnAvailableOption()
  testQuGiverAndTakerLegalBranchesRemainAvailable()
  testStakeTinkerRejectsActivationsWithNoLegalOption()
  testStakeTinkerLegalPrepareAndInstallBranches()
  testTressaArtifactStanceUsesPrintedCostLimitWithCreatorDiscount()
  testDezmodiaEmptyPileTreasuresAreUsableDuringAnyPlayersMainPhase()
  testIncoGenesisEmeraldRequiresFirethornDeckForDiscardBranch()
  testServantOfBrassResolvesDamageWhenNoTokenOrGem()
  testIncoGenesisEmeraldCountsAllHandCardsForDiscardBranch()
  console.log('S9 mage audit 13 regression tests passed')
}

main()
