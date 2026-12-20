import { expect, test, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

async function startNormalGame(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  for (let attempt = 0; attempt < 20; attempt++) {
    const next = page.getByRole('button', { name: /^(Continue|Resolve Card|Skip|Confirm|Attack .+|Gravehold)$/ }).first()
    if (!(await next.isVisible().catch(() => false))) break
    await next.click()
  }
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  await expect(page.locator('.phase')).toContainText(/Casting Phase|Main Phase/)
  const startMain = page.getByRole('button', { name: /^Start Main Phase/ })
  if (await startMain.isVisible().catch(() => false)) await startMain.click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
}

async function selectInGameGuidance(page: Page, value: 'beginner' | 'standard' | 'compact'): Promise<void> {
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
  await page.getByLabel('Game guidance', { exact: true }).selectOption(value)
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
}

async function gameSnapshot(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    return JSON.stringify({ game: state.game, phase: state.phase, selectedPlayer: state.selectedPlayer })
  })
}

test('main menu guidance mode persists as a direct string across reload and language switch and rejects invalid values', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=zh')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await page.getByRole('button', { name: '游戏设置', exact: true }).click()
  const select = page.getByLabel('辅助模式', { exact: true })
  await expect(select).toHaveValue('standard')
  expect(await select.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)))
    .toEqual(['beginner', 'standard', 'compact'])
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.guidance.v1'))).toBeNull()

  await select.selectOption('beginner')
  await expect(select).toHaveValue('beginner')
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.guidance.v1'))).toBe('beginner')

  await page.reload()
  await page.getByRole('button', { name: '游戏设置', exact: true }).click()
  await expect(page.getByLabel('辅助模式', { exact: true })).toHaveValue('beginner')
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.guidance.v1'))).toBe('beginner')

  await page.getByLabel('语言', { exact: true }).selectOption('en')
  await expect(page.getByLabel('Game guidance', { exact: true })).toHaveValue('beginner')
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.guidance.v1'))).toBe('beginner')

  await page.goto('/?main-menu=1')
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
  await expect(page.getByLabel('Game guidance', { exact: true })).toHaveValue('beginner')
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.guidance.v1'))).toBe('beginner')

  await page.getByLabel('Game guidance', { exact: true }).selectOption('compact')
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.guidance.v1'))).toBe('compact')

  await page.reload()
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
  await expect(page.getByLabel('Game guidance', { exact: true })).toHaveValue('compact')

  for (const invalid of ['unsupported', JSON.stringify('beginner')]) {
    await page.evaluate(value => localStorage.setItem('aeonsEnd.guidance.v1', value), invalid)
    await page.reload()
    await page.getByRole('button', { name: 'Game settings', exact: true }).click()
    await expect(page.getByLabel('Game guidance', { exact: true })).toHaveValue('standard')
  }
})

test('blocked preference writes keep guidance usable for this session', async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'aeonsEnd.guidance.v1') throw new DOMException('Blocked', 'SecurityError')
      return write.call(this, key, value)
    }
  })
  await page.goto('/?main-menu=1&lang=en')
  await selectInGameGuidance(page, 'beginner')
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
  await expect(page.getByLabel('Game guidance', { exact: true })).toHaveValue('beginner')
  expect(await page.evaluate(() => localStorage.getItem('aeonsEnd.guidance.v1'))).toBeNull()
})

test('in a normal game beginner shows .beginner-guidance, compact hides it, and F1 still opens help without changing game state', async ({ page }) => {
  await startNormalGame(page)
  const before = await gameSnapshot(page)

  await selectInGameGuidance(page, 'beginner')
  await expect(page.locator('.beginner-guidance')).toBeVisible()
  await expect(page.locator('.beginner-guidance__action')).toContainText('Play')
  await page.setViewportSize({ width: 1366, height: 768 })
  await expect(page.locator('.beginner-guidance')).toBeInViewport()
  await expect(page.getByRole('button', { name: 'End Turn', exact: true })).toBeInViewport()
  await page.keyboard.press('F1')
  await expect(page.locator('.context-help')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await gameSnapshot(page)).toBe(before)

  await selectInGameGuidance(page, 'compact')
  await expect(page.locator('.beginner-guidance')).toBeHidden()
  expect(await gameSnapshot(page)).toBe(before)

  await page.keyboard.press('F1')
  await expect(page.locator('.context-help')).toBeVisible()
  expect(await gameSnapshot(page)).toBe(before)

  await page.keyboard.press('Escape')
  await expect(page.locator('.context-help')).toBeHidden()
  expect(await gameSnapshot(page)).toBe(before)
})
