import { expect, test, type Page } from '@playwright/test'
import { startGameWithMages } from './hidden-season-helpers'

async function resolveStartupInterrupts(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const next = page.getByRole('button', { name: /^(Continue|Resolve Card|Skip|Confirm|Attack .+|Gravehold)$/ }).first()
    if (!(await next.isVisible().catch(() => false))) break
    if (!(await next.isEnabled().catch(() => false))) break
    await next.click()
  }
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
}

test('hovering a market card with mechanics shows its card and keyword previews, hides on leave, and localizes', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await startGameWithMages(page, ['jian', 'brama'], 'rageborne', {
    mode: 'manual',
    slots: [
      'vriswood_amber', 'diamond_cluster', 'burning_opal',
      'omen_loop', 'bottled_vortex',
      'lava_tendril', 'essence_theft', 'planar_insight', 'arcane_nexus',
    ],
  })
  await resolveStartupInterrupts(page)
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))

  const supplyCard = page.locator('.market-grid [data-supply-card-id="omen_loop"]')
  await expect(supplyCard).toBeVisible()

  await supplyCard.hover()
  const cardPreview = page.locator('.card-hover-preview')
  const keywordPreview = page.locator('.card-keyword-preview')
  await expect(cardPreview).toBeVisible()
  await expect(keywordPreview).toBeVisible()
  await expect(keywordPreview).toContainText('开发')
  await expect(keywordPreview).toContainText('脉冲')

  await page.mouse.move(0, 0)
  await expect(cardPreview).toBeHidden()
  await expect(keywordPreview).toBeHidden()

  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await supplyCard.hover()
  await expect(cardPreview).toBeVisible()
  await expect(keywordPreview).toBeVisible()
  await expect(keywordPreview).toContainText('Develop')
  const card = await cardPreview.boundingBox()
  const notes = await keywordPreview.boundingBox()
  if (!card || !notes) throw new Error('Both previews must be visible')
  expect(notes.x + notes.width <= card.x || notes.x >= card.x + card.width).toBe(true)
  expect(await keywordPreview.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true)
  await page.mouse.move(0, 0)
  await page.locator('.mage-image-wrap').first().hover()
  await expect(page.locator('.mage-preview')).toBeVisible()
  await expect(keywordPreview).toHaveCount(0)

  await page.mouse.move(0, 0)
  await page.evaluate(async () => {
    const { useUiPreferences } = await import('/src/game/useUiPreferences.ts')
    useUiPreferences().setGuidance('compact')
  })
  await supplyCard.hover()
  await expect(cardPreview).toBeVisible()
  await expect(keywordPreview).toBeHidden()

  await page.mouse.move(0, 0)
  await page.evaluate(async () => {
    const { useUiPreferences } = await import('/src/game/useUiPreferences.ts')
    useUiPreferences().setGuidance('beginner')
  })
  await supplyCard.hover()
  await expect(cardPreview).toBeVisible()
  await expect(keywordPreview).toBeVisible()
})
