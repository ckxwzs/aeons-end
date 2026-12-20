import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const testDir = path.dirname(fileURLToPath(import.meta.url))
const authority = require(path.resolve(testDir, '../../aeons-end-server/authority.cjs')) as {
  createMatch: (config: unknown, seed?: number) => Record<string, unknown>
  apply: (state: unknown, seat: number, command: unknown) => Record<string, unknown>
  actionsFor: (state: unknown, seat: number) => Array<{ type: string; args: unknown[] }>
}
const match = require(path.resolve(testDir, '../../aeons-end-server/match.cjs')) as {
  apply: (...args: unknown[]) => unknown
  project: (...args: unknown[]) => unknown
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

function preparedDiscardPowerState(): Record<string, unknown> {
  let state = authority.createMatch({
    mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard',
  }, 2)
  for (let step = 0; step < 300; step += 1) {
    const actions: Array<{ seat: number; action: { type: string; args: unknown[] } }> = []
    for (let seat = 0; seat < 2; seat += 1) {
      for (const action of authority.actionsFor(state, seat)) actions.push({ seat, action })
    }
    if (actions.some(({ action }) => action.type === 'discardPower')) return state
    const decision = actions.find(({ action }) => action.type === 'decide')
    let pick = decision
    if (!pick) {
      const game = state.game as { currentTurn: string }
      const activeSeat = (state.seats as Array<{ playerId: string }>).findIndex(seat => seat.playerId === game.currentTurn)
      const active = actions.filter(({ seat }) => seat === activeSeat)
      const order = ['play', 'charge', 'endTurn']
      for (const type of order) {
        pick = active.find(({ action }) => action.type === type)
        if (pick) break
      }
    }
    pick = pick ?? actions[0]
    if (!pick) throw new Error('prepared state could not reach discardPower')
    state = authority.apply(state, pick.seat, clone(pick.action))
  }
  throw new Error('prepared state could not reach discardPower')
}

test('power cards expose discardPower on their play-area position even when placedAt is not the array index', async ({ browser }) => {
  const prepared = preparedDiscardPowerState()
  const handle = await startServer({
    port: 0,
    ...match,
    createMatch: () => clone(prepared),
  })
  const contextA = await browser.newContext()
  const contextB = await browser.newContext()
  const pageA = await contextA.newPage()
  const pageB = await contextB.newPage()
  try {
    const query = `&onlineWs=${encodeURIComponent(handle.url)}`
    await pageA.goto(`/?main-menu=1&lang=zh${query}`)
    await pageB.goto(`/?main-menu=1&lang=en${query}`)
    await pageA.locator('[data-online-open]').click()
    await pageA.locator('[data-online-create]').click()
    await expect(pageA.locator('[data-online-room-code]')).toBeVisible()
    const roomCode = (await pageA.locator('[data-online-room-code]').textContent())?.trim() ?? ''
    await pageB.locator('[data-online-open]').click()
    await pageB.locator('[data-online-code]').fill(roomCode)
    await pageB.locator('[data-online-join]').click()
    await expect(pageA.locator('[data-online-board]')).toHaveAttribute('data-seq', '0')
    await expect(pageB.locator('[data-online-board]')).toHaveAttribute('data-seq', '0')

    const powerCard = pageA.locator('[data-online-nemesis-card="woven_sky"]')
    await expect(powerCard).toBeVisible()
    const discard = powerCard.locator('[data-online-action="discardPower"]')
    await expect(discard).toBeVisible()
    await expect(discard).toBeEnabled()
    await discard.click()
    await expect(pageA.locator('[data-online-board]')).toHaveAttribute('data-seq', '1')
    await expect(pageB.locator('[data-online-board]')).toHaveAttribute('data-seq', '1')
    await expect(pageA.locator('[data-online-decision]')).toBeVisible()
  } finally {
    await contextA.close()
    await contextB.close()
    await handle.close()
  }
})
