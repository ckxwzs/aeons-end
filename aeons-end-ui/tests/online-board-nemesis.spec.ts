import { expect, test, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  createMatch: (config: unknown, seed?: number) => Record<string, unknown>
  apply: (...args: unknown[]) => unknown
  project: (...args: unknown[]) => unknown
}
const { startServer } = require(path.resolve(testDir, '../../aeons-end-server/server.cjs')) as {
  startServer: (options: Record<string, unknown>) => Promise<{
    port: number
    url: string
    close: () => Promise<void>
  }>
}

interface StateFrame {
  type: 'state'
  roomCode: string
  seatIndex: number
  seq: number
  view: {
    players: Array<Record<string, unknown>>
    nemesis: Record<string, unknown>
    choice?: Record<string, unknown>
    actions: Array<{ type: string; args: unknown[] }>
    [key: string]: unknown
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function captureStates(page: Page): StateFrame[] {
  const states: StateFrame[] = []
  page.on('websocket', socket => {
    socket.on('framereceived', event => {
      const payload = typeof event.payload === 'string'
        ? event.payload
        : Buffer.from(event.payload).toString('utf8')
      try {
        const parsed = JSON.parse(payload) as { type?: string }
        if (parsed && parsed.type === 'state') states.push(parsed as StateFrame)
      } catch {
        // Ignore non-JSON frames.
      }
    })
  })
  return states
}

function lastState(states: StateFrame[], roomCode: string): StateFrame | undefined {
  for (let index = states.length - 1; index >= 0; index -= 1) {
    if (states[index].roomCode === roomCode) return states[index]
  }
  return undefined
}

async function boardSeq(page: Page): Promise<string> {
  return (await page.locator('[data-online-board]').getAttribute('data-seq')) ?? ''
}

async function expectBothSeq(zhPage: Page, enPage: Page, seq: number) {
  await expect.poll(async () => [await boardSeq(zhPage), await boardSeq(enPage)])
    .toEqual([String(seq), String(seq)])
}

async function openRoom(browser: Parameters<Parameters<typeof test>[1]>[0]['browser'], prepared: Record<string, unknown>) {
  const handle = await startServer({
    port: 0,
    ...match,
    createMatch: () => clone(prepared),
  })
  const zhContext = await browser.newContext()
  const enContext = await browser.newContext()
  const zhPage = await zhContext.newPage()
  const enPage = await enContext.newPage()
  const zhStates = captureStates(zhPage)
  const enStates = captureStates(enPage)
  const onlineQuery = `&onlineWs=${encodeURIComponent(handle.url)}`
  await zhPage.goto(`/?main-menu=1&lang=zh${onlineQuery}`)
  await enPage.goto(`/?main-menu=1&lang=en${onlineQuery}`)
  await zhPage.locator('[data-online-open]').click()
  await zhPage.locator('[data-online-create]').click()
  await expect(zhPage.locator('[data-online-room-code]')).toBeVisible()
  const roomCode = (await zhPage.locator('[data-online-room-code]').textContent())?.trim() ?? ''
  await enPage.locator('[data-online-open]').click()
  await enPage.locator('[data-online-code]').fill(roomCode)
  await enPage.locator('[data-online-join]').click()
  await expect(zhPage.locator('[data-online-board]')).toHaveAttribute('data-seq', '0')
  await expect(enPage.locator('[data-online-board]')).toHaveAttribute('data-seq', '0')
  return {
    handle, zhContext, enContext, zhPage, enPage, roomCode, zhStates, enStates,
  }
}

function queenDistributionState(): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['jian', 'brama'], nemesis: 'carapace_queen', difficulty: 'standard', expansions: ['aeons_end'],
  }, 7)
  const game = state.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesisResolution = null
  const player = game.players[0]
  game.currentTurn = player.id
  game.currentPhase = 'casting'
  game.nemesis.subBoardTokens = [
    { instanceId: 'queen-husk-1', tokenId: 'husk', regionId: 'h1', lifeTokens: 1, maxLifeTokens: 1 },
    { instanceId: 'queen-husk-2', tokenId: 'husk', regionId: 'h2', lifeTokens: 1, maxLifeTokens: 1 },
    { instanceId: 'queen-husk-3', tokenId: 'husk', regionId: 'h3', lifeTokens: 1, maxLifeTokens: 1 },
  ]
  const promptParams = { amount: 2, cost: 1, token: 'husk' }
  const awaiting = {
    kind: 'choose_optional',
    prompt: 'Suffer 1 damage to distribute the damage among husks?',
    promptKey: 'engine.queen.distributeHuskDamage.prompt',
    promptParams,
    effects: [{ kind: 'distribute_sub_board_token_damage', playerId: player.id, amount: 2 }],
  }
  game.pendingDecision = {
    id: 'queen-optional-split',
    kind: 'choose_optional',
    prompt: awaiting.prompt,
    promptKey: awaiting.promptKey,
    promptParams,
    accept: { id: 'accept', label: 'Yes', labelKey: 'engine.option.yes' },
    skip: { id: 'skip', label: 'No', labelKey: 'engine.option.no' },
  }
  game.pendingEffect = {
    sourcePlayerId: player.id,
    effectPlayerId: player.id,
    sourceCardId: 'lava_tendril',
    remainingEffects: [],
    awaiting,
  }
  return state
}

