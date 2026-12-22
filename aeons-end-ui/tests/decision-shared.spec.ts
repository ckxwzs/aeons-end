import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import { createVisibleGame } from './hidden-season-helpers'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame, resolveEffects } from '../../aeons-end-engine/src/engine'
import type { CardEffect, GameState } from '../../aeons-end-engine/src/types'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  createMatch: (config: unknown, seed?: number) => Record<string, any>
}
const { startServer } = require(path.resolve(testDir, '../../aeons-end-server/server.cjs')) as {
  startServer: (options: Record<string, unknown>) => Promise<{
    url: string
    close: () => Promise<void>
  }>
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function preparedOnlineState(
  effects: CardEffect[],
  mutate?: (game: GameState) => void,
): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
  }, 9) as Record<string, any>
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  mutate?.(game)
  game.currentTurn = player.id
  game.currentPhase = 'main'
  resolveEffects(game, player.id, effects, 'decision-shared-test')
  state.game = game
  delete state.collective
  return state
}

async function openOnlineRoom(
  browser: Browser,
  prepared: Record<string, unknown>,
  zhOptions?: BrowserContextOptions,
) {
  const handle = await startServer({
    port: 0,
    ...match,
    createMatch: () => clone(prepared),
  })
  const zhContext = await browser.newContext(zhOptions)
  const enContext = await browser.newContext()
  const zhPage = await zhContext.newPage()
  const enPage = await enContext.newPage()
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
  await expect.poll(async () => zhPage.locator('[data-online-decision] button:not([disabled])').count()).toBeGreaterThan(0)
  return { handle, zhContext, enContext, zhPage, enPage }
}

async function boardSeq(page: Page): Promise<string> {
  return (await page.locator('[data-online-board]').getAttribute('data-seq')) ?? ''
}

test('local choose_optional reuses shared actions and Space accepts', async ({ page }) => {
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  resolveEffects(game, player.id, [{
    kind: 'choose_optional',
    prompt: 'Test shared optional',
    promptKey: 'engine.card.amethystShard.prompt',
    effects: [{ kind: 'gain_aether', amount: 1 }],
  }], 'decision-shared-test')
  expect(game.pendingDecision?.kind).toBe('choose_optional')
  await page.addInitScript(save => localStorage.setItem('aeons-end-saves-v3', JSON.stringify([save])),
    { game, id: 'decision-shared-local', name: 'Shared decision fixture', phase: 'main', selectedPlayer: player.id })
  await page.goto('/?main-menu=1&lang=zh')
  await page.getByRole('button', { name: /读取存档/ }).click()
  await page.locator('.main-menu__save-load').click()

  const modal = page.locator('.decision-modal')
  await expect(modal).toBeVisible()
  const actions = modal.locator('[data-decision-shared-variant="actions"]')
  await expect(actions.locator('[data-decision-action="accept"]')).toBeVisible()
  await expect(actions.locator('[data-decision-action="skip"]')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(modal).toHaveCount(0)
  await expect.poll(async () => page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    return useGame().state.game?.pendingDecision?.kind ?? null
  })).toBeNull()
})

test('online choose_optional uses shared actions, Space and touch sizing', async ({ browser }) => {
  const prepared = preparedOnlineState([{
    kind: 'choose_optional',
    prompt: 'Test shared online optional',
    promptKey: 'engine.card.amethystShard.prompt',
    effects: [{ kind: 'gain_aether', amount: 1 }],
  }])
  const ctx = await openOnlineRoom(browser, prepared, {
    hasTouch: true,
    viewport: { width: 1440, height: 900 },
  })
  try {
    const panel = ctx.zhPage.locator('[data-online-decision]')
    await expect(panel).toBeVisible()
    await expect(panel.locator('[data-decision-shared-variant="actions"]')).toBeVisible()
    const accept = panel.locator('[data-decision-action="accept"]')
    const skip = panel.locator('[data-decision-action="skip"]')
    await expect(accept).toHaveAttribute('data-online-action', 'decide')
    await expect(skip).toHaveAttribute('data-online-answer-kind', 'choose_optional')
    const sizing = await accept.evaluate(button => {
      const style = getComputedStyle(button)
      return {
        minHeight: Number.parseFloat(style.minHeight),
        height: button.getBoundingClientRect().height,
        touchAction: style.touchAction,
      }
    })
    expect(sizing.touchAction).toBe('manipulation')
    expect(sizing.minHeight).toBeGreaterThanOrEqual(44)
    expect(sizing.height).toBeGreaterThanOrEqual(44)
    await ctx.zhPage.keyboard.press('Space')
    await expect.poll(() => boardSeq(ctx.zhPage)).toBe('1')
    await expect(panel).toHaveCount(0)
  } finally {
    await ctx.zhContext.close()
    await ctx.enContext.close()
    await ctx.handle.close()
  }
})

