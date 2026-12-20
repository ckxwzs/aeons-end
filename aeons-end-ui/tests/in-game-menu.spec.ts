import { expect, test, type Page } from '@playwright/test'
import { openSavedGames } from './helpers'

const SAVE_KEY = 'aeons-end-saves-v3'

test.use({ viewport: { width: 1440, height: 900 } })

async function readSaves(page: Page): Promise<any[]> {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '[]'), SAVE_KEY)
}

function activeSavedPlayer(game: any) {
  return game.players.find((player: any) => player.id === game.currentTurn) ?? game.players[0]
}

function crystalCount(cards: string[]): number {
  return cards.filter(cardId => cardId === 'crystal').length
}

async function startDeterministicGame(page: Page, useTouch = false): Promise<number> {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  const start = page.getByRole('button', { name: 'Start Game', exact: true })
  if (useTouch) await start.tap()
  else await start.click()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  const startMain = page.getByRole('button', { name: /^Start Main Phase/ })
  if (await startMain.isVisible().catch(() => false)) {
    if (useTouch) await startMain.tap()
    else await startMain.click()
  }
  await expect(page.locator('.phase')).toContainText('Main Phase')
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  const crystals = page.locator('.hand [data-hand-card-id="crystal"]')
  const initial = await crystals.count()
  expect(initial).toBeGreaterThan(0)
  return initial
}

test('main menu hides stale version and update entries while keeping saved games', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=zh')
  await expect(page.getByRole('button', { name: '开始新游戏' })).toBeVisible()
  await expect(page.getByText('最新情报')).toHaveCount(0)
  await expect(page.getByText('版本与更新')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '检查更新' })).toHaveCount(0)
  await expect(page.getByText('v0.1.0')).toHaveCount(0)
  await expect(page.locator('.main-menu__panel')).toHaveCount(0)

  await page.getByRole('button', { name: '读取存档' }).click()
  await expect(page.getByRole('heading', { name: /^游戏存档/ })).toBeVisible()
  await page.getByRole('button', { name: '← 主菜单' }).click()
  await expect(page.locator('.main-menu__panel')).toHaveCount(0)

  await page.goto('/?main-menu=1&lang=en')
  await expect(page.getByRole('button', { name: 'Start New Game' })).toBeVisible()
  await expect(page.getByText('THE LATEST DISPATCH')).toHaveCount(0)
  await expect(page.getByText('Version & Updates')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Check for Updates' })).toHaveCount(0)
  await expect(page.locator('.main-menu__panel')).toHaveCount(0)
})

test('desktop game menu sits inside the bottom-right utility toolbar', async ({ page }) => {
  await startDeterministicGame(page)
  const toolbar = page.locator('.controls-utility')
  const menuButton = toolbar.locator('[data-exit-open]')
  await expect(menuButton).toBeVisible()
  await expect(page.locator('[data-exit-open]')).toHaveCount(1)
  await expect(toolbar.locator('.destroyed-cards-button')).toBeVisible()
  await expect(toolbar.locator('.help-button')).toBeVisible()
  await expect(toolbar.locator('.ui-preferences__trigger')).toBeVisible()
  await expect(toolbar.locator('.game-theme-switcher__trigger')).toBeVisible()

  const layout = await page.evaluate(() => {
    const toolbar = document.querySelector<HTMLElement>('.controls-utility')!
    const menu = document.querySelector<HTMLElement>('[data-exit-open]')!
    const controls = toolbar.closest<HTMLElement>('.controls')!
    const box = (element: Element) => {
      const rect = element.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height }
    }
    return {
      position: getComputedStyle(menu).position,
      menu: box(menu),
      toolbar: box(toolbar),
      controls: box(controls),
      viewport: { width: window.innerWidth, height: window.innerHeight },
    }
  })
  expect(layout.position).not.toBe('fixed')
  expect(layout.menu.left).toBeGreaterThanOrEqual(layout.toolbar.left - 1)
  expect(layout.menu.right).toBeLessThanOrEqual(layout.toolbar.right + 1)
  expect(layout.menu.top).toBeGreaterThanOrEqual(layout.toolbar.top - 1)
  expect(layout.menu.bottom).toBeLessThanOrEqual(layout.toolbar.bottom + 1)
  expect(layout.menu.right).toBeLessThanOrEqual(layout.viewport.width)
  expect(layout.menu.bottom).toBeLessThanOrEqual(layout.viewport.height)
  expect(layout.toolbar.bottom).toBeLessThanOrEqual(layout.controls.bottom + 1)

  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toHaveCount(0)
  await menuButton.click()
  await expect(page.locator('.exit-overlay')).toBeVisible()
})

