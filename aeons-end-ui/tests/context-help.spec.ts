import { expect, test, type Page } from '@playwright/test'
import { createVisibleGame } from './hidden-season-helpers'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame, resolveEffects } from '../../aeons-end-engine/src/engine'
import type { CardEffect } from '../../aeons-end-engine/src/types'
import { selectMage, selectNemesis } from './helpers'

async function applyDebugState(page: Page, update: (state: any) => void): Promise<void> {
  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const current = JSON.parse(await field.inputValue())
  update(current)
  await field.fill(JSON.stringify(current))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
}

async function startFixedMainPhase(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/?lang=en')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tab', { name: 'Wave 1', exact: true }).first().click()
  await page.getByRole('tab', { name: 'Wave 1', exact: true }).last().click()
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game' }).click()
  for (let attempt = 0; attempt < 20; attempt++) {
    const next = page.getByRole('button', { name: /^(Continue|Resolve Card|Skip|Confirm|Attack .+|Gravehold)$/ }).first()
    if (!(await next.isVisible().catch(() => false))) break
    await next.click()
  }
  await applyDebugState(page, state => {
    const active = state.game.players[0]
    state.selectedPlayer = active.id
    state.phase = 'main'
    state.game.currentTurn = active.id
    state.game.currentPhase = 'main'
    state.game.pendingDecision = null
    state.game.pendingEffect = null
  })
  await expect(page.locator('.phase')).toContainText('Main Phase')
}

async function gameSnapshot(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    return JSON.stringify({ game: state.game, phase: state.phase, selectedPlayer: state.selectedPlayer })
  })
}

async function resumeDecision(page: Page, effects: CardEffect[]): Promise<{ id: string }> {
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  resolveEffects(game, player.id, effects)
  const pending = game.pendingDecision
  if (!pending) throw new Error('Expected a pending decision')
  const save = {
    game,
    id: 'context-help-decision',
    name: 'Decision fixture',
    phase: 'main',
    selectedPlayer: player.id,
  }
  await page.addInitScript(saved => localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved])), save)
  await page.goto('/?main-menu=1&lang=zh')
  await page.getByRole('button', { name: /读取存档/ }).click()
  await page.locator('.main-menu__save-load').click()
  return { id: pending.id }
}

test('context help describes the current main phase, keeps shortcuts, switches language, and closes without changing the game', async ({ page }) => {
  await startFixedMainPhase(page)
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  await expect(page.locator('.phase')).toContainText('主要阶段')
  const before = await gameSnapshot(page)

  await page.locator('.help-button').click()
  const help = page.locator('.context-help')
  await expect(help).toBeVisible()
  await expect(help).toContainText('主要阶段')
  await expect(help).toContainText('键盘快捷键')
  await expect(help).toContainText('ESC')
  await expect(help).toContainText('Ctrl + Z')
  await expect(help.locator('.context-help__action')).toContainText('打出')
  await page.keyboard.press('Tab')
  await expect(help.locator('.modal-close-button')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(help.locator('.context-help__nemesis summary')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(help.locator('.context-help__nemesis p')).toContainText('猛袭')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await expect(help.locator('.context-help__keywords dt')).toHaveCount(14)
  await expect(help.locator('.context-help__keywords dl')).toBeVisible()
  await expect(help.locator('.context-help__nemesis p')).toBeVisible()
  await page.keyboard.press('2')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('q')
  await expect(page.locator('.pile-modal')).toHaveCount(0)
  expect(await gameSnapshot(page)).toBe(before)

  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await expect(help).toContainText('Main Phase')
  await expect(help).toContainText('Keyboard Shortcuts')

  await page.keyboard.press('Escape')
  await expect(page.locator('.context-help')).toBeHidden()
  expect(await gameSnapshot(page)).toBe(before)
})

test('Nemesis help shows only the current opponent’s additional loss conditions', async ({ page }) => {
  await startFixedMainPhase(page)
  for (const type of ['rageborne', 'prince_of_gluttons', 'crooked_mask', 'oracle_of_filth', 'the_timeless', 'twice_dead_prophet', 'the_terror_in_brass']) {
    const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], type))
    await applyDebugState(page, current => {
      current.game = game
      current.phase = 'main'
      current.selectedPlayer = game.players[0]!.id
    })
    const before = await gameSnapshot(page)
    await page.keyboard.press('F1')
    const section = page.locator('.context-help__nemesis')
    await section.locator('summary').click()
    await expect(section.locator('p')).toHaveText(/\S/)
    await expect(section.locator('li')).toHaveCount(type === 'twice_dead_prophet' ? 3 : type === 'prince_of_gluttons' ? 2 : 1)
    if (type === 'twice_dead_prophet') {
      await expect(section).toContainText('99')
      await expect(section).toContainText('Nemesis deck runs out')
    }
    if (type === 'prince_of_gluttons') await expect(section).toContainText('every supply pile is empty')
    await page.keyboard.press('Escape')
    expect(await gameSnapshot(page)).toBe(before)
  }
})

test('F1 help includes the restored decision prompt and keeps the decision after Esc', async ({ page }) => {
  const { id } = await resumeDecision(page, [{ kind: 'gain_aether_token', amount: 3, target: 'any_player' }])
  const decisionModal = page.locator('.decision-modal')
  await expect(decisionModal).toBeVisible()
  const prompt = (await decisionModal.locator('h2').first().textContent())?.trim() ?? ''
  expect(prompt.length).toBeGreaterThan(0)

  await page.evaluate(async () => (await import('/src/game/useUiPreferences.ts')).useUiPreferences().setGuidance('beginner'))
  await expect(page.locator('.beginner-guidance__decision')).toContainText('2 名')
  await expect(page.locator('.beginner-guidance__action')).toHaveCount(0)
  await page.keyboard.press('F1')
  const help = page.locator('.context-help')
  await expect(help).toBeVisible()
  await expect(help).toContainText(prompt)
  const decisionHelp = page.locator('.context-help__decision')
  await expect(decisionHelp).toBeVisible()
  await expect(decisionHelp).toContainText('2 名')
  await expect(help.locator('.context-help__action')).toHaveCount(0)
  await expect(help.locator('.modal-close-button')).toBeInViewport()
  expect(await help.evaluate(panel => {
    const rect = panel.getBoundingClientRect()
    return panel.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
  })).toBe(true)
  await page.keyboard.press('Space')
  await expect(help).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.locator('.context-help')).toBeHidden()
  await expect(decisionModal).toBeVisible()
  await expect(decisionModal.locator('h2').first()).toHaveText(prompt)
  const remaining = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    return useGame().state.game?.pendingDecision?.id ?? null
  })
  expect(remaining).toBe(id)
})