function timelessState(): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['inco', 'qu'], nemesis: 'the_timeless', difficulty: 'standard',
    expansions: ['beyond_the_breach', 'the_surface'],
  }, 7)
  const game = state.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesisResolution = null
  game.currentTurn = game.players[0].id
  game.currentPhase = 'main'
  return state
}

function corruptionPromptState(): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['nook', 'indira'], nemesis: 'crooked_mask', difficulty: 'standard',
    expansions: ['beyond_the_breach'],
  }, 7)
  const game = state.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  const player = game.players[0]
  game.currentTurn = player.id
  game.currentPhase = 'casting'
  const corruptionId = 'blind_abandon_btb'
  player.hand = [corruptionId, ...(player.hand as string[]).slice(0, 4)]
  game.pendingDecision = {
    id: 'corruption-choice',
    kind: 'select_cards',
    source: 'hand',
    candidates: [{
      playerId: player.id,
      zone: 'hand',
      index: 0,
      cardId: corruptionId,
      cardName: 'Blind Abandon (Beyond the Breach)',
    }],
    min: 1,
    max: 1,
    prompt: 'Choose a Corruption in hand to resolve before Casting',
    promptKey: 'engine.prompt.resolveCorruptionBeforeCasting',
  }
  return state
}


function prophetState(): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['nook', 'indira'], nemesis: 'twice_dead_prophet', difficulty: 'standard',
    expansions: ['beyond_the_breach'],
  }, 7)
  const game = state.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesisResolution = null
  game.currentTurn = game.players[0].id
  game.currentPhase = 'main'
  game.nemesis.playArea = [{
    cardId: 'prophecy_of_fire',
    cardType: 'power',
    placedAt: 3,
    instanceId: 'prophecy-instance',
    powerTokens: 3,
    underCards: ['deathless_return'],
  }]
  return state
}

function waywardState(): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['malastar', 'brama'], nemesis: 'wayward_one', difficulty: 'standard',
    expansions: ['aeons_end', 'the_nameless'],
  }, 7)
  const game = state.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  const player = game.players[0]
  game.currentTurn = player.id
  game.currentPhase = 'casting'
  game.pendingDecision = {
    id: 'wayward-choice',
    kind: 'choose_one',
    prompt: 'Choose the Wayward One effect',
    promptKey: 'engine.wayward.unleash.prompt',
    options: [
      {
        id: 'discard_aligned',
        label: 'Any player discards an aligned spell',
        labelKey: 'engine.wayward.unleash.discardAligned',
      },
      {
        id: 'gravehold',
        label: 'Gravehold suffers 3 damage',
        labelKey: 'engine.wayward.unleash.gravehold',
      },
    ],
  }
  return state
}

function rageborneState(): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard',
    expansions: ['aeons_end'],
  }, 7)
  const game = state.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesisResolution = null
  game.currentTurn = game.players[0].id
  game.currentPhase = 'main'
  return state
}

test('Carapace Queen husk track, localized split prompt and divided damage allocation work online', async ({ browser }) => {
  test.setTimeout(60_000)
  const ctx = await openRoom(browser, queenDistributionState())
  const { zhPage, enPage, zhContext, enContext, zhStates, enStates } = ctx
  try {
    const board = zhPage.locator('[data-online-nemesis] .nemesis-sub-board')
    await expect(board).toBeVisible()
    await expect(board.locator('.nemesis-sub-board-token-anchor')).toHaveCount(3)
    await expect(board.locator('[data-sub-board-token-count="husk"]')).toContainText('3')
    await expect(zhPage.locator('[data-online-prompt]')).toContainText('承受 1 点伤害，将本次伤害分配给多只幼虫？')
    await expect(zhPage.locator('[data-online-prompt]')).not.toContainText(/engine\.prompt/)
    await expect(enPage.locator('[data-online-prompt]')).toHaveCount(0)

    await zhPage.locator('[data-online-decision] button', { hasText: '接受' }).click()
    await expectBothSeq(zhPage, enPage, 1)
    const allocateView = lastState(zhStates, ctx.roomCode)?.view.choice
    expect(allocateView).toMatchObject({ kind: 'allocate_divided_damage', total: 2, remaining: 0 })
    expect(zhPage.locator('[data-online-prompt]')).toContainText('核对已分配的 2 点伤害')
    await expect(board.locator('.damage-allocation-badge')).toHaveCount(2)

    await board.locator('[data-sub-board-region-id="h1"]').click()
    await expectBothSeq(zhPage, enPage, 2)
    const afterRemove = lastState(zhStates, ctx.roomCode)?.view.choice
    expect(afterRemove).toMatchObject({ kind: 'allocate_divided_damage', remaining: 1 })
    await expect(board.locator('.damage-allocation-badge')).toHaveCount(1)

    await board.locator('[data-sub-board-region-id="h3"]').click()
    await expectBothSeq(zhPage, enPage, 3)
    const afterAdd = lastState(zhStates, ctx.roomCode)?.view.choice
    expect(afterAdd).toMatchObject({ kind: 'allocate_divided_damage', remaining: 0 })
    await expect(board.locator('.damage-allocation-badge')).toHaveCount(2)

    await zhPage.locator('[data-online-decision] button', { hasText: '确认伤害分配' }).click()
    await expectBothSeq(zhPage, enPage, 4)
    expect(lastState(zhStates, ctx.roomCode)?.view.choice).toBeUndefined()
    await expect(board.locator('.nemesis-sub-board-token-anchor')).toHaveCount(1)
    expect(lastState(enStates, ctx.roomCode)?.view.choice).toBeUndefined()
  } finally {
    await zhContext.close()
    await enContext.close()
    await ctx.handle.close()
  }
})

