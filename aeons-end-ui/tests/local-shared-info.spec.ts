import { expect, test, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  createMatch: (config: unknown, seed?: number) => Record<string, any>
}
const projection = require(path.resolve(testDir, '../../aeons-end-server/projection.cjs')) as {
  projectBoard: (game: Record<string, any>, seatIndex: number) => Record<string, any>
  projectCardEvents: (game: Record<string, any>, batch: Record<string, any>, seatIndex: number) => Record<string, any>
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

async function localSnapshot(page: Page) {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const { createLocalBattleAdapter } = await import('/src/game/battle-board/local-adapter.ts')
    const api = useGame()
    const adapter = createLocalBattleAdapter(api as any)
    return {
      view: JSON.parse(JSON.stringify(adapter.view)) as Record<string, any>,
      seatIndex: adapter.seatIndex,
      selectedPlayer: api.state.selectedPlayer,
      motion: api.state.cardMotionBatchActive === true,
    }
  })
}

async function waitLocalIdle(page: Page) {
  await expect.poll(async () => (await localSnapshot(page)).motion, { timeout: 15_000 }).toBe(false)
}

function paritySave(game: Record<string, any>) {
  return {
    formatVersion: 4,
    id: 'local-shared-info',
    name: 'Local Shared Info',
    mageTypes: ['jian', 'brama'],
    players: ['Jian', 'Brama'],
    nemesisDefinitionId: game.nemesis.definitionId,
    nemesisType: game.nemesis.type,
    round: game.round,
    turn: game.turnOrderDiscard.length,
    currentTurn: game.currentTurn,
    createdAt: 1,
    updatedAt: 2,
    game,
    phase: 'main',
    selectedPlayer: game.players[0].id,
    discardRemaining: [],
    undoStack: [],
  }
}

test('local board shares teammate hand and ordered discards while hot-seat and hidden boundaries stay intact', async ({ browser }) => {
  test.setTimeout(90_000)
  const prepared = match.createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 111)
  const game = prepared.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesisResolution = null
  game.currentTurn = game.players[0].id
  game.currentPhase = 'main'
  game.players[0].hand = ['crystal', 'crystal', 'spark', 'buried_light', 'moonstone_shard']
  game.players[0].discard = ['spark', 'moonstone_shard', 'crystal']
  game.players[1].hand = ['buried_light', 'crystal', 'crystal', 'crystal', 'crystal']
  game.players[1].discard = ['crystal', 'buried_light']
  game.players[0].breaches[0].prepSpells = ['immolate']
  game.players[0].breaches[0].preppedSpellFaceDown = [true]

  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await page.addInitScript(saved => {
      localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved]))
    }, paritySave(clone(game)))
    await page.goto('/?main-menu=1&lang=en')
    await page.getByRole('button', { name: /Load Saved Game/ }).click()
    await page.locator('.main-menu__save-load').first().click()
    await expect(page.locator('[data-battle-board]')).toHaveAttribute('data-battle-mode', 'local')
    await waitLocalIdle(page)

    const initial = await localSnapshot(page)
    expect(initial.seatIndex).toBe(0)
    const serverBoard = projection.projectBoard(clone(game), 0)
    const { actions: _actions, ...localBoard } = initial.view
    expect(localBoard).toEqual(serverBoard)
    expect(initial.view.players[0].hand).toEqual(game.players[0].hand)
    expect(initial.view.players[0].discard).toEqual(['spark', 'moonstone_shard', 'crystal'])
    expect(initial.view.players[1].hand).toEqual(game.players[1].hand)
    expect(initial.view.players[1].discard).toEqual(['crystal', 'buried_light'])
    expect(initial.view.players[0].handCount).toBe(5)
    expect(initial.view.players[0].discardCount).toBe(3)
    expect(initial.view.players[1].handCount).toBe(5)
    expect(initial.view.players[1].discardCount).toBe(2)
    expect(initial.view.players[0].breaches[0].preppedSpells).toEqual(['unknown'])
    const initialJson = JSON.stringify(initial.view)
    expect(initialJson).not.toContain('immolate')
    expect(initialJson).not.toContain('instanceId')
    expect(initialJson).not.toContain('preppedSpellFaceDown')
    expect(initialJson).not.toContain('rngState')
    expect(initialJson).not.toContain('seed')
    expect(initial.view.nemesis).not.toHaveProperty('deck')
    expect(initial.view.nemesis).not.toHaveProperty('discard')
    expect(initial.view.nemesis).not.toHaveProperty('strikeDeck')
    expect(initial.view.players[0]).not.toHaveProperty('deck')

    // Hot-seat switch to Brama: shared data stays identical, actions and own hand follow the selected seat.
    await page.locator('[data-player-control-id="wave1_BRAMA"]').click()
    await waitLocalIdle(page)
    const switched = await localSnapshot(page)
    expect(switched.seatIndex).toBe(1)
    expect(switched.selectedPlayer).toBe('wave1_BRAMA')
    const { actions: switchedActions, ...switchedBoard } = switched.view
    expect(switchedBoard).toEqual(projection.projectBoard(clone(game), 1))
    expect(switchedActions).toEqual([])
    expect(_actions.some((action: { type: string }) => action.type === 'play')).toBe(true)
    await expect(page.locator('[data-battle-hand] .hand-card-entry [data-battle-card-id="buried_light"]')).toHaveCount(1)

    // Switch back to the active seat and keep the original hand click interaction.
    await page.locator('[data-player-control-id="wave1_JIAN"]').click()
    await waitLocalIdle(page)
    await page.locator('[data-battle-hand] .hand-card-entry [data-battle-card-id="crystal"]').first().click()
    await expect.poll(async () => (await localSnapshot(page)).view.players[0].playedThisTurn).toEqual(['crystal'])
    await waitLocalIdle(page)
    const afterPlay = await localSnapshot(page)
    expect(afterPlay.view.players[0].hand).toEqual(['crystal', 'spark', 'buried_light', 'moonstone_shard'])
    expect(afterPlay.view.players[0].discard).toEqual(['spark', 'moonstone_shard', 'crystal'])
    expect(afterPlay.view.players[1].hand).toEqual(game.players[1].hand)
    expect(afterPlay.view.players[1].discard).toEqual(['crystal', 'buried_light'])
  } finally {
    await context.close()
  }
})

