import { expect, test, type Locator, type Page } from '@playwright/test'

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const viewport = window.innerWidth
    const app = document.querySelector<HTMLElement>('.app')
    const main = document.querySelector<HTMLElement>('.main-col')
    return {
      document: document.documentElement.scrollWidth - viewport,
      body: document.body.scrollWidth - viewport,
      app: app ? app.scrollWidth - app.clientWidth : 0,
      main: main ? main.scrollWidth - main.clientWidth : 0,
    }
  })
  expect(overflow.document).toBeLessThanOrEqual(1)
  expect(overflow.body).toBeLessThanOrEqual(1)
  expect(overflow.app).toBeLessThanOrEqual(1)
  expect(overflow.main).toBeLessThanOrEqual(1)
}

async function expectTapTarget(page: Page, locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded()
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  const viewport = page.viewportSize()!
  expect(box!.x).toBeGreaterThanOrEqual(-0.5)
  expect(box!.y).toBeGreaterThanOrEqual(-0.5)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 0.5)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5)
  await expect.poll(() => locator.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return top && element.contains(top) ? 'reachable' : top?.outerHTML.slice(0, 180)
  })).toBe('reachable')
}

async function expectMobileNav(page: Page, activePane: 'player' | 'market' | 'nemesis'): Promise<void> {
  await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', activePane)
  for (const pane of ['player', 'market', 'nemesis'] as const) {
    const button = page.locator(`.mobile-nav button[data-pane="${pane}"]`)
    await expectTapTarget(page, button)
  }
}

async function startDeterministicGame(page: Page): Promise<void> {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await page.getByRole('button', { name: 'Start Game', exact: true }).tap()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  const startMain = page.getByRole('button', { name: /^Start Main Phase/ })
  if (await startMain.isVisible().catch(() => false)) await startMain.tap()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  await expectMobileNav(page, 'player')
}

test.describe('390×844 touch mobile board', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('inspects without playing or buying and uses undo, help and exit without a keyboard', async ({ page }) => {
    await startDeterministicGame(page)
    const nav = page.locator('.mobile-nav')
    const more = nav.getByRole('button', { name: 'More' })
    const inspect = nav.getByRole('button', { name: 'Inspect' })
    const preview = page.locator('dialog.touch-card-preview')
    const crystals = page.locator('.hand [data-hand-card-id="crystal"]')
    const count = await crystals.count()
    await inspect.tap()
    await crystals.first().tap()
    await expect(preview).toBeVisible()
    await preview.getByRole('button').tap()
    await expect(crystals).toHaveCount(count)
    await crystals.first().tap()
    await expect(crystals).toHaveCount(count - 1)
    await more.tap()
    await nav.getByRole('button', { name: 'Undo' }).tap()
    await expect(crystals).toHaveCount(count)
    await nav.locator('[data-pane="market"]').tap()
    const pile = page.locator('.market-grid .pile').first()
    const remaining = await pile.locator('.remaining').innerText()
    await inspect.tap()
    await pile.tap()
    await expect(preview).toBeVisible()
    await preview.getByRole('button').tap()
    await expect(pile.locator('.remaining')).toHaveText(remaining)
    await more.tap()
    await nav.getByRole('button', { name: 'Game Help' }).tap()
    await expect(page.locator('#help-title')).toBeVisible()
    await expectTapTarget(page, page.locator('.help-head button'))
    await page.locator('.help-head button').tap()
    await more.tap()
    await nav.getByRole('button', { name: 'Return to Main Menu' }).tap()
    await expectTapTarget(page, page.locator('.exit-overlay .btn.primary'))
    await page.locator('.exit-overlay .btn.primary').tap()
    await expect(nav).toBeHidden()
    await expect(page.locator('.main-menu')).toBeVisible()
  })

  test('plays cards, buys from the market, visits the nemesis area, and returns to the player pane', async ({ page }) => {
    await startDeterministicGame(page)
    await expect(page.locator('.player-area')).toBeVisible()
    await expectNoHorizontalOverflow(page)

    const handGems = page.locator('.hand .card.gem')
    const initialGems = await handGems.count()
    expect(initialGems).toBeGreaterThan(0)
    const initialCrystals = await page.locator('.hand [data-hand-card-id="crystal"]').count()
    expect(initialCrystals).toBeGreaterThan(0)

    await handGems.first().tap()
    await expect(page.locator('.card-motion-shield')).toHaveCount(0)
    await expect(page.locator('.hand .card.gem')).toHaveCount(initialGems - 1)
    await expect(page.locator('.played-zone-center .card').first()).toBeVisible()

    for (let remaining = initialGems - 1; remaining > 0; remaining--) {
      await page.locator('.hand .card.gem').first().tap()
      await expect(page.locator('.card-motion-shield')).toHaveCount(0)
      await expect(page.locator('.hand .card.gem')).toHaveCount(remaining - 1)
    }

    await expectTapTarget(page, page.locator('.controls .btn.primary'))
    await expect(page.locator('.controls .btn.primary')).toBeEnabled()

    await page.locator('.mobile-nav button[data-pane="market"]').tap()
    await expectMobileNav(page, 'market')
    await expect(page.locator('.market-col')).toBeVisible()
    await expectNoHorizontalOverflow(page)

    const affordable = page.locator('.market-grid .pile.can-buy').first()
    await expect(affordable).toBeVisible()
    const pileIndex = await affordable.getAttribute('data-supply-pile-index')
    expect(pileIndex).not.toBeNull()
    const remainingLabel = page.locator(`.market-grid .pile[data-supply-pile-index="${pileIndex}"] .remaining`)
    const beforePurchase = Number(await remainingLabel.textContent())
    expect(beforePurchase).toBeGreaterThan(0)
    await expectTapTarget(page, affordable)
    await affordable.tap()
    await expect(page.locator('.card-motion-shield')).toHaveCount(0)
    await expect.poll(async () => Number(await remainingLabel.textContent())).toBe(beforePurchase - 1)

    await page.locator('.mobile-nav button[data-pane="nemesis"]').tap()
    await expectMobileNav(page, 'nemesis')
    await expect(page.locator('.nemesis-area')).toBeVisible()
    await expect(page.locator('.nemesis-mat-column')).toBeVisible()
    await expect(page.locator('.nemesis-mat-wrap')).toBeVisible()
    await expect(page.locator('.nemesis-play')).toBeVisible()
    await expect(page.locator('.nemesis-pile-slot').first()).toBeVisible()
    await expectTapTarget(page, page.locator('.nemesis-mat-wrap'))
    await expectNoHorizontalOverflow(page)

    await page.locator('.mobile-nav button[data-pane="player"]').tap()
    await expectMobileNav(page, 'player')
    await expect(page.locator('.player-area')).toBeVisible()
    await expect(page.locator('.controls')).toBeVisible()
    await expect(page.locator('.played-zone-center .card').first()).toBeVisible()
    await expectNoHorizontalOverflow(page)
  })
})
