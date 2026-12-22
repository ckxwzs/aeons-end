import { createGame } from '../engine'
import { beginReplay, replayTo } from '../engine/replay'
import {
  BASIC_NEMESIS_CARDS_BY_TIER,
  WAVE1_BASIC_NEMESIS_CARDS_BY_TIER,
  WAVE9_BASIC_NEMESIS_CARDS_BY_TIER,
  createMultiPlayerScenario,
  getCard,
} from '../data'
import type { NemesisCardDef, ScenarioConfig } from '../types'

declare const console: { log(...messages: unknown[]): void }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message}: expected ${String(expected)}, got ${String(actual)}`)
}

type Tier = 1 | 2 | 3
type BasicPool = Record<Tier, string[]>

function copyPool(pool: BasicPool): BasicPool {
  return { 1: [...pool[1]], 2: [...pool[2]], 3: [...pool[3]] }
}

function poolIds(pool: BasicPool): Set<string> {
  return new Set([...pool[1], ...pool[2], ...pool[3]])
}

const ALL_BASIC_IDS = new Set([
  ...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[1], ...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[2], ...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[3],
  ...WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[1], ...WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[2], ...WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[3],
])

function basicCardsInDeck(game: ReturnType<typeof createGame>): string[] {
  return game.nemesis.deck.filter(cardId => ALL_BASIC_IDS.has(cardId))
}

function assertDeckUsesPool(
  scenario: ScenarioConfig,
  pool: BasicPool,
  playerCount: 2 | 3 | 4,
): void {
  const game = createGame(scenario)
  const basics = basicCardsInDeck(game)
  const allowed = poolIds(pool)
  assert(basics.every(cardId => allowed.has(cardId)), `Player count ${playerCount} basic cards stay inside the configured pool`)
  const expectedCounts = {
    2: { 1: 3, 2: 5, 3: 7 },
    3: { 1: 5, 2: 6, 3: 7 },
    4: { 1: 8, 2: 7, 3: 7 },
  }[playerCount]
  for (const tier of [1, 2, 3] as const) {
    const count = basics.filter(cardId => (getCard(cardId) as NemesisCardDef).tier === tier).length
    assertEqual(count, expectedCounts[tier], `Player count ${playerCount} Tier ${tier} basic count`)
  }
  const replay = beginReplay(game)
  assert(replay.scenario.basicNemesisPool !== undefined, 'Replay serializes the Basic Nemesis pool')
  const replayed = replayTo(JSON.parse(JSON.stringify(replay)))
  assertEqual(JSON.stringify(replayed), JSON.stringify(game), `Player count ${playerCount} replays with the serialized pool`)
}

function testPooledDecksByPlayerCount(): void {
  const mageSets = [
    ['jian', 'brama'],
    ['jian', 'brama', 'xaxos'],
    ['jian', 'brama', 'xaxos', 'adelheim'],
  ] as const
  const pools: Array<[string, BasicPool]> = [
    ['wave1', WAVE1_BASIC_NEMESIS_CARDS_BY_TIER],
    ['wave9', WAVE9_BASIC_NEMESIS_CARDS_BY_TIER],
    ['mixed', BASIC_NEMESIS_CARDS_BY_TIER],
  ]
  for (const [label, pool] of pools) {
    for (const mages of mageSets) {
      const playerCount = mages.length as 2 | 3 | 4
      const scenario = createMultiPlayerScenario([...mages], 'rageborne', 'standard', 123 + playerCount)
      scenario.basicNemesisPool = copyPool(pool)
      assertDeckUsesPool(scenario, pool, playerCount)
    }
  }
  assert(!WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[3].includes('obliterate_btb'), 'Wave 1 pool excludes Beyond the Breach reprints')
  assert(!WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[3].includes('obliterate'), 'Wave 9 pool excludes Wave 1 cards')
  assertEqual(
    BASIC_NEMESIS_CARDS_BY_TIER[3].filter(cardId => cardId === 'obliterate' || cardId === 'obliterate_btb').join(','),
    'obliterate_btb',
    'The mixed pool keeps the Beyond the Breach Obliterate reprint once',
  )
  assertEqual(
    BASIC_NEMESIS_CARDS_BY_TIER[3].join(','),
    [...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[3].filter(cardId => cardId !== 'obliterate'), ...WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[3]].join(','),
    'The mixed pool preserves the original deduplicated order',
  )
}

function testMixedPoolKeepsSeedOrder(): void {
  const cases: Array<{ mages: string[]; seed: number }> = [
    { mages: ['jian', 'brama'], seed: 41 },
    { mages: ['jian', 'brama', 'xaxos'], seed: 42 },
    { mages: ['jian', 'brama', 'xaxos', 'adelheim'], seed: 43 },
  ]
  for (const { mages, seed } of cases) {
    const legacyScenario = createMultiPlayerScenario(mages, 'rageborne', 'standard', seed)
    const mixedScenario = createMultiPlayerScenario(mages, 'rageborne', 'standard', seed)
    mixedScenario.basicNemesisPool = copyPool(BASIC_NEMESIS_CARDS_BY_TIER)
    const legacy = createGame(legacyScenario)
    const mixed = createGame(mixedScenario)
    assertEqual(legacy.scenario.basicNemesisPool, undefined, 'Legacy scenarios keep the original shape')
    assertEqual(
      mixed.nemesis.deck.join(','),
      legacy.nemesis.deck.join(','),
      `Mixed pool keeps the legacy seed order for ${mages.length} players`,
    )
  }
}

function testMarketOnlyScenarioUnaffected(): void {
  const legacy = createGame(createMultiPlayerScenario(['jian'], 'rageborne', 'standard', 77))
  const marketOnlyScenario = createMultiPlayerScenario(
    ['jian'],
    'rageborne',
    'standard',
    77,
    { mode: 'template1', slots: [], sets: ['wave1'] },
  )
  assertEqual(marketOnlyScenario.basicNemesisPool, undefined, 'A market-only toggle does not add a Basic Nemesis pool')
  const marketOnly = createGame(marketOnlyScenario)
  assertEqual(
    marketOnly.nemesis.deck.join(','),
    legacy.nemesis.deck.join(','),
    'A market-only toggle keeps the original mixed Basic Nemesis deck',
  )
  const replay = beginReplay(marketOnly)
  assertEqual(replay.scenario.basicNemesisPool, undefined, 'A market-only replay keeps the original scenario shape')
  const replayed = replayTo(JSON.parse(JSON.stringify(replay)))
  assertEqual(JSON.stringify(replayed), JSON.stringify(marketOnly), 'A market-only game replays without a pool field')
}

function testVisiblePoolOmitsTrinketDeck(): void {
  const scenario = createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7)
  scenario.basicNemesisPool = copyPool(WAVE1_BASIC_NEMESIS_CARDS_BY_TIER)
  const game = createGame(scenario)
  assertEqual(game.trinketDeck?.length, 0, 'A visible Wave 1 pool setup omits the Wave 9 Trinket deck')
  assertEqual(game.trinketDeckInstanceIds?.length, 0, 'An omitted Trinket deck creates no card instances')
  assertEqual(
    Object.values(game.cardInstanceStates ?? {}).some(state => state.cardId.endsWith('_trinket')),
    false,
    'An omitted Trinket deck registers no Trinket card instance state',
  )
  const repeat = createGame(JSON.parse(JSON.stringify(scenario)))
  assertEqual(JSON.stringify(repeat), JSON.stringify(game), 'The same visible seed reproduces the same setup')

  const wave9Scenario = createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7)
  wave9Scenario.basicNemesisPool = copyPool(WAVE9_BASIC_NEMESIS_CARDS_BY_TIER)
  assertEqual(createGame(wave9Scenario).trinketDeck?.length, 13, 'A Wave 9 pool keeps the internal Trinket deck')

  const optedIn = createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7)
  optedIn.basicNemesisPool = copyPool(WAVE1_BASIC_NEMESIS_CARDS_BY_TIER)
  optedIn.includeTrinketDeck = true
  assertEqual(createGame(optedIn).trinketDeck?.length, 13, 'Explicit opt-in still builds the internal Trinket deck')

  const legacy = createGame(createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7))
  assertEqual(legacy.trinketDeck?.length, 13, 'Legacy replay scenarios keep their historical Trinket deck')
}

testPooledDecksByPlayerCount()
testMixedPoolKeepsSeedOrder()
testMarketOnlyScenarioUnaffected()
testVisiblePoolOmitsTrinketDeck()
console.log('Season 1 Basic Nemesis pool tests passed')
