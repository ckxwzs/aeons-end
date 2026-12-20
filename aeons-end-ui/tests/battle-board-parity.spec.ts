import { expect, test, type Page } from '@playwright/test'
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

interface StateFrame {
  type: 'state'
  roomCode: string
  seatIndex: number
  seq: number
  view: Record<string, any>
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

async function localSnapshot(page: Page) {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const { createLocalBattleAdapter } = await import('/src/game/battle-board/local-adapter.ts')
    const api = useGame()
    const adapter = createLocalBattleAdapter(api as any)
    const game = api.state.game
    return {
      view: JSON.parse(JSON.stringify(adapter.view)) as Record<string, any>,
      motion: api.state.cardMotionBatchActive === true,
      pendingDecisionKind: game?.pendingDecision?.kind ?? null,
      selectedPlayer: api.state.selectedPlayer,
      hand: game?.players.find((player: any) => player.id === api.state.selectedPlayer)?.hand ?? [],
      marketRemaining: game?.market?.piles?.map((pile: any) => pile.remaining) ?? [],
    }
  })
}

async function waitLocalIdle(page: Page) {
  await expect.poll(async () => (await localSnapshot(page)).motion, { timeout: 15_000 }).toBe(false)
}

async function waitSeq(page: Page, seq: number) {
  await expect(page.locator('[data-online-board]')).toHaveAttribute('data-seq', String(seq))
}

async function expectViewsEqual(localPage: Page, states: StateFrame[], roomCode: string) {
  await waitLocalIdle(localPage)
  const local = await localSnapshot(localPage)
  await expect.poll(() => lastState(states, roomCode)?.seq).toBeGreaterThanOrEqual(0)
  const online = lastState(states, roomCode)
  expect(online).toBeTruthy()
  expect(clone(local.view)).toEqual(clone(online!.view))
  return local
}

