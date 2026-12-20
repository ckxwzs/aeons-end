import { test, expect, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

async function startCleanGame(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tab', { name: 'Wave 1' }).first().click()
  await page.getByRole('tab', { name: 'Wave 1' }).last().click()
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game' }).click()
  for (let attempt = 0; attempt < 20; attempt++) {
    const continueButton = page.getByRole('button', { name: 'Continue', exact: true })
    if (await continueButton.isVisible().catch(() => false)) {
      await continueButton.click()
      continue
    }
    const resolveCard = page.getByRole('button', { name: 'Resolve Card', exact: true })
    if (await resolveCard.isVisible().catch(() => false)) {
      await resolveCard.click()
      continue
    }
    const skip = page.getByRole('button', { name: 'Skip', exact: true })
    if (await skip.isVisible().catch(() => false)) {
      await skip.click()
      continue
    }
    const confirm = page.getByRole('button', { name: 'Confirm', exact: true })
    if (await confirm.isVisible().catch(() => false)) {
      await confirm.click()
      continue
    }
    break
  }
}

async function applyDebugState(page: Page, update: (debugState: any) => void) {
  await page.keyboard.press('Control+d')
  const stateField = page.locator('.debug-panel textarea')
  await expect(stateField).toBeVisible()
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await stateField.inputValue())
  update(debugState)
  await stateField.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)', exact: true }).click()
}

function husks(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    instanceId: `swarm-husk-${index + 1}`,
    tokenId: 'husk',
    regionId: `h${index + 1}`,
    lifeTokens: 1,
    maxLifeTokens: 1,
  }))
}

test('Carapace Queen sub-board shows the visible husk count', async ({ page }) => {
  await startCleanGame(page)
  await applyDebugState(page, debugState => {
    const game = debugState.game
    const player = game.players[0]
    debugState.phase = 'casting'
    debugState.selectedPlayer = player.id
    game.currentTurn = player.id
    game.currentPhase = 'casting'
    game.pendingDecision = null
    game.pendingEffect = null
    game.pendingNemesisDiscard = null
    game.nemesisResolution = null
    game.nemesis.type = 'carapace_queen'
    game.nemesis.playArea = []
    game.nemesis.subBoardTokens = husks(5)
  })

  const board = page.locator('.nemesis-sub-board')
  const count = board.locator('[data-sub-board-token-count="husk"]')
  await expect(count).toBeVisible()
  await expect(count).toHaveAttribute('data-husk-count', '5')
  await expect(count).toHaveAttribute('aria-label', 'Husks in play: 5 of 15')
  await expect(count).toContainText('Husks')
  await expect(count).toContainText('5')
  await expect(board.locator('.nemesis-sub-board-token-anchor')).toHaveCount(5)

  await applyDebugState(page, debugState => {
    debugState.game.nemesis.subBoardTokens = husks(13)
  })
  await expect(count).toHaveAttribute('data-husk-count', '13')
  await expect(count).toHaveAttribute('aria-label', 'Husks in play: 13 of 15')
  await expect(count).toContainText('13')
})
