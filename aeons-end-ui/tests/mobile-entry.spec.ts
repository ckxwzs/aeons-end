import { expect, test, type Locator, type Page } from '@playwright/test'

type Locale = 'en' | 'zh'

const copy: Record<Locale, {
  settings: string
  language: string
  startNew: string
  setupTitle: string
  startGame: string
}> = {
  en: {
    settings: 'Game settings',
    language: 'Language',
    startNew: 'Start New Game',
    setupTitle: 'Choose Your Battle',
    startGame: 'Start Game',
  },
  zh: {
    settings: '游戏设置',
    language: '语言',
    startNew: '开始新游戏',
    setupTitle: '选择你的战斗',
    startGame: '开始游戏',
  },
}

const viewports = [
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const

async function expectNoHorizontalOverflow(page: Page, stage: string): Promise<void> {
  const layout = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(layout.scrollWidth, `${stage} has horizontal overflow`).toBeLessThanOrEqual(layout.innerWidth)
}

async function expectInViewport(locator: Locator, page: Page, label: string): Promise<void> {
  await expect(locator, `${label} is not visible`).toBeVisible()
  const box = await locator.boundingBox()
  const viewport = page.viewportSize()!
  expect(box, `${label} has no bounding box`).not.toBeNull()
  expect(box!.width, `${label} has no width`).toBeGreaterThan(0)
  expect(box!.height, `${label} has no height`).toBeGreaterThan(0)
  expect(box!.x, `${label} overflows left`).toBeGreaterThanOrEqual(-1)
  expect(box!.x + box!.width, `${label} overflows right`).toBeLessThanOrEqual(viewport.width + 1)
  expect(box!.y, `${label} overflows top`).toBeGreaterThanOrEqual(-1)
  expect(box!.y + box!.height, `${label} overflows bottom`).toBeLessThanOrEqual(viewport.height + 1)
}

async function expectTappableButton(locator: Locator, page: Page, label: string): Promise<void> {
  await expect(locator, `${label} is not enabled`).toBeEnabled()
  await locator.scrollIntoViewIfNeeded()
  await expectInViewport(locator, page, label)
}

for (const viewport of viewports) {
  test.describe(`mobile entry ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true })

    for (const locale of ['en', 'zh'] as const) {
      test(`main menu → settings → start game works in ${locale}`, async ({ page }) => {
        const labels = copy[locale]
        await page.addInitScript(() => { Math.random = () => 0 })
        await page.goto(`/?main-menu=1&lang=${locale}`)

        await expectNoHorizontalOverflow(page, 'main menu')
        const settingsButton = page.getByRole('button', { name: labels.settings, exact: true })
        await expectTappableButton(settingsButton, page, 'main menu settings button')
        await settingsButton.tap()

        const panel = page.getByRole('region', { name: labels.settings, exact: true })
        await expect(panel).toBeVisible()
        await expectInViewport(panel, page, 'settings panel')
        await expect(panel.getByLabel(labels.language, { exact: true })).toHaveValue(locale)
        await expectNoHorizontalOverflow(page, 'open settings')

        await settingsButton.tap()
        await expect(panel).toHaveCount(0)

        const startNewButton = page.getByRole('button', { name: labels.startNew })
        await expectTappableButton(startNewButton, page, 'start new game button')
        await startNewButton.tap()
        await expect(page.getByRole('heading', { name: labels.setupTitle, exact: true })).toBeVisible()
        await expectNoHorizontalOverflow(page, 'setup screen')

        const startGameButton = page.getByRole('button', { name: labels.startGame, exact: true })
        await expectTappableButton(startGameButton, page, 'setup start game button')
        await startGameButton.tap()
        await expect(page.locator('.turn-transition-shield')).toHaveCount(0)

        const mobileNav = page.locator('.mobile-nav')
        await expect(mobileNav).toBeVisible()
        await expectInViewport(mobileNav, page, 'in-game mobile nav')
        await expectNoHorizontalOverflow(page, 'game board')
      })
    }
  })
}
