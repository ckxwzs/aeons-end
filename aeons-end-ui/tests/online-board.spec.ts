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
  connected: number[]
  view: {
    players: Array<Record<string, unknown>>
    nemesis: Record<string, unknown>
    breaches?: unknown
    [key: string]: unknown
  }
}

let handle: { port: number; url: string; close: () => Promise<void> } | null = null

test.beforeAll(async () => {
  handle = await startServer({
    port: 0,
    ...match,
    createMatch: (config: unknown) => match.createMatch(config, 8),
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

test('online board renders the battle board, actions stay authoritative and private, and reconnect restores the seat', async ({ browser }) => {
  test.setTimeout(90_000)
  const zhContext = await browser.newContext()
  const enContext = await browser.newContext()
  const zhPage = await zhContext.newPage()
  const enPage = await enContext.newPage()
  expect(handle).not.toBeNull()
  const onlineQuery = `&onlineWs=${encodeURIComponent(handle!.url)}`

  try {
    const zhStates = captureStates(zhPage)
    const enStates = captureStates(enPage)

    await zhPage.goto(`/?main-menu=1&lang=zh${onlineQuery}`)
    await enPage.goto(`/?main-menu=1&lang=en${onlineQuery}`)

    await zhPage.locator('[data-online-open]').click()
    await expect(zhPage.getByRole('dialog', { name: '联机游戏' })).toBeVisible()
    await zhPage.locator('[data-online-create]').click()
    await expect(zhPage.locator('[data-online-room-code]')).toBeVisible()
    const roomCode = (await zhPage.locator('[data-online-room-code]').textContent())?.trim() ?? ''
    expect(roomCode).toMatch(/^[A-Z2-9]{6}$/)
    await expect(zhPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')

    await enPage.locator('[data-online-open]').click()
    await expect(enPage.getByRole('dialog', { name: 'Online Multiplayer' })).toBeVisible()
    await enPage.locator('[data-online-code]').fill(roomCode)
    await enPage.locator('[data-online-join]').click()
    await expect(enPage.locator('[data-online-room-code]')).toHaveText(roomCode)
    await expect(enPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    await expect(zhPage.locator('[data-online-board]')).toBeVisible()
    await expect(enPage.locator('[data-online-board]')).toBeVisible()
    await expectBothSeq(zhPage, enPage, 0)

    // The visible board reuses the single-player artwork and track components.
    await expect(zhPage.locator('[data-online-market] .ob-pile')).toHaveCount(9)
    await expect(zhPage.locator('[data-online-market] .ob-pile img')).toHaveCount(9)
    await expect(zhPage.locator('[data-online-nemesis] .ob-nemesis__mat-frame img')).toBeVisible()
    await expect(zhPage.locator('[data-online-nemesis] [data-online-nemesis-play]')).toBeVisible()
    await expect(zhPage.locator('[data-online-seat-bar] [data-online-seat]')).toHaveCount(2)
    await expect(zhPage.locator('[data-online-player="0"] [data-online-breach]')).toHaveCount(4)
    await expect(zhPage.locator('[data-online-player="0"] .ob-mage-mat img')).toBeVisible()
    await expect(zhPage.locator('[data-online-player-life]')).toContainText('10')
    await expect(zhPage.locator('[data-online-player-charge]')).toContainText('4')
    await expect(zhPage.locator('[data-online-hand] img')).toHaveCount(5)
    await expect(zhPage.locator('[data-online-played]')).toBeVisible()

    const creatorState = lastState(zhStates, roomCode)
    const joinerState = lastState(enStates, roomCode)
    expect(creatorState?.seatIndex).toBe(0)
    expect(joinerState?.seatIndex).toBe(1)
    expect(creatorState?.view.players[0]).toMatchObject({ maxHp: 10, chargeThreshold: 4, exhausted: false, inPlay: [] })
    expect(creatorState?.view.nemesis).toMatchObject({ type: 'rageborne', hp: 70, maxHp: 70, difficulty: 'standard' })
    expect(creatorState?.view.graveholdMaxHp).toBe(30)
    expect(Array.isArray(creatorState?.view.players[0]?.breaches)).toBe(true)
    const firstBreach = (creatorState?.view.players[0]?.breaches as Array<Record<string, unknown>>)[0]
    expect(firstBreach).toMatchObject({ index: 1, present: true, focusDirection: 'north' })
    expect(typeof firstBreach.focusCount).toBe('number')
    expect(typeof firstBreach.focusToOpen).toBe('number')

    // Teammates share hands and discards, while the own panel keeps interactive hand cards.
    expect(Array.isArray(creatorState?.view.players[0]?.hand)).toBe(true)
    expect(Array.isArray(creatorState?.view.players[1]?.hand)).toBe(true)
    expect(Array.isArray(creatorState?.view.players[1]?.discard)).toBe(true)
    expect(Array.isArray(joinerState?.view.players[1]?.hand)).toBe(true)
    expect(Array.isArray(joinerState?.view.players[0]?.hand)).toBe(true)
    expect(Array.isArray(joinerState?.view.players[0]?.discard)).toBe(true)
    await expect(enPage.locator('[data-online-hand] [data-online-card-id="buried_light"]')).toHaveCount(1)
    await expect(zhPage.locator('[data-online-hand] [data-online-card-id="buried_light"]')).toHaveCount(0)
    expect(await zhPage.locator('body').innerHTML()).not.toContain('buried_light')

    // Zoom preview opens and closes from a real board card.
    await zhPage.locator('[data-online-market] [data-online-zoom]').first().click()
    await expect(zhPage.locator('[data-online-preview]')).toBeVisible()
    await expect(zhPage.locator('[data-online-preview] .ob-preview__image')).toBeVisible()
    await zhPage.locator('[data-online-preview-close]').click()
    await expect(zhPage.locator('[data-online-preview]')).toHaveCount(0)

    // Teammate switching shows the other Mage panel with shared face-up hand cards.
    await zhPage.locator('[data-online-seat="1"]').click()
    await expect(zhPage.locator('[data-online-player="1"]')).toBeVisible()
    await expect(zhPage.locator('[data-online-opponent-hand][data-hand-shared="true"]')).toBeVisible()
    await expect(zhPage.locator('[data-online-opponent-card]')).toHaveCount(5)
    await expect(zhPage.locator('[data-online-opponent-hand] .ob-hand-back')).toHaveCount(0)
    await expect(zhPage.locator('[data-online-opponent-card][data-card-id="buried_light"]')).toHaveCount(1)
    await expect(zhPage.locator('[data-online-hand]')).toHaveCount(0)
    await zhPage.locator('[data-online-seat="0"]').click()
    await expect(zhPage.locator('[data-online-hand]')).toBeVisible()

    // Play all legal Gems from the hand cards.
    let seq = 0
    for (let step = 0; step < 5; step += 1) {
      const play = zhPage.locator('[data-online-hand] [data-online-action="play"]:not([disabled])').first()
      if (await play.count() === 0) break
      await play.click()
      seq += 1
      await expectBothSeq(zhPage, enPage, seq)
    }
    expect(seq).toBe(3)
    const playedState = lastState(zhStates, roomCode)
    expect((playedState?.view.players[0]?.playedThisTurn as string[] | undefined)?.length).toBe(3)
    await expect(zhPage.locator('[data-online-played] .ob-card')).toHaveCount(3)

    // Prep a spell onto a Breach from the hand card action.
    const prep = zhPage.locator('[data-online-hand] [data-online-action="prep"]:not([disabled])').first()
    await expect(prep).toBeVisible()
    await prep.click()
    seq += 1
    await expectBothSeq(zhPage, enPage, seq)
    await expect(zhPage.locator('[data-online-breach="1"] [data-online-prepped] .ob-prepped-item')).toHaveCount(1)
    const preppedState = lastState(enStates, roomCode)
    const opponentBreaches = preppedState?.view.players[0]?.breaches as Array<{ preppedSpells: string[] }>
    expect(opponentBreaches?.[0]?.preppedSpells).toContain('spark')

    // Buy from the 3x3 market grid.
    const buyHit = zhPage.locator('[data-online-market] .ob-pile__hit[data-online-action="buy"]:not([disabled])').first()
    await expect(buyHit).toBeVisible()
    const pileIndex = await buyHit.getAttribute('data-online-pile-index')
    expect(pileIndex).not.toBeNull()
    const pile = zhPage.locator(`[data-online-market] .ob-pile[data-online-pile-index="${pileIndex}"]`)
    const remainingBefore = Number((await pile.locator('.ob-pile__count').textContent())?.trim())
    await buyHit.click()
    seq += 1
    await expectBothSeq(zhPage, enPage, seq)
    await expect.poll(async () => Number((await pile.locator('.ob-pile__count').textContent())?.trim()))
      .toBe(remainingBefore - 1)

    // End the turn, then resolve only the active seat's decision prompt.
    await zhPage.locator('[data-online-action="endTurn"]').click()
    seq += 1
    await expectBothSeq(zhPage, enPage, seq)
    await expect(zhPage.locator('[data-online-prompt]')).toContainText(/天罚抽到了\s*\S+/)
    await expect(zhPage.locator('[data-online-action="decide"]')).not.toHaveCount(0)
    await expect(enPage.locator('[data-online-prompt]')).toHaveCount(0)
    await expect(enPage.locator('[data-online-action="decide"]')).toHaveCount(0)
    expect(lastState(zhStates, roomCode)?.view).toHaveProperty('choice')
    expect(lastState(enStates, roomCode)?.view).not.toHaveProperty('choice')

    await zhPage.locator('[data-online-action="decide"]:not([disabled])').first().click()
    seq += 1
    await expectBothSeq(zhPage, enPage, seq)

    // Reload and resume the same seat through the real server.
    await zhPage.reload()
    await zhPage.locator('[data-online-open]').click()
    await expect(zhPage.locator('[data-online-resume]')).toBeEnabled()
    await zhPage.locator('[data-online-resume]').click()
    await expect(zhPage.locator('[data-online-room-code]')).toHaveText(roomCode)
    await expect(zhPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    await expectBothSeq(zhPage, enPage, seq)
    await expect(zhPage.locator('[data-online-hand]')).toBeVisible()
    expect(await zhPage.locator('body').innerHTML()).not.toContain('buried_light')
    await expect.poll(async () => lastState(enStates, roomCode)?.connected.slice().sort()).toEqual([0, 1])

    // Mobile width keeps the board inside the viewport with the 3x3 market intact.
    await enPage.setViewportSize({ width: 390, height: 844 })
    const fits = await enPage.evaluate(() => {
      const board = document.querySelector<HTMLElement>('[data-online-board]')
      const grid = document.querySelector<HTMLElement>('[data-online-market] .ob-market-grid')
      if (!board || !grid) return { fits: false, columns: 0, overflow: true }
      const rect = board.getBoundingClientRect()
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length
      return {
        fits: rect.left >= -1 && rect.right <= window.innerWidth + 1,
        columns,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      }
    })
    expect(fits.fits).toBe(true)
    expect(fits.columns).toBe(3)
    expect(fits.overflow).toBe(false)
    await expect(enPage.locator('[data-online-hand]')).toBeVisible()
  } finally {
    await zhContext.close()
    await enContext.close()
  }
})
