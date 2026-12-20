import { expect, test, type Page } from '@playwright/test'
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

async function prepareSparkCast(page: Page) {
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  const game = current.game
  const player = game.players[0]
  current.phase = 'casting'
  current.selectedPlayer = player.id
  game.currentTurn = player.id
  game.currentPhase = 'casting'
  game.pendingDecision = null
  game.pendingEffect = null
  game.pendingNemesisDiscard = null
  game.nemesisResolution = null
  game.nemesis.playArea = []
  game.nemesis.hp = game.nemesis.maxHp
  player.spellsCastThisTurn = 0
  for (const breach of player.breaches) {
    breach.prepSpells = []
    breach.preppedThisTurn = []
    breach.preppedSpellFaceDown = []
  }
  const breach = player.breaches[0]
  breach.opened = true
  breach.prepSpells = ['spark']
  breach.preppedThisTurn = [false]
  breach.preppedSpellFaceDown = [false]
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  const toggle = page.getByRole('button', { name: 'Toggle log' })
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(page.locator('.log-panel .log')).toBeVisible()
}

async function switchLanguage(page: Page, language: 'en' | 'zh') {
  await page.getByRole('button', { name: language === 'zh' ? 'Game settings' : '游戏设置' }).click()
  await page.getByLabel(language === 'zh' ? 'Language' : '语言', { exact: true }).selectOption(language)
  await page.getByRole('button', { name: language === 'zh' ? '游戏设置' : 'Game settings' }).click()
}

test('casting Spark damage on Rageborne localizes the same log entry and restores English', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await prepareSparkCast(page)

  const log = page.locator('.log-panel .log')
  await page.locator('.breach[data-breach-index="1"] .breach-spell-card-frame').click()

  const enDamage = log.locator('div').filter({ hasText: 'Nemesis takes 1 damage' })
  await expect(enDamage).toHaveCount(1)

  await switchLanguage(page, 'zh')
  const zhDamage = log.locator('div').filter({ hasText: '受到 1 点伤害' })
  await expect(zhDamage).toHaveCount(1)
  await expect(zhDamage).toContainText('狂怒之裔')

  await switchLanguage(page, 'en')
  await expect(log.locator('div').filter({ hasText: 'Nemesis takes 1 damage' })).toHaveCount(1)
})

async function configureBramaMainPhase(page: Page) {
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  const game = current.game
  const brama = game.players.find((player: any) => player.mageType === 'brama')
  game.currentTurn = brama.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  game.pendingNemesisDiscard = null
  game.nemesisResolution = null
  current.phase = 'main'
  current.selectedPlayer = brama.id
  brama.charge = brama.chargeThreshold
  brama.hp = 8
  brama.hand = []
  brama.playedThisTurn = []
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  await page.getByRole('button', { name: 'Toggle log' }).click()
  await expect(page.locator('.log-panel .log')).toBeVisible()
}

test('Brama ability healing localizes the action log and restores English', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await configureBramaMainPhase(page)

  const log = page.locator('.log-panel .log')
  await page.getByRole('button', { name: 'Activate Ability', exact: true }).click()
  await expect(page.locator('.decision-overlay')).toBeVisible()
  await page.getByRole('button', { name: 'Heal Brama, HP 8, gain 4 life', exact: true }).click()
  await expect(log).toContainText('Brama gains 2 life (10/10)')

  await switchLanguage(page, 'zh')
  await expect(log.locator('div').filter({ hasText: '布拉玛恢复 2 点生命（10/10）' })).toHaveCount(1)

  await switchLanguage(page, 'en')
  await expect(log).toContainText('Brama gains 2 life (10/10)')
})

async function configureMainPhaseWithChargeCard(page: Page) {
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  const game = current.game
  const player = game.players[0]
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  current.phase = 'main'
  current.selectedPlayer = player.id
  player.hand = ['mages_talisman']
  player.playedThisTurn = []
  player.regularAetherSpent = 0
  player.conditionalAetherEarned = {}
  player.condAetherSpent = {}
  player.aetherTokens = 0
  player.charge = 0
  game.players[1].charge = game.players[1].chargeThreshold
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  await page.getByRole('button', { name: 'Toggle log' }).click()
  await expect(page.locator('.log-panel .log')).toBeVisible()
}

test('playing a card with gain_charge logs localized charge gain and switches to English', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await configureMainPhaseWithChargeCard(page)

  const log = page.locator('.log-panel .log')
  await switchLanguage(page, 'zh')

  await page.locator('.hand [data-hand-card-id="mages_talisman"]').click()
  const line = log.locator('div').filter({ hasText: '简获得 1 点充能（1/4）' })
  await expect(line).toHaveCount(1)
  await expect(line).toContainText('有 1 点充能无法获得')
  await expect(log).not.toContainText('布拉玛获得 1 点充能')

  await switchLanguage(page, 'en')
  await expect(log).toContainText('Jian gains 1 charge (1/4); 1 charge cannot be gained')
})
