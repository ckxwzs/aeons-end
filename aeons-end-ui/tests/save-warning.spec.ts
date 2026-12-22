import { expect, test, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

const SAVE_KEY = 'aeons-end-saves-v3'
const QUOTA_MESSAGE = {
  en: 'Storage is full. The current game remains playable, but changes may not be saved.',
  zh: '存储空间已满。当前对局仍可继续，但进度可能无法保存。',
} as const

async function readStoredSaves(page: Page): Promise<string | null> {
  return page.evaluate(key => localStorage.getItem(key), SAVE_KEY)
}

async function failSaveWrites(page: Page): Promise<void> {
  await page.evaluate(key => {
    const store = window as Window & { __originalSetItem?: typeof Storage.prototype.setItem }
    store.__originalSetItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name === key) throw new DOMException('Quota exceeded', 'QuotaExceededError')
      return store.__originalSetItem!.call(this, name, value)
    }
  }, SAVE_KEY)
}

async function restoreSaveWrites(page: Page): Promise<void> {
  await page.evaluate(() => {
    const store = window as Window & { __originalSetItem?: typeof Storage.prototype.setItem }
    if (store.__originalSetItem) Storage.prototype.setItem = store.__originalSetItem
  })
}

async function startFixedFirstTurnGame(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 3e-10 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play All Gems', exact: true })).toBeEnabled()
  await expect(page.locator('.hand [data-hand-card-id="crystal"]')).toHaveCount(2)
}

test('quota write failures warn in both languages without blocking play and clear after recovery', async ({ page }) => {
  test.setTimeout(60_000)
  await startFixedFirstTurnGame(page)

  const initialSaves = await readStoredSaves(page)
  expect(initialSaves).not.toBeNull()
  await expect(page.locator('.save-write-warning')).toHaveCount(0)

  await failSaveWrites(page)
  await page.locator('.hand [data-hand-card-id="crystal"]').first().click()

  const warning = page.locator('.save-write-warning')
  const exitCopy = page.locator('.exit-copy')
  await expect(warning).toBeVisible()
  await expect(warning).toContainText(QUOTA_MESSAGE.en)
  expect(await readStoredSaves(page)).toBe(initialSaves)

  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toBeVisible()
  await expect(exitCopy).toContainText(QUOTA_MESSAGE.en)
  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toHaveCount(0)

  await page.getByRole('button', { name: 'Play All Gems', exact: true }).click()
  await expect(page.locator('.played-zone-center .card').first()).toBeVisible()
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  expect(await readStoredSaves(page)).toBe(initialSaves)

  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  await expect(warning).toContainText(QUOTA_MESSAGE.zh)
  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toBeVisible()
  await expect(exitCopy).toContainText(QUOTA_MESSAGE.zh)
  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toHaveCount(0)

  await restoreSaveWrites(page)
  await page.getByRole('button', { name: '充能', exact: true }).click()
  await expect(warning).toHaveCount(0)
  await expect.poll(async () => (await readStoredSaves(page)) !== initialSaves).toBe(true)

  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toBeVisible()
  await expect(exitCopy).not.toContainText(QUOTA_MESSAGE.zh)
})
