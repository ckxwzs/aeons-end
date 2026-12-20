import {
  carapaceQueenSwarmEffects, createMultiPlayerScenario, createTwoPlayerScenario, getCard,
  getNemesisDefinition,
} from '../data'
import { createGame, resolveEffects, resolvePendingDecision } from '../engine'
import { addSubBoardToken } from '../engine/sub-board'
import { getNemesisRules } from '../nemesis/registry'
import { getNemesisLivePreview } from '../nemesis/preview'
import type { CardEffect, GameState, NemesisCardDef, NemesisSubBoardToken, PendingDecisionAnswer } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

const LIVE_TYPES: Array<[string, string]> = [
  ['rageborne', 'rageborne'],
  ['prince_of_gluttons', 'gluttons'],
  ['crooked_mask', 'corruption'],
  ['crooked_mask_core', 'corruption'],
  ['oracle_of_filth', 'oracle'],
  ['the_timeless', 'timeless'],
  ['twice_dead_prophet', 'prophet'],
  ['the_terror_in_brass', 'terror'],
  ['carapace_queen', 'queen'],
  ['horde_crone', 'horde'],
  ['blight_lord', 'blight'],
  ['wayward_one', 'wayward'],
]

function liveGame(
  type: string,
  difficulty: 'standard' | 'increased' = 'standard',
  mages: string[] = ['jian', 'brama'],
): GameState {
  const scenario = mages.length === 2
    ? createTwoPlayerScenario([mages[0]!, mages[1]!], type, difficulty)
    : createMultiPlayerScenario(mages, type, difficulty)
  const game = createGame(scenario)
  game.pendingDecision = null
  game.pendingEffect = null
  game.currentPhase = 'main'
  return game
}

function setHusks(game: GameState, count: number): void {
  game.nemesis.subBoardTokens = []
  game.nemesis.subBoardTokenCounter = 0
  for (let index = 1; index <= count; index++) {
    addSubBoardToken(game, 'husk', `h${index}`, `live-husk-${index}`, 1)
  }
}

function countHusks(game: GameState): number {
  return (game.nemesis.subBoardTokens ?? []).filter(token => token.tokenId === 'husk').length
}

function prepSpell(game: GameState, playerIndex = 0): void {
  const breach = game.players[playerIndex]!.breaches[0]!
  breach.prepSpells = ['spark']
  breach.preppedSpellInstanceIds = undefined
}

function answerDefaults(game: GameState): void {
  let guard = 0
  while (game.pendingDecision && guard++ < 50) {
    const decision = game.pendingDecision
    let answer: PendingDecisionAnswer
    if (decision.kind === 'choose_one') {
      const option = decision.options.find(candidate => !candidate.disabled) ?? decision.options[0]
      assert(option, 'An enabled choose_one option exists')
      answer = { kind: 'choose_one', optionId: option.id }
    } else if (decision.kind === 'select_player_target') {
      answer = { kind: 'select_player_target', target: decision.targets[0]! }
    } else if (decision.kind === 'select_damage_target') {
      answer = { kind: 'select_damage_target', target: decision.targets[0]! }
    } else if (decision.kind === 'select_prepped_spells') {
      answer = { kind: 'select_prepped_spells', choices: decision.candidates.slice(0, decision.min) }
    } else if (decision.kind === 'select_cards') {
      answer = { kind: 'select_cards', choices: decision.candidates.slice(0, decision.min) }
    } else {
      throw new Error(`Unexpected decision in live preview test: ${decision.kind} ${decision.prompt}`)
    }
    resolvePendingDecision(game, decision.id, answer)
  }
}

function resolveAndAnswer(game: GameState, effects: CardEffect[]): void {
  resolveEffects(game, undefined, effects)
  answerDefaults(game)
}

let fixtureAt = 700
function addPlayCard(game: GameState, cardId: string, cardType: 'minion' | 'power'): void {
  fixtureAt += 1
  game.nemesis.playArea.push({
    cardId,
    cardType,
    placedAt: fixtureAt,
    instanceId: `${cardId}:live:${fixtureAt}`,
  })
}

function addSetAsideCard(game: GameState, cardId: string): void {
  fixtureAt += 1
  ;(game.nemesis.setAsideCards ??= []).push({
    cardId,
    cardType: 'power',
    placedAt: fixtureAt,
    instanceId: `${cardId}:aside:${fixtureAt}`,
  })
}

function testAllTypesPreview(): void {
  for (const [type, mechanic] of LIVE_TYPES) {
    const preview = getNemesisLivePreview(liveGame(type))
    assert(preview, `${type} returns a live preview`)
    assertEqual(preview.mechanic, mechanic, `${type} uses the ${mechanic} preview`)
  }
}

