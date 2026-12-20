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

async function prepareLethalSparkCast(page: Page) {
  await page.keyboard.press('Control+d')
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
  game.nemesis.hp = 1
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
}

test('lethal Spark shows the localized victory title and Nemesis defeated reason', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await prepareLethalSparkCast(page)

  const title = page.locator('.gameover-title')
  const reason = page.locator('.gameover-reason')

  await page.locator('.breach[data-breach-index="1"] .breach-spell-card-frame').click()

  await expect(title).toHaveText('Victory!')
  await expect(reason).toHaveText('Nemesis defeated.')

  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  await expect(title).toHaveText('胜利！')
  await expect(reason).toHaveText('天罚已被击败。')

  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await expect(title).toHaveText('Victory!')
  await expect(reason).toHaveText('Nemesis defeated.')
})