test('desktop 1440x900 Save Now writes the updated game after playing a crystal', async ({ page }) => {
  const initialCrystals = await startDeterministicGame(page)
  const crystals = page.locator('.hand [data-hand-card-id="crystal"]')
  await crystals.first().click()
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  await expect(crystals).toHaveCount(initialCrystals - 1)

  await expect.poll(async () => {
    const saves = await readSaves(page)
    if (saves.length !== 1) return null
    const player = activeSavedPlayer(saves[0].game)
    return {
      hand: crystalCount(player.hand),
      played: player.playedThisTurn.filter((id: string) => id === 'crystal').length,
    }
  }).toEqual({ hand: initialCrystals - 1, played: 1 })

  await page.locator('[data-exit-open]').click()
  const exit = page.locator('.exit-overlay')
  await expect(exit).toBeVisible()
  await expect(exit.locator('.exit-copy')).toContainText('saved automatically')

  await page.waitForTimeout(20)
  const before = (await readSaves(page))[0]
  await page.evaluate(key => {
    const store = window as Window & { __saveKeyWrites?: number }
    store.__saveKeyWrites = 0
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (this: Storage, name: string, value: string) {
      if (name === key) store.__saveKeyWrites = (store.__saveKeyWrites ?? 0) + 1
      return original.call(this, name, value)
    }
  }, SAVE_KEY)

  await exit.getByRole('button', { name: 'Save Now', exact: true }).click()
  await expect(exit.locator('[data-save-feedback]')).toHaveText('Game saved.')
  await expect(exit).toBeVisible()
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { __saveKeyWrites?: number }).__saveKeyWrites ?? 0)).toBeGreaterThan(0)

  const after = await readSaves(page)
  expect(after).toHaveLength(1)
  expect(after[0].updatedAt).toBeGreaterThan(before.updatedAt)
  const player = activeSavedPlayer(after[0].game)
  expect(crystalCount(player.hand)).toBe(initialCrystals - 1)
  expect(player.playedThisTurn.filter((id: string) => id === 'crystal')).toHaveLength(1)
  expect(after[0].phase).toBe('main')
})

test('desktop 1440x900 Save and Return keeps one save that resumes with one fewer crystal', async ({ page }) => {
  const initialCrystals = await startDeterministicGame(page)
  const crystals = page.locator('.hand [data-hand-card-id="crystal"]')
  await crystals.first().click()
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  await expect(crystals).toHaveCount(initialCrystals - 1)

  await page.locator('[data-exit-open]').click()
  const exit = page.locator('.exit-overlay')
  await expect(exit).toBeVisible()
  await exit.getByRole('button', { name: 'Save and Return to Main Menu', exact: true }).click()
  await expect(page.locator('.main-menu')).toBeVisible()

  const saves = await readSaves(page)
  expect(saves).toHaveLength(1)
  const savedPlayer = activeSavedPlayer(saves[0].game)
  expect(crystalCount(savedPlayer.hand)).toBe(initialCrystals - 1)

  await openSavedGames(page)
  await expect(page.locator('.main-menu__save-card')).toHaveCount(1)
  await page.locator('.main-menu__save-load').first().click()
  await expect(page.locator('.app')).toBeVisible()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  await expect(page.locator('.hand [data-hand-card-id="crystal"]')).toHaveCount(initialCrystals - 1)
})

