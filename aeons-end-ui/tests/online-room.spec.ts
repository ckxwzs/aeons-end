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
    [key: string]: unknown
  }
}

let handle: { port: number; url: string; close: () => Promise<void> } | null = null

test.beforeAll(async () => {
  handle = await startServer({
    port: 0,
    ...match,
    createMatch: (config: unknown) => match.createMatch(config, 111),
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

test('online room creates, joins, syncs actions, keeps hands private, and resumes after reload', async ({ browser }) => {
  test.setTimeout(60_000)
  const zhContext = await browser.newContext()
  const enContext = await browser.newContext()
  const zhPage = await zhContext.newPage()
  const enPage = await enContext.newPage()

  try {
    const zhStates = captureStates(zhPage)
    const enStates = captureStates(enPage)

    expect(handle).not.toBeNull()
    const onlineQuery = `&onlineWs=${encodeURIComponent(handle!.url)}`
    await zhPage.goto(`/?main-menu=1&lang=zh${onlineQuery}`)
    await enPage.goto(`/?main-menu=1&lang=en${onlineQuery}`)

    await expect(zhPage.getByRole('dialog', { name: '联机游戏' })).toBeHidden()
    await expect(enPage.getByRole('dialog', { name: 'Online Multiplayer' })).toBeHidden()

    await zhPage.locator('[data-online-open]').click()
    await expect(zhPage.getByRole('dialog', { name: '联机游戏' })).toBeVisible()
    await zhPage.locator('[data-online-create]').click()
    await expect(zhPage.locator('[data-online-room-code]')).toBeVisible()
    const roomCode = (await zhPage.locator('[data-online-room-code]').textContent())?.trim() ?? ''
    expect(roomCode).toMatch(/^[A-Z2-9]{6}$/)
    await expect(zhPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    await expect(zhPage.locator('[data-online-board]')).toBeVisible()
    await expect.poll(() => boardSeq(zhPage)).toBe('0')

    await enPage.locator('[data-online-open]').click()
    await expect(enPage.getByRole('dialog', { name: 'Online Multiplayer' })).toBeVisible()
    await enPage.locator('[data-online-code]').fill(roomCode)
    await enPage.locator('[data-online-join]').click()
    await expect(enPage.locator('[data-online-room-code]')).toHaveText(roomCode)
    await expect(enPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    await expect(enPage.locator('[data-online-board]')).toBeVisible()
    await expect.poll(async () => [await boardSeq(zhPage), await boardSeq(enPage)]).toEqual(['0', '0'])

    const creatorState = lastState(zhStates, roomCode)
    const joinerState = lastState(enStates, roomCode)
    expect(creatorState?.seatIndex).toBe(0)
    expect(joinerState?.seatIndex).toBe(1)
    expect(creatorState?.seq).toBe(0)
    expect(joinerState?.seq).toBe(0)
    expect((creatorState?.connected ?? []).slice().sort()).toEqual([0, 1])
    expect((joinerState?.connected ?? []).slice().sort()).toEqual([0, 1])

    const creatorViewPlayers = creatorState?.view.players ?? []
    const joinerViewPlayers = joinerState?.view.players ?? []
    expect(Array.isArray(creatorViewPlayers[0]?.hand)).toBe(true)
    expect((creatorViewPlayers[0]?.hand as string[]).length).toBe(5)
    expect('hand' in (creatorViewPlayers[1] ?? {})).toBe(false)
    expect(creatorViewPlayers[1]?.handCount).toBe(5)
    expect(Array.isArray(joinerViewPlayers[1]?.hand)).toBe(true)
    expect(joinerViewPlayers[1]?.hand as string[]).toContain('buried_light')
    expect('hand' in (joinerViewPlayers[0] ?? {})).toBe(false)
    expect(joinerViewPlayers[0]?.handCount).toBe(5)

    await expect(zhPage.locator('[data-online-hand]')).toBeVisible()
    await expect(enPage.locator('[data-online-hand]')).toBeVisible()
    const zhHandBefore = await zhPage.locator('[data-online-hand]').innerHTML()
    const enHand = await enPage.locator('[data-online-hand]').innerHTML()
    expect(enHand).not.toBe(zhHandBefore)
    expect(await zhPage.locator('body').innerHTML()).not.toContain('buried_light')

    await zhPage.locator('[data-online-action="play"]:not([disabled])').first().click()
    await expect.poll(async () => [await boardSeq(zhPage), await boardSeq(enPage)]).toEqual(['1', '1'])
    await expect.poll(() => lastState(zhStates, roomCode)?.seq).toBe(1)
    await expect.poll(() => lastState(enStates, roomCode)?.seq).toBe(1)

    const playedZhState = lastState(zhStates, roomCode)
    const playedEnState = lastState(enStates, roomCode)
    expect((playedZhState?.view.players[0]?.hand as string[]).length).toBe(4)
    expect(playedZhState?.view.players[0]?.handCount).toBe(4)
    expect('hand' in (playedZhState?.view.players[1] ?? {})).toBe(false)
    expect(playedEnState?.view.players[0]?.handCount).toBe(4)
    expect('hand' in (playedEnState?.view.players[0] ?? {})).toBe(false)
    expect((playedEnState?.view.players[1]?.hand as string[]).length).toBe(5)
    await expect.poll(() => zhPage.locator('[data-online-hand]').innerHTML()).not.toBe(zhHandBefore)

    await zhPage.reload()
    await zhPage.locator('[data-online-open]').click()
    await expect(zhPage.getByRole('dialog', { name: '联机游戏' })).toBeVisible()
    await expect(zhPage.locator('[data-online-resume]')).toBeEnabled()
    await zhPage.locator('[data-online-resume]').click()
    await expect(zhPage.locator('[data-online-room-code]')).toHaveText(roomCode)
    await expect(zhPage.locator('[data-online-status]')).toHaveAttribute('data-online-status', 'connected')
    await expect(zhPage.locator('[data-online-board]')).toBeVisible()
    await expect.poll(() => boardSeq(zhPage)).toBe('1')
    await expect.poll(() => lastState(zhStates, roomCode)?.connected.slice().sort()).toEqual([0, 1])
    await expect.poll(() => lastState(enStates, roomCode)?.connected.slice().sort()).toEqual([0, 1])

    const resumedState = lastState(zhStates, roomCode)
    expect(resumedState?.seatIndex).toBe(0)
    expect(resumedState?.seq).toBe(1)
    expect((resumedState?.view.players[0]?.hand as string[]).length).toBe(4)
    expect('hand' in (resumedState?.view.players[1] ?? {})).toBe(false)
    await expect.poll(() => boardSeq(enPage)).toBe('1')

    await zhPage.locator('[data-online-action="endTurn"]').click()
    await expect.poll(async () => [await boardSeq(zhPage), await boardSeq(enPage)]).toEqual(['2', '2'])
    expect(lastState(zhStates, roomCode)?.view.choice).toMatchObject({ kind: 'confirm_nemesis_draw' })
    expect(lastState(enStates, roomCode)?.view).not.toHaveProperty('choice')
    const prompt = zhPage.locator('[data-online-prompt]')
    await expect(prompt).toContainText(/天罚抽到了\s*\S+/)
    await expect(prompt).not.toContainText(/undefined|engine\.prompt/)
    await expect(enPage.locator('[data-online-prompt]')).toHaveCount(0)
    await expect(enPage.locator('[data-online-action="decide"]')).toHaveCount(0)
    await zhPage.locator('[data-online-action="decide"]').click()
    await expect.poll(async () => [await boardSeq(zhPage), await boardSeq(enPage)]).toEqual(['3', '3'])
  } finally {
    await zhContext.close()
    await enContext.close()
  }
})