test('local card-event visibility matches the online shared contract for hands, discards, temporary zones and hidden cards', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/?main-menu=1&lang=en')
  const prepared = match.createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 7)
  const game = clone(prepared.game) as Record<string, any>
  const [jian, brama] = game.players
  jian.breaches[0].prepSpells = ['immolate', 'spark']
  jian.breaches[0].preppedSpellFaceDown = [true, false]
  jian.breaches[0].preppedSpellInstanceIds = ['inst-secret', 'inst-open']
  const batch = {
    seq: 7,
    actorSeat: 0,
    events: [
      {
        kind: 'move', reason: 'discard', cardId: 'buried_light', instanceId: 'inst-bh',
        source: { zone: 'hand', zoneId: `player:${brama.id}:hand`, ownerId: brama.id },
        destination: { zone: 'discard', zoneId: `player:${brama.id}:discard`, ownerId: brama.id },
      },
      {
        kind: 'move', reason: 'discard_cost', cardId: 'crystal', instanceId: 'inst-jh',
        source: { zone: 'hand', zoneId: `player:${jian.id}:hand`, ownerId: jian.id },
        destination: { zone: 'discard', zoneId: `player:${jian.id}:discard`, ownerId: jian.id },
      },
      {
        kind: 'move', reason: 'buy', cardId: 'spark', instanceId: 'inst-buy',
        source: { zone: 'supply', zoneId: 'supply:0', ownerId: null },
        destination: { zone: 'discard', zoneId: `player:${jian.id}:discard`, ownerId: jian.id },
      },
      {
        kind: 'temporary', reason: 'reveal', cardId: 'spark', instanceId: 'inst-rev',
        destination: { zone: 'temporary', zoneId: `temporary:deck_reveal:${brama.id}`, ownerId: brama.id },
      },
      {
        kind: 'temporary', reason: 'effect', cardId: 'crystal', instanceId: 'inst-corrupt',
        destination: { zone: 'temporary', zoneId: 'temporary:corruption_pending', ownerId: null },
      },
      {
        kind: 'move', reason: 'cast_spell', cardId: 'immolate', instanceId: 'inst-secret',
        destination: { zone: 'breach', zoneId: `player:${jian.id}:breach:1`, ownerId: jian.id },
      },
      {
        kind: 'move', reason: 'prep_spell', cardId: 'spark', instanceId: 'inst-open',
        destination: { zone: 'breach', zoneId: `player:${jian.id}:breach:1`, ownerId: jian.id },
      },
      {
        kind: 'move', reason: 'return', cardId: 'crystal', instanceId: 'inst-deck',
        source: { zone: 'played_this_turn', zoneId: `player:${jian.id}:played_this_turn`, ownerId: jian.id },
        destination: { zone: 'deck', zoneId: `player:${jian.id}:deck`, ownerId: jian.id },
      },
      {
        kind: 'reveal', reason: 'reveal', cardId: 'buried_light', instanceId: 'inst-inhand',
        zone: { zone: 'temporary', zoneId: `temporary:in_hand:${brama.id}`, ownerId: brama.id },
      },
      {
        kind: 'create', reason: 'nemesis_turn', cardId: 'haze_spewer', instanceId: 'inst-nemesis',
        destination: { zone: 'nemesis_deck', zoneId: 'nemesis:deck', ownerId: null },
      },
    ],
    feedback: {
      health: [{ kind: 'damage', targetId: brama.id, amount: 1 }],
      charge: [{ playerId: jian.id, amount: 1 }],
    },
  }
  for (const seatIndex of [0, 1]) {
    const server = projection.projectCardEvents(clone(game), clone(batch), seatIndex)
    const local = await page.evaluate(async ({ gameState, eventBatch, seat }) => {
      const events = await import('/src/game/battle-board/card-events.ts')
      return events.projectLocalCardEvents(gameState, eventBatch.events, {
        seq: eventBatch.seq,
        seatIndex: seat,
        actorSeat: eventBatch.actorSeat,
        feedback: eventBatch.feedback,
      }) as Record<string, any>
    }, { gameState: game, eventBatch: batch, seat: seatIndex })
    expect(local).toEqual(server)
    expect(local.events).toHaveLength(batch.events.length)
    expect(local.events[0]).toMatchObject({ cardId: 'buried_light' })
    expect(local.events[0]).not.toHaveProperty('hidden')
    expect(local.events[1]).toMatchObject({ cardId: 'crystal' })
    expect(local.events[2]).toMatchObject({ cardId: 'spark' })
    expect(local.events[3]).toMatchObject({ cardId: 'spark' })
    expect(local.events[4]).toMatchObject({ cardId: 'crystal' })
    expect(local.events[5]).toMatchObject({ hidden: true })
    expect(local.events[5]).not.toHaveProperty('cardId')
    expect(local.events[6]).toMatchObject({ cardId: 'spark' })
    expect(local.events[7]).toMatchObject({ hidden: true })
    expect(local.events[7]).not.toHaveProperty('cardId')
    expect(local.events[8]).toMatchObject({ cardId: 'buried_light' })
    expect(local.events[9]).toMatchObject({ hidden: true })
    expect(local.events[9]).not.toHaveProperty('cardId')
  }
})