test('online multi-card selection reuses the card panel and confirms with Space', async ({ browser }) => {
  const prepared = preparedOnlineState([{ kind: 'destroy_cards', source: 'hand', minAmount: 0, maxAmount: 2 }])
  const ctx = await openOnlineRoom(browser, prepared)
  try {
    const panel = ctx.zhPage.locator('[data-online-decision]')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.card-selection-panel')).toBeVisible()
    const cards = panel.locator('.decision-card-choice')
    await expect.poll(() => cards.count()).toBeGreaterThan(1)
    await cards.nth(0).click()
    await cards.nth(1).click()
    await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true')
    await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await ctx.zhPage.keyboard.press('Space')
    await expect.poll(() => boardSeq(ctx.zhPage)).toBe('1')
    await expect(panel).toHaveCount(0)
  } finally {
    await ctx.zhContext.close()
    await ctx.enContext.close()
    await ctx.handle.close()
  }
})

test('online turn order reorder reuses the shared token row and Space confirms', async ({ browser }) => {
  const prepared = preparedOnlineState([{ kind: 'reveal_turn_order_deck' }])
  const ctx = await openOnlineRoom(browser, prepared)
  try {
    const panel = ctx.zhPage.locator('[data-online-decision]')
    await expect(panel).toBeVisible()
    const tokens = panel.locator('.turn-order-token-choice')
    await expect(tokens).toHaveCount(6)
    await expect(panel.locator('[data-decision-action="confirm"]')).toBeEnabled()
    await tokens.first().focus()
    await ctx.zhPage.keyboard.press('ArrowRight')
    await ctx.zhPage.keyboard.press('Space')
    await expect.poll(() => boardSeq(ctx.zhPage)).toBe('1')
    await expect(panel).toHaveCount(0)
  } finally {
    await ctx.zhContext.close()
    await ctx.enContext.close()
    await ctx.handle.close()
  }
})

test('online hidden deck reorder stays face down and submits with keyboard reorder', async ({ browser }) => {
  const prepared = preparedOnlineState([{
    kind: 'reorder_deck_top_cards',
    playerId: 'wave1_JIAN',
    amount: 3,
  }], game => {
    const player = game.players[0]!
    player.deck = ['crystal', 'spark', 'moonstone_shard', 'crystal', 'spark']
    player.deckInstanceIds = undefined
  })
  const ctx = await openOnlineRoom(browser, prepared)
  try {
    const panel = ctx.zhPage.locator('[data-online-decision]')
    await expect(panel).toBeVisible()
    const cards = panel.locator('.decision-card-choice')
    await expect(cards).toHaveCount(3)
    await expect(panel.locator('.decision-card-sort-row')).toBeVisible()
    for (let index = 0; index < 3; index += 1) {
      const card = cards.nth(index)
      expect(await card.getAttribute('data-card-selection-id')).toBeNull()
      expect(await card.getAttribute('data-card-selection-key')).toMatch(/^face_down:deck:/)
      expect(await card.getAttribute('aria-label')).not.toMatch(/crystal|spark|moonstone_shard/i)
    }
    const html = (await panel.innerHTML()).toLowerCase()
    for (const hidden of ['crystal', 'spark', 'moonstone_shard']) {
      expect(html).not.toContain(hidden)
    }
    await expect(panel.locator('.online-shared-selection-summary')).toBeVisible()
    await cards.first().focus()
    await ctx.zhPage.keyboard.press('ArrowRight')
    await ctx.zhPage.keyboard.press('Space')
    await expect.poll(() => boardSeq(ctx.zhPage)).toBe('1')
    await expect(panel).toHaveCount(0)
  } finally {
    await ctx.zhContext.close()
    await ctx.enContext.close()
    await ctx.handle.close()
  }
})
