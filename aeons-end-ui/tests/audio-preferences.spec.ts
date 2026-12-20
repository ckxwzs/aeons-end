import { expect, test, type Locator, type Page } from '@playwright/test'

const storageKey = 'aeonsEnd.audioPreferences.v1'

async function openSettings(page: Page, locale: 'en' | 'zh' = 'en'): Promise<Locator> {
  await page.goto(`/?main-menu=1&lang=${locale}`)
  await page.getByRole('button', { name: locale === 'en' ? 'Game settings' : '游戏设置', exact: true }).click()
  const panel = page.getByRole('region', { name: locale === 'en' ? 'Game settings' : '游戏设置', exact: true })
  await expect(panel).toBeVisible()
  return panel
}

async function setVolume(panel: Locator, label: string, volume: number): Promise<void> {
  const slider = panel.getByLabel(label, { exact: true })
  await slider.evaluate((element, value) => {
    const input = element as HTMLInputElement
    input.value = String(value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, volume)
}

async function readStoredPreferences(page: Page): Promise<unknown> {
  return page.evaluate(key => {
    const raw = window.localStorage.getItem(key)
    return raw === null ? null : JSON.parse(raw)
  }, storageKey)
}

test('main menu settings switch audio labels between English and Chinese', async ({ page }) => {
  const panel = await openSettings(page, 'en')

  const muteCheckbox = panel.getByRole('checkbox', { name: 'Mute sound effects', exact: true })
  await expect(muteCheckbox).toBeVisible()
  await expect(panel.getByLabel('Sound volume', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Test sound', exact: true })).toBeVisible()

  await panel.getByLabel('Language', { exact: true }).selectOption('zh')

  const zh = page.getByRole('region', { name: '游戏设置', exact: true })
  await expect(zh.getByRole('checkbox', { name: '音效静音', exact: true })).toBeVisible()
  await expect(zh.getByLabel('音效音量', { exact: true })).toBeVisible()
  await expect(zh.getByRole('button', { name: '试听音效', exact: true })).toBeVisible()
})

test('audio preferences default to unmuted volume 35 and persist across reloads', async ({ page }) => {
  const panel = await openSettings(page, 'en')

  const muteCheckbox = panel.getByRole('checkbox', { name: 'Mute sound effects', exact: true })
  const volume = panel.getByLabel('Sound volume', { exact: true })

  await expect(muteCheckbox).not.toBeChecked()
  await expect(volume).toHaveValue('35')

  await muteCheckbox.check()
  await setVolume(panel, 'Sound volume', 70)

  await expect(muteCheckbox).toBeChecked()
  await expect(volume).toHaveValue('70')
  expect(await readStoredPreferences(page)).toEqual({ muted: true, volume: 70 })

  await page.reload()
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
  const reloaded = page.getByRole('region', { name: 'Game settings', exact: true })
  await expect(reloaded).toBeVisible()
  await expect(reloaded.getByRole('checkbox', { name: 'Mute sound effects', exact: true })).toBeChecked()
  await expect(reloaded.getByLabel('Sound volume', { exact: true })).toHaveValue('70')
})

test('test sound is disabled while sound effects are muted', async ({ page }) => {
  const panel = await openSettings(page, 'en')

  const muteCheckbox = panel.getByRole('checkbox', { name: 'Mute sound effects', exact: true })
  const testSound = panel.getByRole('button', { name: 'Test sound', exact: true })

  await expect(testSound).toBeEnabled()

  await muteCheckbox.check()
  await expect(testSound).toBeDisabled()

  await muteCheckbox.uncheck()
  await expect(testSound).toBeEnabled()
})

test('zero volume disables preview and a real preview starts only after restoring volume', async ({ page }) => {
  const panel = await openSettings(page)
  const button = panel.getByRole('button', { name: 'Test sound' })
  await page.evaluate(() => {
    const original = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (when) {
      document.body.dataset.previewStarted = 'true'
      return original.call(this, when)
    }
  })
  await setVolume(panel, 'Sound volume', 0)
  await expect(button).toBeDisabled()
  await expect(page.locator('body')).not.toHaveAttribute('data-preview-started', 'true')
  await setVolume(panel, 'Sound volume', 45)
  await button.click()
  await expect(page.locator('body')).toHaveAttribute('data-preview-started', 'true')
})

test('test sound tolerates a browser without AudioContext support', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: undefined })
    Object.defineProperty(window, 'webkitAudioContext', { configurable: true, value: undefined })
  })
  const pageErrors: Error[] = []
  page.on('pageerror', error => pageErrors.push(error))

  const panel = await openSettings(page, 'en')
  const testSound = panel.getByRole('button', { name: 'Test sound', exact: true })

  await expect(testSound).toBeDisabled()
  await expect(panel.getByText('Sound is unavailable in this browser. You can still play.')).toBeVisible()
  await expect(panel.getByLabel('Language', { exact: true })).toBeEnabled()
  expect(pageErrors).toEqual([])
})