function testQueenPreview(): void {
  const game = liveGame('carapace_queen')
  const base = getNemesisLivePreview(game)
  assert(base?.mechanic === 'queen', 'Queen preview')
  assertEqual(base.husks, 2, 'Queen starts with two husks')
  assertEqual(base.maxHusks, 15, 'Husk track has 15 spaces')
  assertEqual(base.spawnPerUnleash, 2, 'Standard Unleash places two husks')
  assertEqual(base.nextHusks, 4, 'Next Unleash forecast adds two husks')
  assertEqual(base.currentTier, 'swarm_0_3', 'Two husks use the 0-3 tier')
  assertEqual(base.tiers.length, 5, 'Five Swarm tiers come from card data')
  const tier1112 = base.tiers.find(tier => tier.id === 'swarm_11_12')
  assert(tier1112, '11-12 tier exists')
  assertEqual(tier1112.regionIds.join(','), 'h11,h12', '11-12 tier maps to husk spaces h11 and h12')
  assertEqual(base.splitCost, 1, 'Husk damage split costs 1 damage')
  assertEqual(base.huskLife, 1, 'Husks have 1 life normally')

  setHusks(game, 9)
  const mid = getNemesisLivePreview(game)
  assert(mid?.mechanic === 'queen', 'Queen preview at 9 husks')
  assertEqual(mid.currentTier, 'swarm_7_10', 'Nine husks use the 7-10 tier')
  assertEqual(mid.nextHusks, 11, 'Next Unleash takes 9 husks to 11')
  assertEqual(mid.overflowDamage, 0, 'No overflow below the track maximum')
  assert(!('nextTier' in mid), 'Preview does not claim a Swarm tier follows the next Unleash')

  setHusks(game, 14)
  const full = getNemesisLivePreview(game)
  assert(full?.mechanic === 'queen', 'Queen preview at 14 husks')
  assertEqual(full.nextHusks, 15, 'Next husk forecast is capped at 15')
  assertEqual(full.currentTier, 'swarm_13_plus', 'Fourteen husks match the 13+ tier')
  assertEqual(full.overflowDamage, 1, 'One overflow husk deals 1 damage to Gravehold')

  game.nemesis.playArea = [{ cardId: 'foul_multitudes', cardType: 'power', placedAt: 1 }]
  const foul = getNemesisLivePreview(game)
  assert(foul?.mechanic === 'queen', 'Queen preview with Foul Multitudes')
  assertEqual(foul.huskLife, 2, 'Foul Multitudes raises husk life to 2')
  assertEqual(foul.huskHealsOnTurnEnd, true, 'Foul Multitudes heals husks at turn end')
  game.nemesis.playArea = [{ cardId: 'broodwomb', cardType: 'minion', placedAt: 1, lifeTokens: 5 }]
  const brood = getNemesisLivePreview(game)
  assert(brood?.mechanic === 'queen', 'Queen preview with Broodwomb')
  assertEqual(brood.broodwombImmune, true, 'Broodwomb is immune while husks are in play')

  const increased = liveGame('carapace_queen', 'increased')
  const inc = getNemesisLivePreview(increased)
  assert(inc?.mechanic === 'queen', 'Increased Queen preview')
  assertEqual(inc.spawnPerUnleash, 3, 'Increased difficulty places three husks per Unleash')
  assertEqual(inc.nextHusks, 5, 'Increased forecast adds three husks')
}

function testQueenForecastMatchesResolvedUnleashAndSwarm(): void {
  const unleashCases: Array<{ count: number; difficulty: 'standard' | 'increased'; expectedHusks: number; expectedOverflow: number }> = [
    { count: 9, difficulty: 'standard', expectedHusks: 11, expectedOverflow: 0 },
    { count: 11, difficulty: 'standard', expectedHusks: 13, expectedOverflow: 0 },
    { count: 14, difficulty: 'standard', expectedHusks: 15, expectedOverflow: 1 },
    { count: 4, difficulty: 'increased', expectedHusks: 7, expectedOverflow: 0 },
  ]
  for (const entry of unleashCases) {
    const game = liveGame('carapace_queen', entry.difficulty)
    setHusks(game, entry.count)
    const preview = getNemesisLivePreview(game)
    assert(preview?.mechanic === 'queen', `Queen preview at ${entry.count} husks`)
    const graveholdBefore = game.gravehold.hp
    resolveAndAnswer(game, [{ kind: 'unleash' }])
    assertEqual(countHusks(game), preview.nextHusks, 'Next Unleash forecast equals resolved husk count')
    assertEqual(preview.nextHusks, entry.expectedHusks, 'Resolved husk count matches expectation')
    assertEqual(graveholdBefore - game.gravehold.hp, preview.overflowDamage, 'Overflow forecast equals resolved Gravehold damage')
    assertEqual(preview.overflowDamage, entry.expectedOverflow, 'Overflow damage matches expectation')
    if (entry.count === 11) {
      assertEqual(countHusks(game), 13, 'Unleash reaches 13 husks')
      assertEqual(game.gameOver, false, 'Unleash reaching 13+ husks does not end the game without Swarm')
    }
  }

  for (const count of [0, 3, 4, 6, 7, 10, 11, 12, 13]) {
    const game = liveGame('carapace_queen')
    setHusks(game, count)
    if (count >= 4 && count <= 6) prepSpell(game)
    game.players[0]!.hp = 5
    game.players[1]!.hp = 10
    const preview = getNemesisLivePreview(game)
    assert(preview?.mechanic === 'queen', `Queen preview for Swarm at ${count} husks`)
    const active = preview.tiers.filter(tier => tier.active)
    assertEqual(active.length, 1, 'Exactly one Swarm tier is active for the current husk count')
    assertEqual(active[0]!.id, preview.currentTier, 'currentTier matches the active tier')
    assertEqual(active[0]!.loses, active[0]!.id === 'swarm_13_plus', 'Only the 13+ tier is a losing tier')

    const graveholdBefore = game.gravehold.hp
    const playerBefore = game.players[0]!.hp
    resolveAndAnswer(game, carapaceQueenSwarmEffects())
    if (active[0]!.id === 'swarm_0_3') {
      assertEqual(countHusks(game), count + 4, 'Swarm 0-3 places four husks')
      assertEqual(game.gameOver, false, 'Swarm 0-3 does not end the game')
    } else if (active[0]!.id === 'swarm_4_6') {
      assertEqual(countHusks(game), count + 2, 'Swarm 4-6 places two husks')
      assertEqual(game.gameOver, false, 'Swarm 4-6 does not end the game')
    } else if (active[0]!.id === 'swarm_7_10') {
      assertEqual(graveholdBefore - game.gravehold.hp, 5, 'Swarm 7-10 deals 5 damage to Gravehold')
      assertEqual(game.gameOver, false, 'Swarm 7-10 does not end the game')
    } else if (active[0]!.id === 'swarm_11_12') {
      assertEqual(playerBefore - game.players[0]!.hp, 3, 'Swarm 11-12 deals 3 damage to the lowest-life player')
      assertEqual(countHusks(game), count - 1, 'Swarm 11-12 discards one husk')
      assertEqual(game.gameOver, false, 'Swarm 11-12 does not end the game')
    } else if (active[0]!.id === 'swarm_13_plus') {
      assertEqual(game.gameOver, true, 'Swarm 13+ ends the game')
      assertEqual(game.winner, 'nemesis', 'Swarm 13+ makes the Nemesis win')
      assertEqual(game.playersLostByRule, true, 'Swarm 13+ is a rule loss')
    }
  }
}

