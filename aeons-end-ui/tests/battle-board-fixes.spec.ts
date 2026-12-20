import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame, resolveEffects } from '../../aeons-end-engine/src/engine'
import type { CardEffect, GameState, PendingDecision } from '../../aeons-end-engine/src/types'
import { resumeLatestSave } from './helpers'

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

function localSave(id: string, mutate?: (game: GameState) => void) {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  mutate?.(game)
  return {
    game,
    id,
    name: id,
    phase: 'main',
    selectedPlayer: player.id,
  }
}

function preparedOnlineState(
  effects: CardEffect[],
  mutate?: (game: GameState) => void,
): Record<string, unknown> {
  const state = match.createMatch({
    mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
  }, 9) as Record<string, any>
  const game = createGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  mutate?.(game)
  game.currentTurn = player.id
  game.currentPhase = 'main'
  resolveEffects(game, player.id, effects, 'battle-board-fixes')
  state.game = game
  delete state.collective
  return state
}

async function openOnlineRoom(
  browser: Browser,
  prepared: Record<string, unknown>,
  zhOptions?: BrowserContextOptions,
  onZhPage?: (page: Page) => void,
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
  onZhPage?.(zhPage)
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

function faceDownPreppedDecision(
  kind: 'select_prepped_spells' | 'select_prepped_spell',
  playerId: string,
  breachIndex: number,
): PendingDecision {
  return {
    id: kind === 'select_prepped_spells' ? 'hidden-prepped-multi' : 'hidden-prepped-single',
    playerId,
    prompt: 'Choose a face-down spell',
    kind,
    candidates: [{
      playerId,
      breachIndex,
      spellIndex: 0,
      cardId: 'immolate',
      cardName: 'Immolate',
    }],
    min: 1,
    max: 1,
    ...(kind === 'select_prepped_spell' ? { allowSkip: true } : {}),
  } as unknown as PendingDecision
}

test('local adapter materializes card instances at boundaries and view reads do not write live game state', async ({ page }) => {
  const save = localSave('adapter-boundary')
  await page.addInitScript(saved => localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved])), save)
  await resumeLatestSave(page)
  await expect(page.locator('[data-battle-board]')).toHaveAttribute('data-battle-mode', 'local')

  const result = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const { createLocalBattleAdapter } = await import('/src/game/battle-board/local-adapter.ts')
    const api = useGame()
    const game = api.state.game!
    const player = game.players[0] as any
    delete player.handInstanceIds
    delete player.deckInstanceIds
    delete player.discardInstanceIds
    delete player.playedThisTurnInstanceIds
    const adapter = createLocalBattleAdapter(api as any)
    const initialized = {
      hand: player.handInstanceIds?.length ?? null,
      deck: player.deckInstanceIds?.length ?? null,
      discard: player.discardInstanceIds?.length ?? null,
      played: player.playedThisTurnInstanceIds?.length ?? null,
      handCards: player.hand.length,
      deckCards: player.deck.length,
      discardCards: player.discard.length,
      playedCards: player.playedThisTurn.length,
    }
    player.deckInstanceIds = undefined
    const counterBefore = game.cardInstanceCounter ?? 0
    const view = adapter.view
    return {
      initialized,
      deckIdsAfterRead: player.deckInstanceIds ?? null,
      counterBefore,
      counterAfter: game.cardInstanceCounter ?? 0,
      deckCount: view.players[0]?.deckCount ?? null,
    }
  })

  expect(result.initialized.hand).toBe(result.initialized.handCards)
  expect(result.initialized.deck).toBe(result.initialized.deckCards)
  expect(result.initialized.discard).toBe(result.initialized.discardCards)
  expect(result.initialized.played).toBe(result.initialized.playedCards)
  expect(result.deckIdsAfterRead).toBeNull()
  expect(result.counterAfter).toBe(result.counterBefore)
  expect(result.deckCount).toBe(result.initialized.deckCards)
})

