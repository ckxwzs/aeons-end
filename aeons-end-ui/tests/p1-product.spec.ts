import { expect, test } from '@playwright/test'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame } from '../../aeons-end-engine/src/engine'
import { selectMage, selectNemesis } from './helpers'

test('Chinese guided tutorial advances from real actions without writing saves', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?main-menu=1&lang=zh')
  await page.getByRole('button', { name: '引导教学' }).click()
  await expect(page.getByRole('heading', { name: '欢迎来到末日决战' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('aeons-end-saves-v3'))).toBeNull()

  await page.getByRole('button', { name: '下一步', exact: true }).click()
  await expect(page.getByRole('heading', { name: '回合与阶段' })).toBeVisible()
  await page.getByRole('button', { name: '下一步', exact: true }).click()
  await expect(page.getByRole('heading', { name: '打出宝石获得以太' })).toBeVisible()
  await page.getByRole('button', { name: '打出所有宝石', exact: true }).click()
  await expect(page.getByRole('heading', { name: '获得供应卡牌' })).toBeVisible({ timeout: 15000 })
  expect(await page.evaluate(() => localStorage.getItem('aeons-end-saves-v3'))).toBeNull()

  await page.getByRole('button', { name: '跳过教学', exact: true }).click()
  await expect(page.locator('.tutorial-coach')).toHaveCount(0)
  // The exit dialog's primary button is now "保存并返回主菜单"; tutorial games still write no save.
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '保存并返回主菜单', exact: true }).click()
  await expect(page.getByRole('button', { name: '开始新游戏' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('aeons-end-saves-v3'))).toBeNull()
})

test('language and motion preferences persist and normal mode releases overrides', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=zh')
  await page.getByRole('button', { name: '游戏设置' }).click()
  await page.getByLabel('动画速度', { exact: true }).selectOption('fast')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement)
    .getPropertyValue('--card-flight-duration').trim())).toBe('360ms')
  await page.getByLabel('动画速度', { exact: true }).selectOption('instant')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement)
    .getPropertyValue('--card-flight-duration').trim())).toBe('0ms')
  await page.getByText('减少装饰性动态效果', { exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true')

  await page.getByLabel('语言', { exact: true }).selectOption('en')
  await page.getByRole('button', { name: 'Game settings' }).click()
  await expect(page.getByRole('button', { name: 'Start New Game' })).toBeVisible()
  await page.goto('/?main-menu=1')
  await page.getByRole('button', { name: 'Game settings' }).click()
  await expect(page.getByLabel('Language', { exact: true })).toHaveValue('en')
  await expect(page.getByLabel('Animation speed', { exact: true })).toHaveValue('instant')
  await page.getByText('Reduce decorative motion', { exact: true }).click()
  await page.getByLabel('Animation speed', { exact: true }).selectOption('normal')
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--card-flight-duration'))).toBe('')
})

test('an open starting hand follows language changes without closing the inspector', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/?lang=en')
  await page.getByRole('button', { name: 'Choose First Mage', exact: true }).click()
  await page.locator('.mage-picker-card.selected').click()
  await page.getByRole('button', { name: 'Starting Hand', exact: true }).click()
  const title = page.locator('#setup-inspector-deck-title')
  await expect(title).toHaveText('Starting Hand')
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  await expect(title).toHaveText('起始手牌')
  await page.getByRole('button', { name: '关闭卡牌区域' }).click()
  await expect(page.getByRole('button', { name: '起始牌库' })).toBeVisible()
  await page.getByRole('button', { name: '关闭角色详情' }).click()
  await expect(page.locator('.mage-picker-card.selected')).toBeVisible()
})

test('unsupported future saves are preserved and reported', async ({ page }) => {
  const game = createGame(createTwoPlayerScenario(['jian', 'brama']))
  game.currentTurn = game.players[0]!.id
  game.currentPhase = 'main'
  const futureSave = {
    formatVersion: 99,
    id: 'future-save', name: 'Future Save', createdAt: 1, updatedAt: 1,
    game, phase: 'main', selectedPlayer: game.currentTurn,
    discardRemaining: [], undoStack: [],
  }
  await page.addInitScript(save => {
    localStorage.setItem('aeons-end-saves-v3', JSON.stringify([save]))
  }, futureSave)
  await page.goto('/?main-menu=1&lang=en')
  await expect(page.getByText('This save belongs to a newer, unsupported version and was preserved.')).toBeVisible()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('aeons-end-saves-v3') ?? '[]'))
  expect(stored).toHaveLength(1)
  expect(stored[0].formatVersion).toBe(99)
})

