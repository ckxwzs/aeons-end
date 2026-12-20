import { expect, test, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  createMatch: (config: unknown, seed?: number) => unknown
  apply: (...args: unknown[]) => unknown
  project: (...args: unknown[]) => unknown
}
const data = require(path.resolve(testDir, '../../aeons-end-engine/dist/data.js')) as {
  ALL_MARKET_CARDS: Record<string, { set: string }>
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
    players: Array<{ mageType: string }>
    nemesis: { type: string }
    supply: Array<{ cardId: string }>
  }
}

let handle: { port: number; url: string; close: () => Promise<void> } | null = null

test.beforeAll(async () => {
  handle = await startServer({
    port: 0,
    ...match,
    createMatch: (config: unknown) => match.createMatch(config, 222),
  })
})

test.afterAll(async () => {
  if (handle) {
    await handle.close()
    handle = null
  }
})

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

test('online create room filters and validates by enabled season boxes, rolls only enabled content, and omits the old Crooked Mask', async ({ page }) => {
  test.setTimeout(60_000)
  expect(handle).not.toBeNull()
  const serverUrl = handle!.url
  const states = captureStates(page)

  await page.goto(`/?main-menu=1&lang=zh&onlineWs=${encodeURIComponent(serverUrl)}`)
  await page.locator('[data-online-open]').click()
  await expect(page.getByRole('dialog', { name: '联机游戏' })).toBeVisible()

  await expect(page.locator('[data-online-season="1"]')).toBeVisible()
  await expect(page.locator('[data-online-season="9"]')).toBeVisible()
  await expect(page.locator('[data-online-box]')).toHaveCount(6)
  await expect(page.locator('[data-online-mage]')).toHaveCount(22)

  await page.locator('[data-online-season-toggle="9"]').uncheck()
  await expect(page.locator('[data-online-mage="nook"]')).toHaveCount(0)
  await expect(page.locator('[data-online-mage="jian"]')).toHaveCount(1)
  await expect(page.locator('[data-online-market-sets]')).toContainText('基础版')
  await expect(page.locator('[data-online-market-sets]')).not.toContainText('裂隙之外')
  const nemesisValues = await page.locator('[data-online-nemesis] option').evaluateAll(options =>
    options.map(option => (option as HTMLOptionElement).value))
  expect(nemesisValues).toContain('crooked_mask')
  expect(nemesisValues).not.toContain('crooked_mask_core')
  expect(nemesisValues).not.toContain('oracle_of_filth')

  await page.locator('[data-online-season-toggle="1"]').uncheck()
  await expect(page.locator('[data-online-mage]')).toHaveCount(0)
  await page.locator('[data-online-box="the_surface"] input').check()
  await expect(page.locator('[data-online-mage]')).toHaveCount(2)
  await expect(page.locator('[data-online-nemesis]')).toHaveValue('the_timeless')
  await expect(page.locator('[data-online-validation]')).toContainText('请至少选择 2 名法师')
  await expect(page.locator('[data-online-validation]')).toContainText('请启用提供市场牌的扩展')
  await expect(page.locator('[data-online-create]')).toBeDisabled()

  await page.locator('[data-online-box="the_depths"] input').check()
  await expect(page.locator('[data-online-market-error]')).toContainText('无法填满九个市场牌堆')
  await expect(page.locator('[data-online-validation]')).toContainText('缺少')
  await expect(page.locator('[data-online-create]')).toBeDisabled()

  await page.locator('[data-online-season-toggle="1"]').check()
  await page.locator('[data-online-season-toggle="9"]').check()
  await expect(page.locator('[data-online-box] input:checked')).toHaveCount(6)
  await page.locator('[data-online-random-mages]').click()
  await expect(page.locator('[data-online-validation]')).toHaveCount(0)
  await expect(page.locator('[data-online-create]')).toBeEnabled()

  await page.locator('[data-online-season-toggle="9"]').uncheck()
  await page.locator('[data-online-box="the_depths"] input').uncheck()
  await page.locator('[data-online-box="the_nameless"] input').uncheck()
  await expect(page.locator('[data-online-mage]')).toHaveCount(8)
  const baseMages = await page.locator('[data-online-mage]').evaluateAll(buttons =>
    buttons.map(button => button.getAttribute('data-online-mage')))
  expect(baseMages).not.toContain('nook')
  expect(await page.locator('[data-online-nemesis] option').evaluateAll(options =>
    options.map(option => (option as HTMLOptionElement).value))).not.toContain('crooked_mask_core')

  await page.locator('[data-online-random-mages]').click()
  const selectedMages = await page.locator('[data-online-mage][aria-pressed="true"]').evaluateAll(buttons =>
    buttons.map(button => button.getAttribute('data-online-mage') ?? ''))
  expect(selectedMages.length).toBe(2)
  expect(new Set(selectedMages).size).toBe(2)
  expect(selectedMages.every(mage => baseMages.includes(mage))).toBe(true)

  await page.locator('[data-online-random-nemesis]').click()
  const selectedNemesis = await page.locator('[data-online-nemesis]').inputValue()
  expect(['rageborne', 'prince_of_gluttons', 'carapace_queen', 'crooked_mask']).toContain(selectedNemesis)

  await page.locator('[data-online-create]').click()
  await expect(page.locator('[data-online-room-code]')).toBeVisible()
  await expect(page.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
  const roomCode = (await page.locator('[data-online-room-code]').textContent())?.trim() ?? ''
  expect(roomCode).toMatch(/^[A-Z2-9]{6}$/)

  await expect.poll(() => states.some(state => state.roomCode === roomCode)).toBe(true)
  const state = states.find(frame => frame.roomCode === roomCode)!
  expect(state.view.players.map(player => player.mageType).sort()).toEqual([...selectedMages].sort())
  expect(state.view.nemesis.type).toBe(selectedNemesis)
  expect(state.view.supply.length).toBe(9)
  for (const pile of state.view.supply) {
    expect(data.ALL_MARKET_CARDS[pile.cardId]?.set).toBe('wave1')
  }
})
