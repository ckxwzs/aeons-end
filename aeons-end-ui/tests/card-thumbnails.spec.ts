import { expect, test, type Locator, type Page } from '@playwright/test'

function resourcePath(url: string, base?: string): string {
  return decodeURIComponent(new URL(url, base).pathname)
}

async function expectImagePath(image: Locator, expectedPath: string): Promise<void> {
  await expect.poll(() => image.evaluate(element => {
    const img = element as HTMLImageElement
    return decodeURIComponent(new URL(img.currentSrc || img.src).pathname)
  })).toBe(expectedPath)
}

async function expectDecodedImage(image: Locator): Promise<void> {
  await expect.poll(() => image.evaluate(async element => {
    const img = element as HTMLImageElement
    if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) return false
    try {
      await img.decode()
      return true
    } catch {
      return false
    }
  })).toBe(true)
}

async function expectThumbnailImages(images: Locator, cardId: string): Promise<void> {
  const expectedPath = `/src/card-thumbs/${cardId}.webp`
  await expect.poll(() => images.count()).toBeGreaterThan(0)
  const count = await images.count()
  for (let index = 0; index < count; index++) {
    const image = images.nth(index)
    await expectImagePath(image, expectedPath)
    await expectDecodedImage(image)
  }
}

async function gameSnapshot(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    return JSON.stringify({ game: state.game, phase: state.phase, selectedPlayer: state.selectedPlayer })
  })
}

test.describe('card thumbnails', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('hand Crystal and market Jade use thumbnails, load originals only when zoomed, and do not trigger play or buy by accident', async ({ page }) => {
    const client = await page.context().newCDPSession(page)
    await client.send('Network.enable')
    await client.send('Network.setCacheDisabled', { cacheDisabled: true })
    await page.addInitScript(() => { Math.random = () => 7.939524948596955e-9 })
    await page.goto('/?lang=en')
    await expect(page.getByRole('button', { name: 'Start Game', exact: true })).toBeVisible()

    const requests: string[] = []
    page.on('request', request => { requests.push(request.url()) })

    await page.getByRole('button', { name: 'Start Game', exact: true }).tap()
    await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
    const startMain = page.getByRole('button', { name: /^Start Main Phase/ })
    if (await startMain.isVisible().catch(() => false)) await startMain.tap()
    await expect(page.locator('.phase')).toContainText('Main Phase')
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'player')
    await expect(page.locator('.card-motion-shield')).toHaveCount(0)

    const origin = new URL(page.url()).origin
    const originalUrls = await page.evaluate(async () => {
      const { cardImageUrl } = await import('/src/card-images.ts')
      return { crystal: cardImageUrl('crystal'), jade: cardImageUrl('jade') }
    })
    expect(originalUrls.crystal).toBeTruthy()
    expect(originalUrls.jade).toBeTruthy()
    const originalCrystalPath = resourcePath(originalUrls.crystal!, origin)
    const originalJadePath = resourcePath(originalUrls.jade!, origin)
    const originalRequests = (path: string) =>
      requests.map(url => resourcePath(url, origin)).filter(requestPath => requestPath === path)

    const handCrystals = page.locator('.hand [data-hand-card-id="crystal"]')
    await expectThumbnailImages(handCrystals.locator('img'), 'crystal')
    expect(originalRequests(originalCrystalPath)).toEqual([])
    expect(originalRequests(originalJadePath)).toEqual([])

    const nav = page.locator('.mobile-nav')
    const preview = page.locator('dialog.touch-card-preview')
    const snapshotBeforePreview = await gameSnapshot(page)
    const crystalsBeforePreview = await handCrystals.count()
    expect(crystalsBeforePreview).toBeGreaterThan(0)

    await nav.getByRole('button', { name: 'Inspect' }).tap()
    await handCrystals.first().tap()
    await expect(preview).toBeVisible()
    const crystalPreviewImage = preview.locator('img')
    await expectImagePath(crystalPreviewImage, originalCrystalPath)
    await expectDecodedImage(crystalPreviewImage)
    await expect.poll(() => originalRequests(originalCrystalPath).length).toBeGreaterThan(0)
    await preview.getByRole('button').tap()
    await expect(preview).toBeHidden()
    await expect(handCrystals).toHaveCount(crystalsBeforePreview)
    expect(await gameSnapshot(page)).toBe(snapshotBeforePreview)

    await nav.locator('[data-pane="market"]').tap()
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'market')
    const jadePile = page.locator('.market-grid .pile[data-supply-card-id="jade"]')
    await expect(jadePile).toBeVisible()
    await expectThumbnailImages(jadePile.locator('img'), 'jade')
    expect(originalRequests(originalJadePath)).toEqual([])
    const jadeRemaining = jadePile.locator('.remaining')
    const jadeRemainingBeforePreview = await jadeRemaining.textContent()

    await nav.getByRole('button', { name: 'Inspect' }).tap()
    await jadePile.tap()
    await expect(preview).toBeVisible()
    const jadePreviewImage = preview.locator('img')
    await expectImagePath(jadePreviewImage, originalJadePath)
    await expectDecodedImage(jadePreviewImage)
    await expect.poll(() => originalRequests(originalJadePath).length).toBeGreaterThan(0)
    await preview.getByRole('button').tap()
    await expect(preview).toBeHidden()
    await expect(jadeRemaining).toHaveText(jadeRemainingBeforePreview ?? '')
    expect(await gameSnapshot(page)).toBe(snapshotBeforePreview)

    await nav.locator('[data-pane="player"]').tap()
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'player')
    await expect(nav.getByRole('button', { name: 'Inspect' })).toBeVisible()
    for (let remaining = crystalsBeforePreview; remaining > 0; remaining--) {
      await handCrystals.first().tap()
      await expect.poll(() => handCrystals.count()).toBe(remaining - 1)
      await expect(page.locator('.card-motion-shield')).toHaveCount(0)
    }
    await expect(handCrystals).toHaveCount(0)

    await nav.locator('[data-pane="market"]').tap()
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'market')
    await expect(jadePile).toHaveClass(/can-buy/)
    const beforePurchase = Number(await jadeRemaining.textContent())
    expect(beforePurchase).toBeGreaterThan(0)
    await jadePile.tap()
    await expect.poll(async () => Number(await jadeRemaining.textContent())).toBe(beforePurchase - 1)
    await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  })
})
