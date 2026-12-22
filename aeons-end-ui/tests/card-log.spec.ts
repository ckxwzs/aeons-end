import { expect, test, type Page } from '@playwright/test'
import { createVisibleGame } from './hidden-season-helpers'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame, getPlayerCardInstanceZone, resolveEffects } from '../../aeons-end-engine/src/engine'
import type { CardEffect } from '../../aeons-end-engine/src/types'
import { selectMage, selectNemesis } from './helpers'

function occurrences(text: string, token: string): number {
  return text.split(token).length - 1
}

async function startGame(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
}

async function switchLanguage(page: Page, language: 'en' | 'zh') {
  await page.getByRole('button', { name: language === 'zh' ? 'Game settings' : '游戏设置' }).click()
  await page.getByLabel(language === 'zh' ? 'Language' : '语言', { exact: true }).selectOption(language)
  await page.getByRole('button', { name: language === 'zh' ? '游戏设置' : 'Game settings' }).click()
}

async function expandLog(page: Page) {
  const toggle = page.locator('.log-toggle')
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await expect(page.locator('.log-panel .log')).toBeVisible()
}

async function configureCrystalHand(page: Page) {
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  const game = current.game
  const player = game.players[0]
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  current.phase = 'main'
  current.selectedPlayer = player.id
  player.hand = ['crystal']
  player.handInstanceIds = undefined
  player.playedThisTurn = []
  player.playedThisTurnInstanceIds = undefined
  player.regularAetherSpent = 0
  player.conditionalAetherEarned = {}
  player.condAetherSpent = {}
  player.aetherTokens = 0
  player.charge = 0
  player.bonusAether = 0
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  await expandLog(page)
}

function decisionSave(effects: CardEffect[], id: string) {
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  player.hand = ['crystal', 'spark']
  player.deck = ['spark']
  player.deckInstanceIds = undefined
  player.handInstanceIds = undefined
  player.playedThisTurn = []
  player.playedThisTurnInstanceIds = undefined
  getPlayerCardInstanceZone(game, player.id, 'hand')
  getPlayerCardInstanceZone(game, player.id, 'played_this_turn')
  resolveEffects(game, player.id, effects)
  if (!game.pendingDecision) throw new Error(`Expected a pending decision for ${id}`)
  return { game, id, name: id, phase: 'main', selectedPlayer: player.id }
}

async function resumeDecision(page: Page, effects: CardEffect[], id: string) {
  const save = decisionSave(effects, id)
  await page.addInitScript(saved => localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved])), save)
  await page.goto('/?main-menu=1&lang=zh')
  await page.getByRole('button', { name: /读取存档/ }).click()
  await page.locator('.main-menu__save-load').click()
  await page.keyboard.press('Control+d')
  await page.getByLabel('Show Log Panel').check()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  await expandLog(page)
}

test('playing Crystal keeps one localized log entry without duplicate action text', async ({ page }) => {
  test.setTimeout(60_000)
  await startGame(page)
  await configureCrystalHand(page)

  const log = page.locator('.log-panel .log')
  await page.locator('.hand [data-hand-card-id="crystal"]').click()

  const enLine = log.locator('div').filter({ hasText: 'Played Crystal' })
  await expect(enLine).toHaveCount(1)
  const enText = await enLine.innerText()
  expect(occurrences(enText, 'Played Crystal')).toBe(1)
  expect(enText).toMatch(/gain(?:s|ed)? 1 Aether/i)
  expect(enText).not.toContain('打出水晶')

  await switchLanguage(page, 'zh')
  const zhLine = log.locator('div').filter({ hasText: '打出水晶' })
  await expect(zhLine).toHaveCount(1)
  await expect(zhLine).toContainText('获得 1 点以太')
  const zhText = await zhLine.innerText()
  expect(occurrences(zhText, '打出水晶')).toBe(1)
  expect(occurrences(zhText, '获得 1 点以太')).toBe(1)
  expect(zhText).not.toContain('Played Crystal')
  await expect(log).not.toContainText('Played Crystal')

  await switchLanguage(page, 'en')
  const restored = log.locator('div').filter({ hasText: 'Played Crystal' })
  await expect(restored).toHaveCount(1)
  const restoredText = await restored.innerText()
  expect(occurrences(restoredText, 'Played Crystal')).toBe(1)
  expect(restoredText).not.toContain('打出水晶')
})

const decisionCases: Array<{ name: string; effects: CardEffect[]; expected: string }> = [
  {
    name: 'discard',
    effects: [{ kind: 'discard_cards', source: 'hand', amount: 1 }, { kind: 'draw_cards', amount: 1, target: 'self' }],
    expected: '弃掉水晶',
  },
  {
    name: 'destroy',
    effects: [{ kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1 }],
    expected: '摧毁水晶',
  },
]

for (const { name, effects, expected } of decisionCases) {
  test(`a real ${name} decision logs Crystal in Chinese`, async ({ page }) => {
    test.setTimeout(60_000)
    await resumeDecision(page, effects, `card-log-${name}`)

    const modal = page.locator('.decision-modal')
    await expect(modal).toBeVisible()
    await expect(page.locator('.pending-board-card')).toHaveCount(2)
    await page.locator('.hand [data-hand-card-id="crystal"]').click()
    // A single required board choice resolves immediately.
    await expect(modal).toBeHidden()
    await expect(page.locator('.hand [data-hand-card-id="crystal"]')).toHaveCount(0)

    const line = page.locator('.log-panel .log div').filter({ hasText: expected })
    await expect(line).toHaveCount(1)
    await expect(line).not.toContainText('Discarded')
    await expect(line).not.toContainText('Destroyed')
    if (name === 'discard') {
      await expect(page.locator('.log-panel .log div').filter({ hasText: '简抽取 1 张牌' })).toHaveCount(1)
    }
  })
}
