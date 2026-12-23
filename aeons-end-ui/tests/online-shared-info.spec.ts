import { expect, test, type Browser, type Page } from '@playwright/test'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  createMatch: (config: unknown, seed?: number) => Record<string, unknown>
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
    currentTurn: string
    players: Array<Record<string, unknown>>
    nemesis: Record<string, unknown>
    actions: Array<{ type: string; args: unknown[] }>
    [key: string]: unknown
  }
}

const shotDir = process.env.PW_SHOT_DIR ?? path.resolve(testDir, '..', 'test-results', 'shared-info-shots')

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

async function openRoom(browser: Browser, createMatch: () => Record<string, unknown>) {
  const handle = await startServer({
    port: 0,
    ...match,
    createMatch,
  })
  const zhContext = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const enContext = await browser.newContext({ viewport: { width: 1366, height: 768 } })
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
  await expect(zhPage.locator('[data-online-board]')).toBeVisible()
  await expect(enPage.locator('[data-online-board]')).toBeVisible()
  await expectBothSeq(zhPage, enPage, 0)
  return { handle, zhContext, enContext, zhPage, enPage, roomCode, zhStates, enStates }
}

async function opponentCardIds(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-card-id') ?? ''))
}

async function expectNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1)
}

async function saveShot(page: Page, name: string) {
  fs.mkdirSync(shotDir, { recursive: true })
  await page.screenshot({ path: path.join(shotDir, name), fullPage: true })
}

async function savePanelShot(page: Page, selector: string, name: string) {
  fs.mkdirSync(shotDir, { recursive: true })
  const viewport = page.viewportSize()
  if (viewport && viewport.width > 700 && viewport.height < 1100) {
    await page.setViewportSize({ width: viewport.width, height: 1100 })
    await page.locator(selector).evaluate(element => element.scrollIntoView({ block: 'start' }))
    await page.waitForTimeout(150)
  }
  await page.locator(selector).screenshot({ path: path.join(shotDir, name) })
  if (viewport) await page.setViewportSize(viewport)
}