function testRagebornePreview(): void {
  const game = liveGame('rageborne')
  const base = getNemesisLivePreview(game)
  assert(base?.mechanic === 'rageborne', 'Rageborne preview')
  assertEqual(base.threshold, 4, 'Rageborne Strike threshold comes from its definition')
  assertEqual(base.fury, 1, 'Rageborne starts with 1 Fury')
  assertEqual(base.nextFury, 2, 'Unleash adds 1 Fury')
  assertEqual(base.strikeAfterNext, false, 'No Strike with 2 Fury')
  assertEqual(base.furyLossAfterStrike, 3, 'Standard Strike removes 3 Fury')
  game.nemesis.counters.fury = 3
  const armed = getNemesisLivePreview(game)
  assert(armed?.mechanic === 'rageborne', 'Rageborne preview with 3 Fury')
  assertEqual(armed.strikeAfterNext, true, 'Unleash to 4 Fury triggers a Strike')
  const increased = getNemesisLivePreview(liveGame('rageborne', 'increased'))
  assert(increased?.mechanic === 'rageborne', 'Increased Rageborne preview')
  assertEqual(increased.furyLossAfterStrike, 1, 'Increased difficulty removes 1 Fury after a Strike')
}

function testTerrorPreview(): void {
  const game = liveGame('the_terror_in_brass')
  const playerId = game.players[0]!.id
  game.currentTurn = playerId
  game.currentPhase = 'main'
  game.players[0]!.aetherTokens = 3
  const base = getNemesisLivePreview(game, playerId)
  assert(base?.mechanic === 'terror', 'Terror preview')
  assertEqual(base.armorCovered, 1, 'Setup covers one armor space')
  assertEqual(base.armorTotal, 5, 'Armor has five spaces')
  assertEqual(base.vulnerable, false, 'Terror is not vulnerable with armor remaining')
  assertEqual(base.damageMultiplier, 1, 'Incomplete armor caps damage at 1')
  assertEqual(base.placementCost, 3, 'Armor placement costs 3 Aether')
  assertEqual(base.worldsplitterPosition, 1, 'Worldsplitter starts on space 1')
  assertEqual(base.nextWorldsplitterPosition, 2, 'Next Unleash advances to space 2')
  assertEqual(base.armorSteps.length, 5, 'Armor track exposes five spaces')
  const placeable = base.armorSteps.find(step => step.action?.enabled)
  assert(placeable, 'An empty armor space is clickable during the Main Phase with 3 Aether')
  assertEqual(placeable.action?.cost, 3, 'Armor action reports its engine cost')

  game.players[0]!.aetherTokens = 0
  const poor = getNemesisLivePreview(game, playerId)
  assert(poor?.mechanic === 'terror', 'Terror preview without Aether')
  assertEqual(poor.armorSteps.some(step => step.action?.enabled), false, 'No armor action without enough Aether')

  const tokens: NemesisSubBoardToken[] = ['a1', 'a2', 'a3', 'a4', 'a5'].map((regionId, index) => ({
    instanceId: `armor-${index}`, tokenId: 'nemesis', regionId,
  }))
  tokens.push({ instanceId: 'terror-track', tokenId: 'terror', regionId: 'w3' })
  game.nemesis.subBoardTokens = tokens
  const covered = getNemesisLivePreview(game, playerId)
  assert(covered?.mechanic === 'terror', 'Terror preview with full armor')
  assertEqual(covered.armorCovered, 5, 'All armor spaces covered')
  assertEqual(covered.vulnerable, true, 'Full armor makes the Terror vulnerable')
  assertEqual(covered.damageMultiplier, 2, 'Full armor doubles damage')
  assertEqual(covered.worldsplitterPosition, 3, 'Worldsplitter token on space 3')
  assertEqual(covered.nextWorldsplitterPosition, 4, 'Next advance is space 4')
  assertEqual(covered.nextGraveholdDamage, 2, 'Standard space 4 deals 2 damage to Gravehold')

  game.nemesis.playArea = [{ cardId: 'regeneration', cardType: 'attack', placedAt: 1 }]
  const regen = getNemesisLivePreview(game, playerId)
  assert(regen?.mechanic === 'terror', 'Terror preview with Regeneration')
  assertEqual(regen.nextUnleashHeals, true, 'Regeneration makes the next Unleash heal instead')
  assertEqual(regen.unleashHealAmount, 5, 'Regeneration heals 5')
}

