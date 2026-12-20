import { test, expect, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

async function startGame(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
}

async function switchLanguage(page: Page, language: 'en' | 'zh') {
  await page.evaluate(async locale => {
    const i18n = await import('/src/i18n/index.ts')
    i18n.setLocale(locale)
  }, language)
}

async function configurePowerTurnWithDraw(page: Page) {
  await page.keyboard.press('Control+d')
  await expect(page.getByText('Debug Tools', { exact: true })).toBeVisible()
  await page.getByLabel('Show Log Panel').check()
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  const game = current.game
  const player = game.players[0]
  current.phase = 'nemesis_main'
  current.selectedPlayer = player.id
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.pendingDecision = {
    id: 'nemesis-log-power-confirm',
    prompt: 'Resolve Power: Dark Conclusion',
    kind: 'confirm_nemesis_effect',
    cardId: 'dark_conclusion',
    instanceId: 'dark-conclusion:log-test',
    trigger: 'power_resolved',
  }
  game.pendingEffect = null
  game.pendingNemesisDiscard = null
  game.nemesis.nemesisTurnNumber = 1
  game.nemesis.playArea = [{
    cardId: 'dark_conclusion',
    cardType: 'power',
    placedAt: 101,
    instanceId: 'dark-conclusion:log-test',
    enteredOnNemesisTurn: 0,
    powerTokens: 3,
  }]
  game.nemesis.deck = ['dismal_outcome']
  game.nemesis.deckInstanceIds = undefined
  game.nemesis.discard = []
  game.nemesis.discardInstanceIds = undefined
  game.nemesisResolution = {
    step: 'main',
    mainQueue: ['dark-conclusion:log-test'],
    mainIndex: 0,
    activeCardInstanceId: 'dark-conclusion:log-test',
    activeCardId: 'dark_conclusion',
    activeTrigger: 'power_resolved',
    mainEffectConfirmed: false,
  }
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  const toggle = page.locator('.log-toggle')
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(page.locator('.log-panel .log')).toBeVisible()
}

test('Nemesis Power token countdown and card reveal logs localize and restore original English', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await configurePowerTurnWithDraw(page)

  const log = page.locator('.log-panel .log')
  await page.keyboard.press('Space')

  const enCountdown = log.locator('div').filter({ hasText: 'Dark Conclusion loses 1 Power token (2 remaining)' })
  await expect(enCountdown).toHaveCount(1)
  await expect(enCountdown).toHaveText('Dark Conclusion loses 1 Power token (2 remaining)')
  const enReveal = log.locator('div').filter({ hasText: 'Nemesis card revealed: Dismal Outcome' })
  await expect(enReveal).toHaveCount(1)
  await expect(enReveal).toHaveText('Nemesis card revealed: Dismal Outcome')

  await switchLanguage(page, 'zh')
  const zhCountdown = log.locator('div').filter({ hasText: '黑暗终章失去 1 个力量标记（剩余 2 个）' })
  await expect(zhCountdown).toHaveCount(1)
  await expect(zhCountdown).toHaveText('黑暗终章失去 1 个力量标记（剩余 2 个）')
  const zhReveal = log.locator('div').filter({ hasText: '揭示天罚牌：凄惨结局' })
  await expect(zhReveal).toHaveCount(1)
  await expect(zhReveal).toHaveText('揭示天罚牌：凄惨结局')
  await expect(log).not.toContainText('Dark Conclusion loses 1 Power token')
  await expect(log).not.toContainText('Nemesis card revealed: Dismal Outcome')

  await switchLanguage(page, 'en')
  await expect(enCountdown).toHaveCount(1)
  await expect(enCountdown).toHaveText('Dark Conclusion loses 1 Power token (2 remaining)')
  await expect(enReveal).toHaveCount(1)
  await expect(enReveal).toHaveText('Nemesis card revealed: Dismal Outcome')
  await expect(log).not.toContainText('黑暗终章失去 1 个力量标记')
  await expect(log).not.toContainText('揭示天罚牌：凄惨结局')
})