test('two-player online board shows teammate hand faces and ordered discard, with empty state and hidden zones', async ({ browser }) => {
  test.setTimeout(90_000)
  const ctx = await openRoom(browser, () => match.createMatch({
    mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard',
  }, 8))
  const { zhPage, enPage, zhContext, enContext, zhStates, enStates, roomCode } = ctx
  try {
    const initialState = lastState(zhStates, roomCode)
    expect(initialState).toBeDefined()
    const initialPlayers = initialState!.view.players
    expect(initialPlayers[0]?.hand).toEqual(['moonstone_shard', 'crystal', 'crystal', 'spark', 'spark'])
    expect(initialPlayers[1]?.hand).toEqual(['buried_light', 'crystal', 'crystal', 'crystal', 'crystal'])
    expect(initialPlayers[0]?.discard).toEqual([])
    expect(initialPlayers[1]?.discard).toEqual([])

    // Seat 1 (non-active) opens the teammate seat 0 panel.
    await enPage.locator('[data-online-seat="0"]').click()
    await expect(enPage.locator('[data-online-player="0"]')).toBeVisible()

    // Teammate hand renders real card faces in wire order, without card backs.
    const sharedHand = enPage.locator('[data-online-opponent-hand][data-hand-shared="true"]')
    await expect(sharedHand).toBeVisible()
    await expect(sharedHand.locator('[data-online-opponent-card]')).toHaveCount(5)
    await expect(sharedHand.locator('[data-online-opponent-card] img')).toHaveCount(5)
    await expect(sharedHand.locator('.ob-hand-back')).toHaveCount(0)
    expect(await opponentCardIds(enPage, '[data-online-opponent-hand] [data-online-opponent-card]'))
      .toEqual(initialPlayers[0]?.hand)
    await expect(enPage.locator('[data-online-player="0"] [data-card-instance-id]')).toHaveCount(0)

    // Empty teammate discard shows the empty state.
    await expect(enPage.locator('[data-online-discard][data-discard-count="0"]')).toBeVisible()
    await expect(enPage.locator('[data-online-discard-empty]')).toBeVisible()
    await expect(enPage.locator('[data-online-discard-card]')).toHaveCount(0)
    await saveShot(enPage, '01-teammate-desktop-empty-discard.png')

    // Own hand keeps its existing interactive controls; own empty discard matches.
    await expect(zhPage.locator('[data-online-hand] [data-online-card-id]')).toHaveCount(5)
    await expect(zhPage.locator('[data-online-hand] [data-online-action="play"]:not([disabled])').first()).toBeVisible()
    await expect(zhPage.locator('[data-online-player="0"] [data-online-discard-empty]')).toBeVisible()

    // Non-active seat has no enabled action controls and cannot change the board.
    await enPage.locator('[data-online-seat="1"]').click()
    await expect(enPage.locator('[data-online-player="1"]')).toBeVisible()
    await expect(enPage.locator('[data-online-action]:not([disabled])')).toHaveCount(0)
    await enPage.locator('[data-online-hand] [data-online-card-id]').first().click()
    await enPage.waitForTimeout(300)
    expect(await boardSeq(enPage)).toBe('0')
    expect(await boardSeq(zhPage)).toBe('0')
    await enPage.locator('[data-online-seat="0"]').click()
    await expect(enPage.locator('[data-online-player="0"]')).toBeVisible()

    // Active seat 0 plays three gems, ends the turn, and resolves the draw prompt.
    for (let step = 0; step < 3; step += 1) {
      const play = zhPage.locator('[data-online-hand] [data-online-action="play"]:not([disabled])').first()
      await expect(play).toBeVisible()
      await play.click()
      await expectBothSeq(zhPage, enPage, step + 1)
    }
    await zhPage.locator('[data-online-action="endTurn"]:not([disabled])').click()
    await expectBothSeq(zhPage, enPage, 4)
    await zhPage.locator('[data-online-action="decide"]:not([disabled])').first().click()
    await expectBothSeq(zhPage, enPage, 5)

    const afterTurn = lastState(zhStates, roomCode)
    expect(afterTurn?.view.currentTurn).toBe('wave1_BRAMA')
    expect(afterTurn?.view.players[0]?.discard).toEqual(['moonstone_shard', 'crystal', 'crystal'])
    expect(afterTurn?.view.players[0]?.hand).toEqual(['spark', 'spark', 'crystal', 'crystal', 'crystal'])
    expect(afterTurn?.view.players[1]?.discard).toEqual([])
    expect(lastState(enStates, roomCode)?.view.players[0]?.discard).toEqual(['moonstone_shard', 'crystal', 'crystal'])

    // Teammate panel on seat 1 shows the full ordered discard (top card first) and updated hand.
    await expect(enPage.locator('[data-online-player="0"] [data-online-discard-card]')).toHaveCount(3)
    expect(await opponentCardIds(enPage, '[data-online-discard-card]'))
      .toEqual(afterTurn?.view.players[0]?.discard)
    await expect(enPage.locator('[data-online-discard-card]').first().locator('[data-online-discard-top]')).toBeVisible()
    await expect(enPage.locator('[data-online-player="0"] [data-online-discard-empty]')).toHaveCount(0)
    expect(await opponentCardIds(enPage, '[data-online-opponent-hand] [data-online-opponent-card]'))
      .toEqual(afterTurn?.view.players[0]?.hand)
    await expect(enPage.locator('[data-online-opponent-hand] .ob-hand-back')).toHaveCount(0)
    await saveShot(enPage, '02-teammate-desktop-shared-hand-discard.png')
    await savePanelShot(enPage, '[data-online-player="0"]', '02b-teammate-panel-desktop.png')

    // Now seat 0 is non-active: its page exposes no enabled action controls.
    await expect(zhPage.locator('[data-online-action]:not([disabled])')).toHaveCount(0)

    // Teammate seat 1 (Brama) from seat 0's view: shared hand faces and empty discard state.
    await zhPage.locator('[data-online-seat="1"]').click()
    await expect(zhPage.locator('[data-online-player="1"]')).toBeVisible()
    await expect(zhPage.locator('[data-online-opponent-hand][data-hand-shared="true"]')).toBeVisible()
    expect(await opponentCardIds(zhPage, '[data-online-opponent-hand] [data-online-opponent-card]'))
      .toEqual(afterTurn?.view.players[1]?.hand)
    await expect(zhPage.locator('[data-online-opponent-hand] [data-online-opponent-card]')).toHaveCount(5)
    await expect(zhPage.locator('[data-online-opponent-hand] .ob-hand-back')).toHaveCount(0)
    await expect(zhPage.locator('[data-online-discard-empty]')).toBeVisible()
    await expect(zhPage.locator('[data-online-discard-card]')).toHaveCount(0)
    await saveShot(zhPage, '03-teammate-zh-desktop-empty-discard.png')

    // Active teammate (seat 1 on its own page) keeps interactive hand actions; live hand sync to viewer.
    await expect(enPage.locator('[data-online-seat="1"]')).toBeVisible()
    await enPage.locator('[data-online-seat="1"]').click()
    await expect(enPage.locator('[data-online-player="1"]')).toBeVisible()
    const enPlay = enPage.locator('[data-online-hand] [data-online-action="play"]:not([disabled])').first()
    await expect(enPlay).toBeVisible()
    await enPlay.click()
    await expectBothSeq(zhPage, enPage, 6)
    const afterBramaPlay = lastState(zhStates, roomCode)
    expect(afterBramaPlay?.view.players[1]?.hand).toHaveLength(4)
    expect(await opponentCardIds(zhPage, '[data-online-opponent-hand] [data-online-opponent-card]'))
      .toEqual(afterBramaPlay?.view.players[1]?.hand)
  } finally {
    await zhContext.close()
    await enContext.close()
    await ctx.handle.close()
  }
})