function testTerrorForecastMatchesWorldsplitter(): void {
  function terrorGame(difficulty: 'standard' | 'increased' = 'standard'): GameState {
    const game = liveGame('the_terror_in_brass', difficulty)
    game.nemesis.playArea = []
    game.nemesis.setAsideCards = []
    return game
  }
  function setTerrorRegion(game: GameState, regionId: string): void {
    const token = game.nemesis.subBoardTokens?.find(candidate => candidate.tokenId === 'terror')
    assert(token, 'Terror token exists')
    token.regionId = regionId
  }
  function runAdvance(
    difficulty: 'standard' | 'increased',
    from: string,
    options: { hp?: number; play?: Array<[string, 'minion' | 'power']>; aside?: string[] } = {},
  ) {
    const game = terrorGame(difficulty)
    setTerrorRegion(game, from)
    if (options.hp !== undefined) game.nemesis.hp = options.hp
    for (const [cardId, cardType] of options.play ?? []) addPlayCard(game, cardId, cardType)
    for (const cardId of options.aside ?? []) addSetAsideCard(game, cardId)
    const preview = getNemesisLivePreview(game)
    assert(preview?.mechanic === 'terror', 'Terror preview')
    const before = {
      gravehold: game.gravehold.hp,
      nemesis: game.nemesis.hp,
      players: game.players.reduce((total, player) => total + player.hp, 0),
    }
    resolveAndAnswer(game, [{ kind: 'advance_sub_board_token', tokenId: 'terror' }])
    assertEqual(
      game.nemesis.subBoardTokens?.find(candidate => candidate.tokenId === 'terror')?.regionId,
      preview.nextRegionId,
      'Forecast next region equals the resolved region',
    )
    assertEqual(before.gravehold - game.gravehold.hp, preview.nextGraveholdDamage, 'Forecast Gravehold damage matches resolution')
    assertEqual(game.nemesis.hp - before.nemesis, preview.nextNemesisHeal, 'Forecast Nemesis healing matches resolution')
    assertEqual(
      before.players - game.players.reduce((total, player) => total + player.hp, 0),
      preview.nextPlayerDamage,
      'Forecast player damage matches resolution',
    )
    return { preview, game }
  }

  const plain = runAdvance('standard', 'w3')
  assertEqual(plain.preview.nextRegionId, 'w4', 'Standard W3 advances to W4')
  assertEqual(plain.preview.nextGraveholdDamage, 2, 'Standard W4 deals 2 before bonuses')

  const besieging = runAdvance('standard', 'w3', { play: [['besieging_blade', 'minion']] })
  assertEqual(besieging.preview.nextGraveholdDamage, 3, 'Besieging Blade adds 1 to Worldsplitter Gravehold damage')

  const unresolvedReign = runAdvance('standard', 'w3', { play: [['unbroken_reign', 'power']] })
  assertEqual(unresolvedReign.preview.nextGraveholdDamage, 2,
    'Unbroken Reign adds no bonus before its Power 3 resolves and sets it aside')

  const resolvedReign = runAdvance('standard', 'w3', { aside: ['unbroken_reign'] })
  assertEqual(resolvedReign.preview.nextGraveholdDamage, 3, 'Set-aside Unbroken Reign adds 1 to Worldsplitter Gravehold damage')

  const stacked = runAdvance('standard', 'w3', {
    play: [['besieging_blade', 'minion']], aside: ['unbroken_reign'],
  })
  assertEqual(stacked.preview.nextGraveholdDamage, 4, 'Both Worldsplitter bonuses stack')

  const increasedHeal = runAdvance('increased', 'w1', { hp: 85 })
  assertEqual(increasedHeal.preview.nextRegionId, 'w2', 'Increased W1 advances to W2')
  assertEqual(increasedHeal.preview.nextNemesisHeal, 10, 'Increased W2 heals 10 at 89 or less')
  assertEqual(increasedHeal.preview.nextPlayerDamage, 0, 'Increased W2 does not also damage a player at 89 or less')
  assertEqual(increasedHeal.game.nemesis.hp, 95, 'Resolved Increased W2 heals the Nemesis 10')

  const increasedDamage = runAdvance('increased', 'w1', { hp: 90 })
  assertEqual(increasedDamage.preview.nextPlayerDamage, 2, 'Increased W2 makes a player suffer 2 above 89 life')
  assertEqual(increasedDamage.preview.nextNemesisHeal, 0, 'Increased W2 does not heal above 89 life')

  const increasedBase = runAdvance('increased', 'w3')
  assertEqual(increasedBase.preview.nextGraveholdDamage, 3, 'Increased W4 deals 3 before bonuses')
  const increasedBonus = runAdvance('increased', 'w3', { play: [['besieging_blade', 'minion']] })
  assertEqual(increasedBonus.preview.nextGraveholdDamage, 4, 'Worldsplitter bonus applies on Increased difficulty')
}

