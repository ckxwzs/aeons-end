import { test, expect } from '@playwright/test'
import { selectedMageName } from './helpers'

test('prevents selecting the same Mage twice', async ({ page }) => {
  await page.goto('/')
  const selectedMage = await selectedMageName(page, 2)
  const selectedWave = await page.getByRole('tablist', { name: 'Mage Wave Tabs — Second Player' })
    .getByRole('tab', { selected: true }).textContent()
  await page.getByRole('button', { name: 'Choose First Mage', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Choose Player 1 Mage', exact: true })
  await picker.getByRole('tab', { name: selectedWave?.trim(), exact: true }).click()
  await expect(picker.getByRole('button', { name: `Choose ${selectedMage} Mage`, exact: true })).toBeDisabled()
  await picker.getByRole('button', { name: 'Close Mage picker', exact: true }).click()
  await expect(page.getByText('Market', { exact: true })).toHaveCount(0)
})