test('desktop 1440x900 opens the menu and saves while a pending decision is active', async ({ page }) => {
  await startDeterministicGame(page)
  await page.keyboard.press('Control+d')
  await expect(page.getByText('Debug Tools', { exact: true })).toBeVisible()
  const stateField = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await stateField.inputValue())
  debugState.phase = 'main'
  debugState.selectedPlayer = debugState.game.players[0].id
  debugState.game.currentTurn = debugState.game.players[0].id
  debugState.game.currentPhase = 'main'
  debugState.game.pendingEffect = null
  debugState.game.pendingDecision = {
    id: 'menu-decision',
    kind: 'confirm_nemesis_draw',
    source: 'specific_deck',
    prompt: 'Confirm Strike draw',
    cardId: 'devastate',
  }
  await stateField.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()

  await expect(page.locator('.nemesis-reveal-overlay')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.exit-overlay')).toHaveCount(0)
  await expect(page.locator('.nemesis-reveal-overlay')).toBeVisible()

  await page.locator('[data-exit-open]').click()
  const exit = page.locator('.exit-overlay')
  await expect(exit).toBeVisible()
  await exit.getByRole('button', { name: 'Save and Return to Main Menu', exact: true }).click()
  await expect(page.locator('.main-menu')).toBeVisible()

  const saves = await readSaves(page)
  expect(saves).toHaveLength(1)
  expect(saves[0].game.pendingDecision?.id).toBe('menu-decision')
  expect(saves[0].phase).toBe('main')
})

test('tutorial exit states no saves are made and never creates one', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?main-menu=1&lang=zh')
  await page.getByRole('button', { name: '引导教学' }).click()
  await expect(page.locator('.app')).toBeVisible()
  await expect(page.locator('.tutorial-coach')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), SAVE_KEY)).toBeNull()

  await page.locator('[data-exit-open]').click()
  const exit = page.locator('.exit-overlay')
  await expect(exit).toBeVisible()
  await expect(exit.locator('.exit-copy')).toContainText('教学局不会保存')
  await expect(exit.getByRole('button', { name: '保存并返回主菜单', exact: true })).toBeVisible()
  await expect(exit.getByRole('button', { name: '立即保存', exact: true })).toBeVisible()
  await expect(exit.getByRole('button', { name: '取消', exact: true })).toBeVisible()
  await expect(exit.getByRole('button', { name: /删除/ })).toHaveCount(0)

  await exit.getByRole('button', { name: '立即保存', exact: true }).click()
  await expect(exit.locator('[data-save-feedback]')).toContainText('教学局不会保存')
  await expect(exit.locator('.exit-save-feedback--failed')).toHaveCount(0)
  await expect(exit).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), SAVE_KEY)).toBeNull()

  await exit.getByRole('button', { name: '保存并返回主菜单', exact: true }).click()
  await expect(page.locator('.main-menu')).toBeVisible()
  await expect(page.getByRole('button', { name: '开始新游戏' })).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), SAVE_KEY)).toBeNull()
})

test.describe('mobile 390x844 in-game menu', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('menu button meets the touch target and saves through touch', async ({ page }) => {
    const initialCrystals = await startDeterministicGame(page, true)
    await expect(page.locator('.mobile-nav')).toBeVisible()
    const menuButton = page.locator('.controls-utility [data-exit-open]')
    await expect(menuButton).toBeVisible()
    const box = await menuButton.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
    const viewport = page.viewportSize()!
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 0.5)
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5)
    await expect.poll(() => menuButton.evaluate(element => {
      const rect = element.getBoundingClientRect()
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return top && element.contains(top) ? 'reachable' : top?.outerHTML.slice(0, 120)
    })).toBe('reachable')

    const crystals = page.locator('.hand [data-hand-card-id="crystal"]')
    await crystals.first().tap()
    await expect(page.locator('.card-motion-shield')).toHaveCount(0)
    await expect(crystals).toHaveCount(initialCrystals - 1)

    await menuButton.tap()
    const exit = page.locator('.exit-overlay')
    await expect(exit).toBeVisible()
    await expect(exit.getByRole('button', { name: 'Save Now', exact: true })).toBeVisible()
    await exit.getByRole('button', { name: 'Save Now', exact: true }).tap()
    await expect(exit.locator('[data-save-feedback]')).toHaveText('Game saved.')
    const saves = await readSaves(page)
    expect(saves).toHaveLength(1)
    expect(crystalCount(activeSavedPlayer(saves[0].game).hand)).toBe(initialCrystals - 1)

    await exit.getByRole('button', { name: 'Cancel', exact: true }).tap()
    await expect(exit).toHaveCount(0)
    await menuButton.tap()
    await expect(page.locator('.exit-overlay')).toBeVisible()
    await page.locator('.exit-overlay')
      .getByRole('button', { name: 'Save and Return to Main Menu', exact: true }).tap()
    await expect(page.locator('.main-menu')).toBeVisible()
    expect(await readSaves(page)).toHaveLength(1)
  })
})