function testBlightPreview(): void {
  const game = liveGame('blight_lord')
  const base = getNemesisLivePreview(game)
  assert(base?.mechanic === 'blight', 'Blight preview')
  assertEqual(base.jadeSupply, 6, 'Two-player standard supply starts with six Jades')
  assertEqual(base.position, 1, 'Blight Lord starts on space 1')
  assertEqual(base.advanceNext, 0, 'Track does not advance with 6 Jades')
  assertEqual(base.steps.length, 9, 'Tainted Track has nine spaces')
  game.nemesis.strikeDeck = ['tainted_jade']
  const one = getNemesisLivePreview(game)
  assert(one?.mechanic === 'blight', 'Blight preview with one Jade')
  assertEqual(one.advanceNext, 1, 'One remaining Jade advances once')
  assertEqual(one.nextPosition, 2, 'Advance to space 2')
  game.nemesis.strikeDeck = []
  const empty = getNemesisLivePreview(game)
  assert(empty?.mechanic === 'blight', 'Blight preview with empty supply')
  assertEqual(empty.advanceNext, 2, 'Empty supply advances twice')
  assertEqual(empty.nextRegionId, 'b3', 'Two advances reach space 3')
  assertEqual(empty.nextPosition, 3, 'Next position is 3')
  assertEqual(empty.nextSummary.graveholdDamage, 7, 'Space 3 deals 7 damage to Gravehold')
  assertEqual(empty.emptySupplyFallbackDamage, 1, 'Empty supply gain fallback deals 1 damage')
}

function testBlightForecastMatchesTwoStepAdvance(): void {
  function blightGame(regionId: string, supplyCount: number, hp?: number): GameState {
    const game = liveGame('blight_lord')
    game.nemesis.subBoardTokens = [{ instanceId: 'blight-live', tokenId: 'blight', regionId }]
    game.nemesis.strikeDeck = Array.from({ length: supplyCount }, () => 'tainted_jade')
    game.nemesis.strikeDeckInstanceIds = undefined
    if (hp !== undefined) game.nemesis.hp = hp
    return game
  }
  function startEffects(game: GameState): CardEffect[] {
    const definition = getNemesisDefinition('blight_lord')
    assert(definition, 'Blight Lord definition exists')
    const rules = getNemesisRules(definition.rulesModuleId ?? definition.type)
    assert(rules?.onNemesisTurnStart, 'Blight Lord has a start-of-turn rule')
    return rules.onNemesisTurnStart(game, definition)
  }

  const game = blightGame('b2', 0)
  const preview = getNemesisLivePreview(game)
  assert(preview?.mechanic === 'blight', 'Blight two-step preview')
  assertEqual(preview.advanceNext, 2, 'Empty supply advances two spaces')
  assertEqual(preview.nextPosition, 4, 'Two advances from b2 reach b4')
  assertEqual(preview.nextRegionId, 'b4', 'Final region is b4')
  assertEqual(preview.nextSummary.graveholdDamage, 7, 'Forecast includes the intermediate b3 Gravehold damage')
  assertEqual(preview.steps.find(step => step.id === 'b2')?.current, true, 'Starting step stays current')
  assertEqual(preview.steps.find(step => step.id === 'b3')?.next, true, 'Intermediate traversed step is marked next')
  assertEqual(preview.steps.find(step => step.id === 'b4')?.next, true, 'Landing step is marked next')
  const graveholdBefore = game.gravehold.hp
  resolveAndAnswer(game, startEffects(game))
  assertEqual(game.nemesis.subBoardTokens?.[0]?.regionId, 'b4', 'Actual start-of-turn rule ends on b4')
  assertEqual(graveholdBefore - game.gravehold.hp, preview.nextSummary.graveholdDamage,
    'Forecast Gravehold damage equals the resolved intermediate b3 effect')

  const healGame = blightGame('b6', 0, 50)
  const healPreview = getNemesisLivePreview(healGame)
  assert(healPreview?.mechanic === 'blight', 'Blight two-step heal preview')
  assertEqual(healPreview.nextPosition, 8, 'Two advances from b6 reach b8')
  assertEqual(healPreview.nextSummary.nemesisHeal, 10, 'Forecast includes the intermediate b7 Nemesis heal')
  assertEqual(healPreview.nextSummary.graveholdDamage, 0, 'b8 adds no Gravehold damage')
  resolveAndAnswer(healGame, startEffects(healGame))
  assertEqual(healGame.nemesis.subBoardTokens?.[0]?.regionId, 'b8', 'Actual start-of-turn rule ends on b8')
  assertEqual(healGame.nemesis.hp, 50 + healPreview.nextSummary.nemesisHeal,
    'Forecast Nemesis heal equals the resolved intermediate b7 effect')
}

function testWaywardPreview(): void {
  const game = liveGame('wayward_one')
  const base = getNemesisLivePreview(game, game.players[0]!.id)
  assert(base?.mechanic === 'wayward', 'Wayward preview')
  assertEqual(base.position, 1, 'Wayward One starts at Position I')
  assertEqual(base.nextPosition, 2, 'Next Unleash shifts to Position II')
  assertEqual(base.alignedBreachIndex, 1, 'Position I aligns with Breach 1')
  assertEqual(base.unleashGraveholdDamage, 3, 'Unleash gravehold fallback is 3')
  assertEqual(base.steps.length, 4, 'Position Chart has four positions')
  game.nemesis.subBoardTokens = [{ instanceId: 'wayward-live', tokenId: 'wayward', regionId: 'p4' }]
  const wrapped = getNemesisLivePreview(game, game.players[0]!.id)
  assert(wrapped?.mechanic === 'wayward', 'Wayward preview at Position IV')
  assertEqual(wrapped.position, 4, 'Token on Position IV')
  assertEqual(wrapped.nextPosition, 1, 'Wayward One cycles back to Position I')
}