test('online face-down prepped spell choices stay hidden in the decision panel', async ({ browser }) => {
  test.setTimeout(60_000)
  for (const kind of ['select_prepped_spells', 'select_prepped_spell'] as const) {
    const prepared = preparedOnlineState([], game => {
      const player = game.players[0]!
      const breach = player.breaches.find(candidate => candidate.index === 2) ?? player.breaches[0]!
      breach.opened = true
      breach.prepSpells = ['immolate']
      breach.preppedThisTurn = [false]
      breach.preppedSpellFaceDown = [true]
      breach.prepSpellPartnerBreach = []
      delete (breach as any).preppedSpellInstanceIds
      game.pendingDecision = faceDownPreppedDecision(kind, player.id, breach.index)
    })
    const room = await openOnlineRoom(browser, prepared)
    try {
      const panel = room.zhPage.locator('[data-online-decision]')
      await expect(panel).toBeVisible()
      await expect(room.zhPage.locator('body')).not.toContainText('immolate')
      await expect(room.zhPage.locator('body')).not.toContainText('Immolate')
      const html = (await panel.innerHTML()).toLowerCase()
      expect(html).not.toContain('immolate')
      expect(html).not.toContain('unknown')
      if (kind === 'select_prepped_spells') {
        const card = panel.locator('.decision-card-choice').first()
        await expect(card).toBeVisible()
        expect(await card.getAttribute('data-card-selection-id')).toBeNull()
        expect(await card.getAttribute('data-card-selection-key')).toMatch(/^face_down:/)
        expect(await card.getAttribute('aria-label')).not.toMatch(/immolate/i)
      } else {
        const buttons = panel.getByRole('button')
        await expect(buttons.first()).toBeVisible()
        for (const label of await buttons.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') ?? ''))) {
          expect(label).not.toMatch(/immolate/i)
        }
      }
    } finally {
      await room.zhContext.close()
      await room.enContext.close()
      await room.handle.close()
    }
  }
})

test('online adapter rebuild keeps the injected adapter fresh and each Space press submits once', async ({ browser }) => {
  test.setTimeout(60_000)
  const prepared = preparedOnlineState([{
    kind: 'choose_optional',
    prompt: 'Reveal the turn order deck?',
    effects: [{ kind: 'reveal_turn_order_deck' }],
  }])
  const actFrames: unknown[] = []
  const room = await openOnlineRoom(browser, prepared, undefined, page => {
    page.on('websocket', socket => {
      socket.on('framesent', event => {
        const payload = typeof event.payload === 'string'
          ? event.payload
          : Buffer.from(event.payload).toString('utf8')
        try {
          const parsed = JSON.parse(payload) as { type?: string }
          if (parsed.type === 'act') actFrames.push(parsed)
        } catch {
          // Ignore non-JSON frames.
        }
      })
    })
  })
  try {
    const panel = room.zhPage.locator('[data-online-decision]')
    await expect(panel).toBeVisible()
    await panel.locator('[data-decision-action="accept"]').focus()
    await room.zhPage.keyboard.press('Space')
    await expect(room.zhPage.locator('[data-online-board]')).toHaveAttribute('data-seq', '1')
    expect(actFrames).toHaveLength(1)
    await expect(panel.locator('.turn-order-token-choice')).toHaveCount(6)
    await expect(panel.locator('.turn-order-token-row')).toBeVisible()
    await room.zhPage.keyboard.press('Space')
    await expect(room.zhPage.locator('[data-online-board]')).toHaveAttribute('data-seq', '2')
    expect(actFrames).toHaveLength(2)
    await expect(panel).toHaveCount(0)
    await room.zhPage.waitForTimeout(150)
    expect(actFrames).toHaveLength(2)
  } finally {
    await room.zhContext.close()
    await room.enContext.close()
    await room.handle.close()
  }
})

test('dragging one hand spell to a Breach submits exactly once', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const save = localSave('drag-single-submit', game => {
    const player = game.players[0]!
    const breach = player.breaches.find(candidate => candidate.index === 2)!
    breach.opened = true
    player.hand = ['spark', 'crystal']
    player.deck = ['crystal']
    player.discard = []
    player.playedThisTurn = []
  })
  await page.addInitScript(saved => localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved])), save)
  await resumeLatestSave(page)
  await expect(page.locator('[data-battle-board]')).toHaveAttribute('data-battle-mode', 'local')
  const card = page.locator('.hand-card-entry [data-hand-card-id="spark"]').first()
  const breach = page.locator('.breach[data-breach-index="2"]')
  await expect(card).toBeVisible()
  await expect(breach).toBeVisible()
  const logBefore = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    return useGame().state.log.length
  })
  const source = await card.boundingBox()
  const target = await breach.boundingBox()
  expect(source).not.toBeNull()
  expect(target).not.toBeNull()
  await page.mouse.move(source!.x + source!.width / 2, source!.y + source!.height / 2)
  await page.mouse.down()
  await page.mouse.move(target!.x + target!.width / 2, target!.y + target!.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    return useGame().state.game?.players[0]?.breaches.find(item => item.index === 2)?.prepSpells ?? []
  })).toEqual(['spark'])
  await expect.poll(async () => page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    return state.cardMotionBatchActive === true || state.turnTransitionActive === true
  }), { timeout: 10_000 }).toBe(false)
  const result = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    const player = state.game!.players[0]!
    return {
      hand: [...player.hand],
      prepSpells: player.breaches.find(item => item.index === 2)?.prepSpells ?? [],
      logLength: state.log.length,
    }
  })
  expect(result.hand).toEqual(['crystal'])
  expect(result.prepSpells).toEqual(['spark'])
  expect(result.logLength - logBefore).toBeLessThanOrEqual(1)
})
