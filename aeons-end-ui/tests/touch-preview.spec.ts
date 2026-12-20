import { expect, test, type Page } from '@playwright/test'

async function startGame(page: Page): Promise<void> {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  const startMain = page.getByRole('button', { name: /^Start Main Phase/ })
  if (await startMain.isVisible().catch(() => false)) await startMain.click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
}

async function gameSnapshot(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    return JSON.stringify({ game: state.game, phase: state.phase, selectedPlayer: state.selectedPlayer })
  })
}

test.describe('touch card preview', () => {
  test.use({ hasTouch: true, viewport: { width: 1440, height: 900 } })

  test('inspect toggle previews a hand card without changing the game, then normal play resumes', async ({ page }) => {
    await startGame(page)

    const crystals = page.locator('.hand [data-hand-card-id="crystal"]')
    const crystalCount = await crystals.count()
    expect(crystalCount).toBeGreaterThan(0)
    const before = await gameSnapshot(page)

    const toggle = page.locator('.touch-inspect-toggle')
    await expect(toggle).toBeVisible()
    await toggle.tap()

    await crystals.first().tap()
    const preview = page.locator('dialog.touch-card-preview')
    await expect(preview).toBeVisible()
    await expect(crystals).toHaveCount(crystalCount)
    await expect(crystals.first()).toBeVisible()
    expect(await gameSnapshot(page)).toBe(before)

    await page.keyboard.press('Escape')
    await expect(preview).toBeHidden()
    expect(await gameSnapshot(page)).toBe(before)

    await crystals.first().tap()
    await expect(preview).toBeHidden()
    await expect(crystals).toHaveCount(crystalCount - 1)
    await expect(page.locator('.played-zone-center .card').first()).toBeVisible()
  })
})

test.describe('desktop card preview', () => {
  test.use({ hasTouch: false, viewport: { width: 1440, height: 900 } })

  test('desktop does not show the touch inspect toggle', async ({ page }) => {
    await startGame(page)
    await expect(page.locator('.hand [data-hand-card-id="crystal"]').first()).toBeVisible()
    await expect(page.locator('.touch-inspect-toggle')).toBeHidden()
  })
})
