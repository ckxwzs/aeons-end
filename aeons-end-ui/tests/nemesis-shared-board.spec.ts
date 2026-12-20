import { expect, test, type Browser, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  createMatch: (config: unknown, seed?: number) => Record<string, any>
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

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function queenTrackState(): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['jian', 'brama'], nemesis: 'carapace_queen', difficulty: 'standard', expansions: ['aeons_end'],
  }, 7)
  const game = state.game as Record<string, any>
  game.pendingDecision = null
  game.pendingEffect = null
  game.nemesisResolution = null
  game.currentTurn = game.players[0].id
  game.currentPhase = 'main'
  game.nemesis.subBoardTokens = Array.from({ length: 5 }, (_, index) => ({
    instanceId: `queen-husk-${index + 1}`,
    tokenId: 'husk',
    regionId: `h${index + 1}`,
    lifeTokens: 1,
    maxLifeTokens: 1,
  }))
  return state
}

function hiddenProphetState(): Record<string, unknown> {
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
  game.nemesis.counters = { nemesis: 2 }
  game.nemesis.strikeDeck = ['buried_light']
  game.nemesis.strikeDiscard = []
  return state
}

async function openRoomFor(browser: Browser, prepared: Record<string, unknown>) {
  const handle = await startServer({
    port: 0,
    ...match,
    createMatch: () => clone(prepared),
  })
  const context = await browser.newContext()
  const page = await context.newPage()
  const joinerContext = await browser.newContext()
  const joinerPage = await joinerContext.newPage()
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  joinerPage.on('pageerror', error => pageErrors.push(error.message))
  const query = `&onlineWs=${encodeURIComponent(handle.url)}`
  await page.goto(`/?main-menu=1&lang=en${query}`)
  await page.locator('[data-online-open]').click()
  await page.locator('[data-online-create]').click()
  await expect(page.locator('[data-online-room-code]')).toBeVisible()
  const roomCode = (await page.locator('[data-online-room-code]').textContent())?.trim() ?? ''
  await joinerPage.goto(`/?main-menu=1&lang=en${query}`)
  await joinerPage.locator('[data-online-open]').click()
  await joinerPage.locator('[data-online-code]').fill(roomCode)
  await joinerPage.locator('[data-online-join]').click()
  await expect(page.locator('[data-online-board]')).toBeVisible()
  await expect(page.locator('[data-online-board]')).toHaveAttribute('data-seq', '0')
  return {
    page,
    pageErrors,
    close: async () => {
      await joinerContext.close()
      await context.close()
      await handle.close()
    },
  }
}

async function startLocalGame(page: Page) {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.app')).toBeVisible()
  await expect(page.locator('.nemesis-area')).toHaveCount(1)
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
}

test('single-player renders the shared Nemesis mat, HP tracks, and live mechanics', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await startLocalGame(page)
  await expect(page.locator('.nemesis-area [data-nemesis-mat-panel] .nemesis-mat-wrap img')).toBeVisible()
  await expect(page.locator('.nemesis-info-nemesis [data-nemesis-hp-track]')).toBeVisible()
  await expect(page.locator('.nemesis-info-gravehold [data-nemesis-hp-track]')).toBeVisible()
  await expect(page.locator('.nemesis-area .nemesis-live')).toBeVisible()
  await expect(page.locator('.nemesis-area [data-card-motion-zone="nemesis_discard"]')).toHaveCount(1)
  await expect(page.locator('.nemesis-area [data-nemesis-deck-pile="true"]')).toHaveCount(1)
  await page.locator('.nemesis-mat-wrap').click()
  await expect(page.locator('.nemesis-mat-modal-frame')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.nemesis-mat-modal-frame')).toHaveCount(0)
})

test('online board reuses shared Nemesis panel and HP tracks and exposes public live tracks', async ({ browser }) => {
  test.setTimeout(60_000)
  const room = await openRoomFor(browser, queenTrackState())
  try {
    const { page, pageErrors } = room
    const nemesis = page.locator('[data-online-nemesis]')
    await expect(nemesis.locator('[data-nemesis-mat-panel] .nemesis-mat-wrap img')).toBeVisible()
    await expect(nemesis.locator('.ob-nemesis__mat-frame img')).toBeVisible()
    await expect(nemesis.locator('[data-nemesis-hp-track]')).toHaveCount(2)
    const live = nemesis.locator('.nemesis-live')
    await expect(live).toHaveAttribute('data-nemesis-live', 'queen')
    await expect(live).toHaveAttribute('data-nemesis-live-projected', 'true')
    await expect(live).toContainText('Husks 5 / 15')
    await expect(live).toContainText('Next Unleash: 5 + 2')
    const steps = live.locator('button.nemesis-live-step')
    await expect(steps).toHaveCount(5)
    await expect(live.locator('[data-live-step="tier:swarm_7_10"]')).toBeVisible()
    await live.locator('[data-live-step="tier:swarm_7_10"]').click()
    await expect(nemesis.locator('.nemesis-sub-board [data-track-highlight="true"]')).toHaveCount(4)
    await expect(live.locator('[data-live-detail]')).toContainText('Gravehold suffers 5 damage')
    await expect(nemesis.locator('.nemesis-sub-board [data-sub-board-token-count="husk"]')).toContainText('5')
    expect(pageErrors).toEqual([])
  } finally {
    await room.close()
  }
})

test('online projected live mechanics never render hidden deck-top card ids', async ({ browser }) => {
  test.setTimeout(60_000)
  const room = await openRoomFor(browser, hiddenProphetState())
  try {
    const { page, pageErrors } = room
    const live = page.locator('[data-online-nemesis] .nemesis-live')
    await expect(live).toHaveAttribute('data-nemesis-live', 'prophet')
    await expect(live).toHaveAttribute('data-nemesis-live-projected', 'true')
    await expect(live).toContainText('Prophecy deck 1')
    await expect(live).toContainText('Nemesis tokens 2 / 6')
    await expect(live).not.toContainText('Top Prophecy')
    await expect(live).not.toContainText('The Prophecy deck is empty')
    await expect(live).not.toContainText('Buried Light')
    await expect(page.locator('body')).not.toContainText('buried_light')
    await expect(page.locator('body')).not.toContainText('unknown')
    expect(pageErrors).toEqual([])
  } finally {
    await room.close()
  }
})
