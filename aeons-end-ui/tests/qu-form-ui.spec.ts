import { expect, test, type Page } from '@playwright/test'
import { startGameWithMages } from './hidden-season-helpers'

async function startGame(page: Page, mage1: string, mage2 = 'jian') {
  await startGameWithMages(page, [mage1, mage2])
  for (let attempt = 0; attempt < 20; attempt++) {
    const continueButton = page.getByRole('button', { name: 'Continue', exact: true })
    if (await continueButton.isVisible().catch(() => false)) {
      await continueButton.click()
      continue
    }
    const resolveButton = page.getByRole('button', { name: 'Resolve Card', exact: true })
    if (await resolveButton.isVisible().catch(() => false)) {
      await resolveButton.click()
      continue
    }
    const skipButton = page.getByRole('button', { name: 'Skip', exact: true })
    if (await skipButton.isVisible().catch(() => false)) {
      await skipButton.click()
      continue
    }
    const confirmButton = page.getByRole('button', { name: 'Confirm', exact: true })
    if (await confirmButton.isVisible().catch(() => false)) {
      await confirmButton.click()
      continue
    }
    const damageTarget = page.getByRole('button', { name: /^(Attack .+|Gravehold)$/ }).first()
    if (await damageTarget.isVisible().catch(() => false)) {
      await damageTarget.click()
      continue
    }
    return
  }
}


test('Yan Magda is displayed as a spaced name during gameplay', async ({ page }) => {
  await startGame(page, 'yan_magda')

  await expect(page.locator('.char-btn').first()).toContainText('Yan Magda')
  await expect(page.locator('body')).not.toContainText('yan_magda')
})
