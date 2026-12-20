import { expect, test, type Page } from '@playwright/test'

async function chooseOmenLoopMarketSlot(page: Page): Promise<void> {
  await page.locator('.market-slot-card').nth(3).click()
  const picker = page.locator('.setup-market-picker')
  await expect(picker).toBeVisible()
  await picker.getByRole('tablist', { name: 'Market Card Wave' }).getByRole('tab', { name: 'Wave 9' }).click()
  const omenLoop = picker.locator('.market-picker-card').filter({ has: page.locator('img[alt="Omen Loop"]') })
  await expect(omenLoop).toBeVisible()
  await omenLoop.click()
  await page.getByRole('button', { name: 'Close market card picker' }).click()
  await expect(picker).toHaveCount(0)
}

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
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await chooseOmenLoopMarketSlot(page)
  await page.getByRole('button', { name: 'Start Game' }).click()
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