test('online board displays public counters and named Finality piles for The Timeless', async ({ browser }) => {
  test.setTimeout(60_000)
  const ctx = await openRoom(browser, timelessState())
  const { zhPage, enPage, zhContext, enContext } = ctx
  try {
    await expect(zhPage.locator('[data-online-nemesis-counter="nemesis"]')).toContainText('天罚')
    await expect(zhPage.locator('[data-online-nemesis-counter="nemesis"]')).toContainText('0')
    await expect(zhPage.locator('[data-online-specific-deck-label]')).toContainText('放逐牌堆：1')
    await expect(zhPage.locator('[data-online-specific-discard-label]')).toContainText('终局牌堆：8')
    await expect(zhPage.locator('[data-online-specific-discard] .ob-pile__count')).toHaveText('8')
    await expect(enPage.locator('[data-online-specific-discard-label]')).toContainText('Finality pile: 8')
  } finally {
    await zhContext.close()
    await enContext.close()
    await ctx.handle.close()
  }
})

test('online board localizes Crooked Mask corruption prompts and shows the Corruption deck count', async ({ browser }) => {
  test.setTimeout(60_000)
  const ctx = await openRoom(browser, corruptionPromptState())
  const { zhPage, enPage, zhContext, enContext } = ctx
  try {
    await expect(zhPage.locator('[data-online-specific-deck-label]')).toContainText('腐化牌库：11')
    await expect(zhPage.locator('[data-online-prompt]')).toContainText('选择一张手牌中的腐化牌，在施放阶段前结算')
    await expect(zhPage.locator('[data-online-decision] button')).toContainText('盲目放纵')
    await expect(enPage.locator('[data-online-prompt]')).toHaveCount(0)
  } finally {
    await zhContext.close()
    await enContext.close()
    await ctx.handle.close()
  }
})

test('online board shows Rageborne Fury, Twice-Dead Prophet Prophecy state, and Wayward One options in Chinese', async ({ browser }) => {
  test.setTimeout(90_000)
  const rage = await openRoom(browser, rageborneState())
  try {
    await expect(rage.zhPage.locator('[data-online-nemesis-counter="fury"]')).toContainText('愤怒')
    await expect(rage.zhPage.locator('[data-online-nemesis-counter="fury"]')).toContainText('1')
    await expect(rage.zhPage.locator('[data-online-specific-deck-label]')).toContainText('猛袭牌库：6')
  } finally {
    await rage.zhContext.close()
    await rage.enContext.close()
    await rage.handle.close()
  }

  const prophet = await openRoom(browser, prophetState())
  try {
    await expect(prophet.zhPage.locator('[data-online-nemesis-counter="nemesis"]')).toContainText('天罚')
    await expect(prophet.zhPage.locator('[data-online-nemesis-counter="nemesis"]')).toContainText('2')
    await expect(prophet.zhPage.locator('[data-online-specific-deck-label]')).toContainText('预言牌库：6')
    await expect(prophet.zhPage.locator('[data-online-nemesis-card="prophecy_of_fire"] [data-online-under-cards]')).toBeVisible()
  } finally {
    await prophet.zhContext.close()
    await prophet.enContext.close()
    await prophet.handle.close()
  }

  const wayward = await openRoom(browser, waywardState())
  try {
    const track = wayward.zhPage.locator('[data-online-nemesis] .nemesis-sub-board')
    await expect(track).toBeVisible()
    await expect(track.locator('[data-sub-board-token-id="wayward"]')).toHaveCount(1)
    await expect(track.locator('[data-sub-board-region-id="p1"]')).toHaveCount(1)
    await expect(wayward.zhPage.locator('[data-online-prompt]')).toContainText('选择「任性之物」的效果')
    await expect(wayward.zhPage.locator('[data-online-decision]')).toContainText('任意玩家弃掉一张对齐法术')
    await expect(wayward.zhPage.locator('[data-online-decision]')).toContainText('墓都承受 3 点伤害')
  } finally {
    await wayward.zhContext.close()
    await wayward.enContext.close()
    await wayward.handle.close()
  }
})