function gluttonsCheapestPile(game: GameState, remaining: number) {
  const nonEmpty = game.market.piles.filter(pile => pile.remaining > 0)
  const minimumCost = Math.min(...nonEmpty.map(pile => getCard(pile.cardId).cost))
  const cheapest = nonEmpty.filter(pile => getCard(pile.cardId).cost === minimumCost)
  const target = cheapest[0]
  assert(target, 'A cheapest supply pile exists')
  for (const pile of cheapest.slice(1)) pile.remaining = 0
  target.remaining = remaining
  return target
}

function testGluttonsForecastMatchesMultiplayerUnleash(): void {
  const allMages = ['jian', 'brama', 'xaxos', 'adelheim']
  for (const count of [2, 3, 4]) {
    const game = liveGame('prince_of_gluttons', 'standard', allMages.slice(0, count))
    const target = gluttonsCheapestPile(game, 5)
    const preview = getNemesisLivePreview(game)
    assert(preview?.mechanic === 'gluttons', 'Gluttons preview')
    assertEqual(preview.devourAmount, count >= 3 ? 2 : 3, `${count}-player Unleash Devours ${count >= 3 ? 2 : 3}`)
    resolveAndAnswer(game, [{ kind: 'unleash' }])
    assertEqual(target.remaining, 5 - preview.devourAmount, 'Forecast Devours the same number the engine resolves')
  }

  const shortGame = liveGame('prince_of_gluttons', 'standard', allMages.slice(0, 3))
  const target = gluttonsCheapestPile(shortGame, 1)
  const preview = getNemesisLivePreview(shortGame)
  assert(preview?.mechanic === 'gluttons', 'Gluttons shortfall preview')
  assertEqual(preview.cheapestRemaining, 1, 'Cheapest pile has one card')
  assertEqual(preview.shortfall, 1, 'Two-card Devour has a shortfall of one')
  const graveholdBefore = shortGame.gravehold.hp
  resolveAndAnswer(shortGame, [{ kind: 'unleash' }])
  assertEqual(target.remaining, 0, 'The last cheapest card is Devoured')
  assertEqual(graveholdBefore - shortGame.gravehold.hp, preview.shortfall * 2,
    'Forecast shortfall matches resolved Gravehold damage')
}

function testOracleForecastMatchesActual(): void {
  const oracle = liveGame('oracle_of_filth')
  const preview = getNemesisLivePreview(oracle)
  assert(preview?.mechanic === 'oracle', 'Oracle preview')
  assertEqual(preview.vortexDeck, oracle.nemesis.strikeDeck.length, 'Vortex deck forecast equals actual deck size')
  resolveAndAnswer(oracle, [{ kind: 'unleash' }])
  const pupil = oracle.nemesis.playArea.find(card => card.cardId === 'pupil_of_oblivion')
  assert(pupil, 'Pupil is in play')
  assertEqual(pupil.lifeTokens, preview.nextPupilLife, 'Forecast Pupil life equals resolved Unleash life gain')

  const three = liveGame('oracle_of_filth', 'standard', ['jian', 'brama', 'xaxos'])
  const threePreview = getNemesisLivePreview(three)
  assert(threePreview?.mechanic === 'oracle', 'Three-player Oracle preview')
  assertEqual(threePreview.vortexDeck, 6, 'Three-player Vortex starts with six cards')
  assertEqual(threePreview.vortexDeck, three.nemesis.strikeDeck.length, 'Three-player Vortex forecast equals actual deck size')
}

function testTimelessAndProphetForecastMatchActual(): void {
  const timeless = liveGame('the_timeless')
  timeless.nemesis.counters.nemesis = 5
  timeless.nemesis.strikeDeck = []
  timeless.nemesis.strikeDeckInstanceIds = undefined
  timeless.nemesis.strikeDiscard = ['finality', 'finality']
  timeless.nemesis.strikeDiscardInstanceIds = undefined
  const timelessPreview = getNemesisLivePreview(timeless)
  assert(timelessPreview?.mechanic === 'timeless', 'Timeless preview')
  assertEqual(timelessPreview.nextTokens, 6, 'Unleash adds one token from five')
  assertEqual(timelessPreview.shortfall, false, 'Two Finalities cover two summons')
  resolveAndAnswer(timeless, [{ kind: 'unleash' }])
  assertEqual(timeless.nemesis.counters.nemesis, timelessPreview.nextTokens, 'Forecast tokens equal resolved Unleash tokens')

  const short = liveGame('the_timeless')
  short.nemesis.counters.nemesis = 5
  short.nemesis.strikeDiscard = ['finality']
  const shortPreview = getNemesisLivePreview(short)
  assert(shortPreview?.mechanic === 'timeless', 'Timeless shortfall preview')
  assertEqual(shortPreview.shortfall, true, 'Repeated end-turn summoning flags a shortfall when one Finality is missing')

  const prophet = liveGame('twice_dead_prophet')
  prophet.nemesis.counters.nemesis = 5
  const prophetPreview = getNemesisLivePreview(prophet)
  assert(prophetPreview?.mechanic === 'prophet', 'Prophet preview')
  assertEqual(prophetPreview.nextTokens, 6, 'Unleash adds one token to reach six')
  assertEqual(prophetPreview.prophecyReady, true, 'Prophecy is forecast to trigger after the next Unleash')
  resolveAndAnswer(prophet, [{ kind: 'unleash' }])
  assertEqual(prophet.nemesis.counters.nemesis, prophetPreview.nextTokens, 'Forecast tokens equal resolved Unleash tokens')

  const three = liveGame('twice_dead_prophet', 'standard', ['jian', 'brama', 'xaxos'])
  const four = liveGame('twice_dead_prophet', 'standard', ['jian', 'brama', 'xaxos', 'adelheim'])
  const threePreview = getNemesisLivePreview(three)
  const fourPreview = getNemesisLivePreview(four)
  assert(threePreview?.mechanic === 'prophet' && fourPreview?.mechanic === 'prophet', 'Multiplayer Prophet previews')
  assertEqual(threePreview.tokens, 1, 'Three-player Prophet starts with one token')
  assertEqual(fourPreview.tokens, 0, 'Four-player Prophet starts with zero tokens')
}