test('instant motion completes real card actions without locking input', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
  await page.getByRole('button', { name: 'Game settings' }).click()
  await page.getByLabel('Animation speed', { exact: true }).selectOption('instant')
  await page.getByRole('button', { name: 'Game settings' }).click()
  await page.getByRole('button', { name: 'Play All Gems', exact: true }).click()
  await expect(page.locator('.card-motion-shield')).toHaveCount(0)
  await expect(page.locator('.played-zone-center .card').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'End Turn', exact: true })).toBeVisible()
})

test('structured game logs localize existing entries after switching language', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 3e-10 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  await page.getByRole('button', { name: 'Toggle log' }).click()
  const log = page.locator('.log-panel .log')
  await expect(log).toContainText('Game started: Jian + Brama vs Rageborne (standard)')
  await expect(log).toContainText('Turn 1 — Jian begins')

  await page.getByRole('button', { name: 'Game settings' }).click()
  await page.getByLabel('Language', { exact: true }).selectOption('zh')
  await page.getByRole('button', { name: '游戏设置' }).click()
  await expect(log).toContainText('游戏开始：简＋布拉玛 对战 狂怒之裔（普通）')
  await expect(log).toContainText('第 1 回合——简开始行动')
})

test('an actual card decision keeps stable IDs and translates after language switch', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()

  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await field.inputValue())
  const player = debugState.game.players[0]
  debugState.selectedPlayer = player.id
  debugState.phase = 'main'
  debugState.game.currentTurn = player.id
  debugState.game.currentPhase = 'main'
  debugState.game.pendingDecision = null
  debugState.game.pendingEffect = null
  player.hand = ['emerald_shard']
  player.hp = 8
  player.playedThisTurn = []
  await field.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()

  await page.locator('.hand [data-hand-card-id="emerald_shard"]').click()
  await expect(page.getByRole('heading', { name: 'Choose an Emerald Shard effect' })).toBeVisible()
  await page.getByRole('button', { name: 'Gain 1 Aether', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Game settings' }).click()
  await page.getByLabel('Language', { exact: true }).selectOption('zh')
  await page.getByRole('button', { name: '游戏设置' }).click()
  await expect(page.getByRole('heading', { name: '选择一项翡翠碎片效果' })).toBeVisible()
  await expect(page.getByRole('button', { name: '获得 1 点以太', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '令任意玩家获得 1 点生命', exact: true })).toBeVisible()
})

test('both wave catalogs preserve English choices and localize serialized decisions', async ({ page }) => {
  await page.goto('/?lang=zh')
  const result = await page.evaluate(async () => {
    const { translateEngineText } = await import('/src/i18n/engine.ts')
    const { engineEn } = await import('/src/i18n/messages/engine-en.ts')
    const keys = Object.keys(engineEn).filter(key => key.startsWith('engine.wave'))
    const missing = keys.filter(key => {
      const fallback = engineEn[key]
      const translated = translateEngineText('zh', fallback, key)
      return translateEngineText('en', '', key) !== fallback || !/[\u4e00-\u9fff]/.test(translated)
    })
    return {
      missing,
      first: translateEngineText('zh', '', 'engine.wave1.unstablePrism.gainAether'),
      ninth: translateEngineText('zh', '', 'engine.wave9.iceDustedJewel.aetherAndPulse'),
      legacy: translateEngineText('zh', 'Legacy choice'),
      unknown: translateEngineText('zh', 'Future choice', 'engine.future.unknown'),
    }
  })
  expect(result).toEqual({ missing: [], first: '获得 2 点以太', ninth: '获得 2 点以太和 1 个脉冲标记',
    legacy: 'Legacy choice', unknown: 'Future choice' })
})