test('online board hides nemesis deck, turn order and face-down prepped spells from every seat', async ({ browser }) => {
  test.setTimeout(60_000)
  const prepared = (() => {
    const state = match.createMatch({
      mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
    }, 7)
    const game = state.game as Record<string, any>
    game.pendingDecision = null
    game.pendingEffect = null
    game.nemesisResolution = null
    game.currentTurn = game.players[0].id
    game.currentPhase = 'main'
    game.players[0].breaches[0].prepSpells = ['immolate']
    game.players[0].breaches[0].preppedSpellFaceDown = [true]
    game.nemesis.deck[0] = 'SECRET_NEMESIS_DECK'
    game.nemesis.discard = ['SECRET_NEMESIS_DISCARD']
    game.nemesis.strikeDeck[0] = 'SECRET_STRIKE_TOP'
    game.nemesis.strikeDiscard = ['SECRET_STRIKE_DISCARD']
    game.turnOrderDeck = ['SECRET_TURN_ORDER_DECK', ...(game.turnOrderDeck as string[])]
    game.turnOrderDiscard = ['SECRET_TURN_ORDER_DISCARD']
    game.players[0].deck[0] = 'SECRET_PLAYER_DECK'
    return state
  })()
  const ctx = await openRoom(browser, () => clone(prepared))
  const { zhPage, enPage, zhContext, enContext, zhStates, roomCode } = ctx
  try {
    const state = lastState(zhStates, roomCode)
    const serialized = JSON.stringify(state?.view ?? {})
    for (const secret of [
      'SECRET_NEMESIS_DECK', 'SECRET_NEMESIS_DISCARD', 'SECRET_STRIKE_TOP', 'SECRET_STRIKE_DISCARD',
      'SECRET_TURN_ORDER_DECK', 'SECRET_TURN_ORDER_DISCARD', 'SECRET_PLAYER_DECK', 'immolate',
    ]) {
      expect(serialized).not.toContain(secret)
    }
    expect(serialized).not.toContain('Immolate')
    expect(serialized).toContain('"preppedSpells":["unknown"]')

    // Seat 1 views teammate seat 0 whose prepped spell is face down.
    await enPage.locator('[data-online-seat="0"]').click()
    await expect(enPage.locator('[data-online-player="0"]')).toBeVisible()
    await expect(enPage.locator('[data-online-player="0"] [data-online-prepped] .ob-card')).toBeVisible()
    await expect(enPage.locator('[data-online-player="0"] [data-online-prepped] [data-battle-card-id]')).toHaveCount(0)
    await expect(enPage.locator('[data-online-player="0"] [data-online-prepped] img').first())
      .toHaveAttribute('alt', /Face-down card|背面朝上的卡牌/)
    await expect(enPage.locator('[data-online-nemesis-card]')).toHaveCount(0)

    // Neither page exposes hidden identities in the DOM left by the server.
    for (const page of [zhPage, enPage]) {
      const html = await page.locator('body').innerHTML()
      for (const secret of [
        'SECRET_NEMESIS_DECK', 'SECRET_NEMESIS_DISCARD', 'SECRET_STRIKE_TOP', 'SECRET_STRIKE_DISCARD',
        'SECRET_TURN_ORDER_DECK', 'SECRET_TURN_ORDER_DISCARD', 'SECRET_PLAYER_DECK',
      ]) {
        expect(html).not.toContain(secret)
      }
      expect(html.toLowerCase()).not.toContain('immolate')
    }
    await saveShot(enPage, '04-hidden-prepped-and-nemesis.png')
    await savePanelShot(enPage, '[data-online-player="0"]', '04b-hidden-prepped-panel.png')
  } finally {
    await zhContext.close()
    await enContext.close()
    await ctx.handle.close()
  }
})