test('local and online battle boards share layout, legal actions, hand play, market purchase, choice, preview, and reconnect', async ({ browser }) => {
  test.setTimeout(120_000)
  const prepared = match.createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 111)
  const game = prepared.game
  const save = {
    formatVersion: 4,
    id: 'parity-board',
    name: 'Parity Board',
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

  const handle = await startServer({
    port: 0,
    ...match,
    createMatch: () => clone(prepared),
  })
  expect(handle.port).not.toBe(0)
  const localContext = await browser.newContext()
  const onlineContext = await browser.newContext()
  const joinerContext = await browser.newContext()
  const localPage = await localContext.newPage()
  const onlinePage = await onlineContext.newPage()
  const joinerPage = await joinerContext.newPage()
  const states = captureStates(onlinePage)
  try {
    const query = `&onlineWs=${encodeURIComponent(handle.url)}`
    await localPage.addInitScript(saved => {
      localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved]))
    }, save)
    await localPage.goto('/?main-menu=1&lang=en')
    await localPage.getByRole('button', { name: /Load Saved Game/ }).click()
    await localPage.locator('.main-menu__save-load').first().click()
    await expect(localPage.locator('.player-area')).toBeVisible()
    await expect(localPage.locator('[data-battle-board]')).toHaveAttribute('data-battle-mode', 'local')
    await waitLocalIdle(localPage)

    await onlinePage.goto(`/?main-menu=1&lang=en${query}`)
    await onlinePage.locator('[data-online-open]').click()
    await onlinePage.locator('[data-online-create]').click()
    await expect(onlinePage.locator('[data-online-room-code]')).toBeVisible()
    const roomCode = (await onlinePage.locator('[data-online-room-code]').textContent())?.trim() ?? ''
    await expect(onlinePage.locator('[data-online-board]')).toHaveAttribute('data-battle-mode', 'online')
    await joinerPage.goto(`/?main-menu=1&lang=en${query}`)
    await joinerPage.locator('[data-online-open]').click()
    await joinerPage.locator('[data-online-code]').fill(roomCode)
    await joinerPage.locator('[data-online-join]').click()
    await expect(joinerPage.locator('[data-online-board]')).toBeVisible()
    await waitSeq(onlinePage, 0)
    await expect.poll(() => lastState(states, roomCode)?.seq).toBe(0)
    await expect(onlinePage.locator('[data-online-hand] .ob-hand-card[data-online-card-id="crystal"] [data-online-action="play"]')).not.toHaveCount(0)

    // Shared layout markers, hand, Nine-pile market, breaches, preview.
    const localHand = await localPage.locator('[data-battle-hand] .hand-card-entry [data-battle-card-id]').evaluateAll(
      nodes => nodes.map(node => node.getAttribute('data-battle-card-id')),
    )
    const onlineHand = await onlinePage.locator('[data-online-hand] > .ob-hand-card').evaluateAll(
      nodes => nodes.map(node => node.getAttribute('data-battle-card-id')),
    )
    expect(localHand).toEqual(onlineHand)
    expect(localHand.length).toBe(5)
    await expect(localPage.locator('[data-battle-market] [data-battle-pile-index]').first()).toBeVisible()
    await expect(localPage.locator('.market-grid .pile[data-supply-pile-index]')).toHaveCount(9)
    await expect(onlinePage.locator('[data-battle-market] .ob-pile[data-battle-pile-index]')).toHaveCount(9)
    const localMarketIds = await localPage.locator('.market-grid .pile[data-supply-card-id]').evaluateAll(
      nodes => nodes.map(node => node.getAttribute('data-supply-card-id')),
    )
    const onlineMarketIds = await onlinePage.locator('[data-online-market] .ob-pile[data-supply-card-id]').evaluateAll(
      nodes => nodes.map(node => node.getAttribute('data-supply-card-id')),
    )
    expect(localMarketIds).toEqual(onlineMarketIds)
    const localBreaches = await localPage.locator('.breach[data-breach-index]').count()
    const onlineBreaches = await onlinePage.locator('[data-online-player="0"] [data-online-breach]').count()
    expect(localBreaches).toBe(onlineBreaches)

    await localPage.locator('[data-battle-hand] .hand-card-entry [data-battle-card-id="crystal"]').first().hover()
    await expect(localPage.locator('.card-hover-preview[data-battle-preview]')).toBeVisible()
    await localPage.mouse.move(0, 0)
    await onlinePage.locator('[data-online-market] [data-online-zoom]').first().click()
    await expect(onlinePage.locator('[data-online-preview][data-battle-preview]')).toBeVisible()
    await onlinePage.locator('[data-online-preview-close]').click()
    await expect(onlinePage.locator('[data-online-preview]')).toHaveCount(0)

    // Initial legal actions and visible state match exactly.
    await expectViewsEqual(localPage, states, roomCode)

    // Play Crystal on both ends.
    await localPage.locator('[data-battle-hand] .hand-card-entry [data-battle-card-id="crystal"]').first().click()
    await expect.poll(async () => (await localSnapshot(localPage)).view.players[0].playedThisTurn.length).toBe(1)
    await onlinePage.locator('[data-online-hand] .ob-hand-card[data-online-card-id="crystal"] [data-online-action="play"]:not([disabled])').first().click()
    await waitSeq(onlinePage, 1)
    await expectViewsEqual(localPage, states, roomCode)

    // Play the second Gem on both ends.
    await localPage.locator('[data-battle-hand] .hand-card-entry [data-battle-card-id="moonstone_shard"]').first().click()
    await expect.poll(async () => (await localSnapshot(localPage)).view.players[0].playedThisTurn.length).toBe(2)
    await onlinePage.locator('[data-online-hand] .ob-hand-card[data-online-card-id="moonstone_shard"] [data-online-action="play"]:not([disabled])').first().click()
    await waitSeq(onlinePage, 2)
    await expectViewsEqual(localPage, states, roomCode)

    // Buy the first market pile; both ends enter the same optional gem choice.
    await localPage.locator('.market-grid [data-battle-pile-index="0"]').click()
    await expect.poll(async () => (await localSnapshot(localPage)).pendingDecisionKind).toBe('choose_optional')
    await onlinePage.locator('[data-online-market] .ob-pile__hit[data-online-pile-index="0"][data-online-action="buy"]').click()
    await waitSeq(onlinePage, 3)
    const afterBuy = await expectViewsEqual(localPage, states, roomCode)
    expect(afterBuy.view.choice?.kind).toBe('choose_optional')
    await expect(localPage.locator('.decision-modal')).toBeVisible()
    await expect(onlinePage.locator('[data-online-decision]')).toBeVisible()
    await expect(onlinePage.locator('[data-online-prompt]')).toBeVisible()

    // Answer the choice on both ends.
    await localPage.locator('[data-decision-action="accept"]').click()
    await expect.poll(async () => (await localSnapshot(localPage)).pendingDecisionKind).toBeNull()
    await onlinePage.locator('[data-online-decision] [data-online-action="decide"]').first().click()
    await waitSeq(onlinePage, 4)
    await expectViewsEqual(localPage, states, roomCode)

    const finalLocalHand = await localPage.locator('[data-battle-hand] .hand-card-entry [data-battle-card-id]').evaluateAll(
      nodes => nodes.map(node => node.getAttribute('data-battle-card-id')),
    )
    const finalOnlineHand = await onlinePage.locator('[data-online-hand] > .ob-hand-card').evaluateAll(
      nodes => nodes.map(node => node.getAttribute('data-battle-card-id')),
    )
    expect(finalLocalHand).toEqual(finalOnlineHand)

    // Reload and resume the online seat; the board must still match local.
    await onlinePage.reload()
    await onlinePage.locator('[data-online-open]').click()
    await expect(onlinePage.locator('[data-online-resume]')).toBeEnabled()
    await onlinePage.locator('[data-online-resume]').click()
    await waitSeq(onlinePage, 4)
    await expectViewsEqual(localPage, states, roomCode)
  } finally {
    await localContext.close()
    await onlineContext.close()
    await joinerContext.close()
    await handle.close()
  }
})