function testHordeForecastMatchesHybridTagAndLife(): void {
  const game = liveGame('horde_crone')
  game.nemesis.playArea = [
    { cardId: 'horde_hybrid', cardType: 'minion', placedAt: 1, instanceId: 'hyb-live', lifeTokens: 7, minionTag: 'orp' },
    { cardId: 'orp', cardType: 'minion', placedAt: 2, instanceId: 'orp-live', lifeTokens: 2, minionTag: 'orp' },
    { cardId: 'yud', cardType: 'minion', placedAt: 3, instanceId: 'yud-live', lifeTokens: 2, minionTag: 'yud' },
  ]
  const preview = getNemesisLivePreview(game)
  assert(preview?.mechanic === 'horde', 'Horde preview with transformed Hybrid')
  assertEqual(preview.troggsInPlay, 3, 'All transformed troggs are counted')
  assertEqual(preview.troggsByTag.orp, 2, 'Transformed Hybrid counts as its trogg tag, not its card id')
  assertEqual(preview.troggsByTag.yud, 1, 'Yud trogg is counted by tag')
  assertEqual(preview.troggsByTag.zom ?? 0, 0, 'No Zom troggs are counted')
  assertEqual(preview.troggLife, 2, 'Trogg life samples a real trogg definition instead of the Hybrid card')

  const orpCard = getCard('orp') as NemesisCardDef
  const orpEffects = (orpCard.nemesisEffects ?? []).filter(block => block.trigger === 'immediately')
    .flatMap(block => block.effects)
  const graveholdBefore = game.gravehold.hp
  resolveAndAnswer(game, orpEffects)
  assertEqual(preview.troggsByTag.orp, 2, 'Forecast Orp count is two including the Hybrid')
  assertEqual(graveholdBefore - game.gravehold.hp, 2, 'Resolved Orp two-count effect matches the forecast count')

  for (const difficulty of ['standard', 'increased'] as const) {
    const drawGame = liveGame('horde_crone', difficulty)
    drawGame.nemesis.playArea = [{
      cardId: 'horde_hybrid', cardType: 'minion', placedAt: 1, instanceId: 'hyb-draw', lifeTokens: 7, minionTag: 'orp',
    }]
    drawGame.nemesis.strikeDeck = ['orp']
    drawGame.nemesis.strikeDeckInstanceIds = undefined
    drawGame.nemesis.strikeDiscard = []
    drawGame.nemesis.strikeDiscardInstanceIds = undefined
    const drawPreview = getNemesisLivePreview(drawGame)
    assert(drawPreview?.mechanic === 'horde', 'Horde preview before Unleash draw')
    resolveAndAnswer(drawGame, [{ kind: 'unleash' }])
    const drawn = drawGame.nemesis.playArea.find(card => card.cardId === 'orp')
    assert(drawn, 'Unleash draws the Orp into play')
    assertEqual(drawPreview.troggLife, difficulty === 'increased' ? 3 : 2, 'Forecast trogg life follows difficulty')
    assertEqual(drawn.lifeTokens, drawPreview.troggLife, 'Forecast trogg life equals the drawn trogg life')
  }
}