test('long shared hands and discards stay ordered and usable on desktop and mobile viewports', async ({ browser }) => {
  test.setTimeout(60_000)
  const longHand = [
    'moonstone_shard', 'crystal', 'spark', 'buried_light', 'crystal', 'spark',
    'moonstone_shard', 'crystal', 'buried_light', 'spark', 'crystal', 'spark',
  ]
  const longDiscard = [
    'crystal', 'spark', 'buried_light', 'moonstone_shard', 'crystal',
    'spark', 'buried_light', 'moonstone_shard', 'crystal', 'spark',
  ]
  const prepared = (() => {
    const state = match.createMatch({
      mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
    }, 8)
    const game = state.game as Record<string, any>
    game.pendingDecision = null
    game.pendingEffect = null
    game.nemesisResolution = null
    game.currentTurn = game.players[0].id
    game.currentPhase = 'main'
    game.players[0].hand = longHand.slice()
    game.players[0].discard = longDiscard.slice()
    return state
  })()
  const ctx = await openRoom(browser, () => clone(prepared))
  const { zhPage, enPage, zhContext, enContext } = ctx
  try {
    await enPage.locator('[data-online-seat="0"]').click()
    await expect(enPage.locator('[data-online-player="0"]')).toBeVisible()
    await expect(enPage.locator('[data-online-opponent-card]')).toHaveCount(longHand.length)
    await expect(enPage.locator('[data-online-discard-card]')).toHaveCount(longDiscard.length)
    expect(await opponentCardIds(enPage, '[data-online-opponent-card]')).toEqual(longHand)
    expect(await opponentCardIds(enPage, '[data-online-discard-card]')).toEqual(longDiscard)
    await expect(enPage.locator('[data-online-discard-card]').first().locator('[data-online-discard-top]')).toBeVisible()
    await expectNoPageOverflow(enPage)
    const cardsInsideBoard = await enPage.evaluate(() => {
      const board = document.querySelector<HTMLElement>('[data-online-board]')
      if (!board) return false
      const boardRect = board.getBoundingClientRect()
      return [...document.querySelectorAll<HTMLElement>('[data-online-opponent-card], [data-online-discard-card]')]
        .every(card => {
          const rect = card.getBoundingClientRect()
          return rect.left >= boardRect.left - 1 && rect.right <= boardRect.right + 1
        })
    })
    expect(cardsInsideBoard).toBe(true)
    await saveShot(enPage, '05-long-hand-discard-desktop.png')
    await savePanelShot(enPage, '[data-online-player="0"]', '05b-long-panel-desktop.png')

    // Own long hand keeps its interactive actions and own discard stays ordered.
    await expect(zhPage.locator('[data-online-hand] [data-online-card-id]')).toHaveCount(longHand.length)
    await expect(zhPage.locator('[data-online-hand] [data-online-action="play"]:not([disabled])').first()).toBeVisible()
    expect(await opponentCardIds(zhPage, '[data-online-player="0"] [data-online-discard-card]')).toEqual(longDiscard)

    // Mobile viewport: rows scroll horizontally inside the board, no page-level overflow.
    await enPage.setViewportSize({ width: 390, height: 844 })
    await expect(enPage.locator('[data-online-opponent-card]')).toHaveCount(longHand.length)
    await expect(enPage.locator('[data-online-discard-card]')).toHaveCount(longDiscard.length)
    await expectNoPageOverflow(enPage)
    const scrollState = await enPage.evaluate(() => {
      const hand = document.querySelector<HTMLElement>('[data-online-opponent-hand]')
      const discard = document.querySelector<HTMLElement>('[data-online-discard]')
      if (!hand || !discard) return null
      return {
        handOverflowX: getComputedStyle(hand).overflowX,
        handScrollable: hand.scrollWidth > hand.clientWidth,
        discardOverflowX: getComputedStyle(discard).overflowX,
        discardScrollable: discard.scrollWidth > discard.clientWidth,
      }
    })
    expect(scrollState).toEqual({
      handOverflowX: 'auto',
      handScrollable: true,
      discardOverflowX: 'auto',
      discardScrollable: true,
    })
    await enPage.locator('[data-online-opponent-card]').last().scrollIntoViewIfNeeded()
    await expect(enPage.locator('[data-online-opponent-card]').last()).toBeVisible()
    await expectNoPageOverflow(enPage)
    await saveShot(enPage, '06-long-hand-discard-mobile.png')
    await savePanelShot(enPage, '[data-online-player="0"]', '06b-long-panel-mobile.png')
  } finally {
    await zhContext.close()
    await enContext.close()
    await ctx.handle.close()
  }
})
