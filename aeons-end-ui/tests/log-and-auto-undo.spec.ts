import { test, expect, type Page } from '@playwright/test'
import { selectMage } from './helpers'

async function resolveStartupInterrupts(page: Page) {
  let quietChecks = 0
  for (let attempt = 0; attempt < 40; attempt++) {
    const flight = page.locator('.nemesis-draw-flight-scene')
    if (await flight.count()) {
      await expect(flight).toHaveCount(0, { timeout: 5000 })
      quietChecks = 0
      continue
    }
    const transition = page.locator('.turn-transition-shield')
    if (await transition.isVisible().catch(() => false)) {
      await expect(transition).toBeHidden({ timeout: 5000 })
      quietChecks = 0
      continue
    }
    const reveal = page.locator('.nemesis-draw-reveal-screen')
    if (await reveal.isVisible().catch(() => false)) {
      await reveal.click({ position: { x: 12, y: 12 } })
      quietChecks = 0
      continue
    }
    const next = page.getByRole('button', { name: /^(Continue|Resolve Card|Skip|Confirm|Attack .+|Gravehold)$/ }).first()
    if (await next.isVisible().catch(() => false)) {
      await next.click()
      quietChecks = 0
      continue
    }
    await page.waitForTimeout(100)
    if (++quietChecks >= 3) return
  }
}

async function startGame(page: Page) {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tab', { name: 'Wave 1' }).first().click()
  await page.getByRole('tab', { name: 'Wave 1' }).last().click()
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await page.getByRole('button', { name: 'Start Game' }).click()
  await resolveStartupInterrupts(page)
}

async function editDebugState(page: Page, edit: (state: any) => void) {
  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  edit(current)
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
}

test('opening the log scrolls to its newest entries', async ({ page }) => {
  await startGame(page)
  await expect(page.locator('.log-col')).toHaveCount(0)
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()

  await page.locator('.log-toggle').evaluate(element => {
    const panel = (element as HTMLElement & { __vueParentComponent?: any }).__vueParentComponent
    const log = panel?.setupState?.state?.log
    if (!log) throw new Error('Could not access the Log panel state in the test harness')
    log.splice(0, log.length, ...Array.from({ length: 80 }, (_, index) => ({
      id: index + 1,
      text: `Log entry ${index + 1}`,
      kind: 'info',
    })))
  })

  await page.getByRole('button', { name: 'Toggle log' }).click()
  const log = page.locator('.log-panel .log')
  await expect(log.locator('div').last()).toHaveText('Log entry 80')
  await expect.poll(() => log.evaluate(element =>
    element.scrollTop + element.clientHeight >= element.scrollHeight - 1,
  )).toBe(true)
})

test('one undo reverses a purchase and its automatic transition to Discard Phase', async ({ page }) => {
  await startGame(page)
  await editDebugState(page, current => {
    const game = current.game
    const player = game.players[0]
    game.currentTurn = player.id
    game.currentPhase = 'main'
    game.pendingDecision = null
    game.pendingEffect = null
    game.market.piles[0] = { cardId: 'phoenix_flame', remaining: 5 }
    player.hand = []
    player.playedThisTurn = ['crystal', 'spark']
    player.bonusAether = 3
    player.regularAetherSpent = 0
    player.conditionalAetherEarned = {}
    player.condAetherSpent = {}
    player.aetherTokens = 0
    player.charge = 0
    player.chargeThreshold = 5
    for (const breach of player.breaches) breach.prepSpells = []
    current.phase = 'main'
    current.selectedPlayer = player.id
  })

  await page.locator('[data-supply-card-id="phoenix_flame"]').first().click()
  await expect(page.getByText('Discard Phase · Card Order', { exact: true })).toBeVisible()

  await page.keyboard.press('Control+z')
  await expect(page.getByRole('button', { name: 'End Turn', exact: true })).toBeVisible()

  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const restored = JSON.parse(await field.inputValue())
  expect(restored.phase).toBe('main')
  expect(restored.game.players[0].bonusAether).toBe(3)
  expect(restored.game.players[0].regularAetherSpent).toBe(0)
  expect(restored.game.players[0].discard).not.toContain('phoenix_flame')
  expect(restored.game.market.piles[0]).toEqual({ cardId: 'phoenix_flame', remaining: 5 })
})