function testOtherPreviews(): void {
  const gluttons = liveGame('prince_of_gluttons')
  const gluttonPreview = getNemesisLivePreview(gluttons)
  assert(gluttonPreview?.mechanic === 'gluttons', 'Gluttons preview')
  assertEqual(gluttonPreview.devourAmount, 3, 'Unleash Devours 3 cards')
  for (const pile of gluttons.market.piles) pile.remaining = 1
  const gluttonShort = getNemesisLivePreview(gluttons)
  assert(gluttonShort?.mechanic === 'gluttons', 'Gluttons shortfall preview')
  assertEqual(gluttonShort.shortfall, 2, 'One-card cheapest pile has a shortfall of 2')
  assertEqual(gluttonShort.topCardId, gluttons.nemesis.strikeDeck[0], 'Top Devoured card is exposed')

  const mask = liveGame('crooked_mask_core')
  const maskPreview = getNemesisLivePreview(mask)
  assert(maskPreview?.mechanic === 'corruption', 'Crooked Mask core preview')
  assert(maskPreview.deckCount > 0, 'Corruption deck starts populated')
  assertEqual(maskPreview.coreRules, true, 'Core rules flag')
  mask.nemesis.corruptionDeck = []
  mask.players[0]!.hand = ['blind_abandon']
  const emptyMask = getNemesisLivePreview(mask)
  assert(emptyMask?.mechanic === 'corruption', 'Empty Corruption deck preview')
  assertEqual(emptyMask.nextEmpty, true, 'Empty Corruption deck is flagged')
  assertEqual(emptyMask.emptyDamage, 2, 'Empty Corruption Unleash deals 2 to Gravehold')
  assertEqual(emptyMask.heldByPlayers, 1, 'Held corruptions are counted')

  const oracle = liveGame('oracle_of_filth')
  const oraclePreview = getNemesisLivePreview(oracle)
  assert(oraclePreview?.mechanic === 'oracle', 'Oracle preview')
  assertEqual(oraclePreview.pupilInPlay, true, 'Pupil starts in play')
  assertEqual(oraclePreview.pupilLife, 2, 'Pupil starts at 2 life')
  assertEqual(oraclePreview.unleashLifeGain, 4, 'Unleash gives the Pupil 4 life')
  assertEqual(oraclePreview.nextPupilLife, 6, 'Forecast Pupil life')
  assertEqual(oraclePreview.expungeThreshold, 13, 'Expunge threshold comes from the card definition')
  assertEqual(oraclePreview.damageOnlyCardId, 'vortex_blast', 'Only Vortex Blast damages the Oracle')
  oracle.nemesis.playArea[0]!.lifeTokens = 13
  const expunge = getNemesisLivePreview(oracle)
  assert(expunge?.mechanic === 'oracle', 'Oracle expunge preview')
  assertEqual(expunge.expungePending, true, 'Expunge threshold flagged')

  const timeless = liveGame('the_timeless')
  const timelessPreview = getNemesisLivePreview(timeless)
  assert(timelessPreview?.mechanic === 'timeless', 'Timeless preview')
  assertEqual(timelessPreview.threshold, 3, 'Timeless summons at 3 tokens')
  assertEqual(timelessPreview.finalityAvailable, 8, 'Finality pile starts with 8 cards')
  timeless.nemesis.counters.nemesis = 3
  timeless.nemesis.strikeDiscard = []
  const noFinality = getNemesisLivePreview(timeless)
  assert(noFinality?.mechanic === 'timeless', 'Timeless shortfall preview')
  assertEqual(noFinality.shortfall, true, 'No Finality flagged as a shortfall')

  const prophet = liveGame('twice_dead_prophet')
  const prophetPreview = getNemesisLivePreview(prophet)
  assert(prophetPreview?.mechanic === 'prophet', 'Prophet preview')
  assertEqual(prophetPreview.threshold, 6, 'Prophecy triggers at 6 tokens')
  assertEqual(prophetPreview.tokens, 2, 'Prophet starts with 2 tokens')
  assertEqual(prophetPreview.healOnUnleash, 2, 'Unleash heals 2')
  assertEqual(prophetPreview.nextTokens, 3, 'Forecast tokens after Unleash')
  prophet.nemesis.counters.nemesis = 6
  const ready = getNemesisLivePreview(prophet)
  assert(ready?.mechanic === 'prophet', 'Prophet ready preview')
  assertEqual(ready.prophecyReady, true, 'Ready Prophecy flagged')

  const horde = liveGame('horde_crone')
  const hordePreview = getNemesisLivePreview(horde)
  assert(hordePreview?.mechanic === 'horde', 'Horde preview')
  assertEqual(hordePreview.troggsInPlay, 1, 'Starting Trogg is in play')
  assertEqual(hordePreview.troggLife, 2, 'Standard Troggs have 2 life')
  assertEqual(hordePreview.troggDeck, 11, 'Trogg deck starts with 11 cards')
  horde.nemesis.strikeDeck = []
  horde.nemesis.strikeDiscard = ['orp']
  const shuffle = getNemesisLivePreview(horde)
  assert(shuffle?.mechanic === 'horde', 'Horde shuffle preview')
  assertEqual(shuffle.shuffleBeforeDraw, true, 'Empty Trogg deck shuffles its discard')
  const increasedHorde = getNemesisLivePreview(liveGame('horde_crone', 'increased'))
  assert(increasedHorde?.mechanic === 'horde', 'Increased Horde preview')
  assertEqual(increasedHorde.troggLife, 3, 'Increased Troggs have 3 life')

  const unknown = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne', 'standard'))
  unknown.nemesis.type = 'unknown_type'
  assertEqual(getNemesisLivePreview(unknown), null, 'Unknown Nemesis type returns null')
}

testAllTypesPreview()
testQueenPreview()
testQueenForecastMatchesResolvedUnleashAndSwarm()
testRagebornePreview()
testTerrorPreview()
testTerrorForecastMatchesWorldsplitter()
testBlightPreview()
testBlightForecastMatchesTwoStepAdvance()
testWaywardPreview()
testGluttonsForecastMatchesMultiplayerUnleash()
testOracleForecastMatchesActual()
testTimelessAndProphetForecastMatchActual()
testHordeForecastMatchesHybridTagAndLife()
testOtherPreviews()

console.log('Nemesis live preview tests passed')
