import { expect, test, type Page } from '@playwright/test'
import { createMultiPlayerScenario, getCard } from '../../aeons-end-engine/src/data'
import { createGame } from '../../aeons-end-engine/src/engine'
import { displayName, openSavedGames, selectMage, selectNemesis, setNemesisDifficulty } from './helpers'

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { Math.random = () => 0 }) })
async function selectMages(page: Page, count: number): Promise<string[]> {
  const result: string[] = []
  for (let i = 1; i <= count; i++) {
    const slot = page.locator(`#player${i}-mage-select`)
    const name = await slot.innerText()
    const type = name.trim().toLowerCase().replaceAll(' ', '_')
    result.push(type)
  }
  return result
}

function playerFirstSeed(mages: string[]): number {
  for (let seed = 1; seed <= 100_000; seed++) {
    const game = createGame(createMultiPlayerScenario(mages, 'rageborne', 'standard', seed))
    const first = game.turnOrderDeck[0]
    if (game.players.some(player => player.id === first)) return seed
  }
  throw new Error(`Could not find a player-first seed for ${mages.join(', ')}`)
}

async function applySeed(page: Page, seed: number): Promise<void> {
  const input = page.getByLabel('Game seed', { exact: true })
  await input.fill(String(seed))
  await page.getByRole('button', { name: 'Apply seed', exact: true }).click()
  await expect(input).toHaveValue(String(seed))
}

async function startGame(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
}

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    const g = state.game!
    return {
      seed: g.seed,
      scenarioPlayerCount: g.scenario.playerCount,
      players: g.players.map(player => ({ id: player.id, mageType: player.mageType })),
      nemesisType: g.nemesis.definitionId || g.nemesis.type,
      nemesisDeck: [...g.nemesis.deck],
      nemesisDiscardSize: g.nemesis.discard.length,
      nemesisPlayAreaSize: g.nemesis.playArea.length,
      turnOrderDeck: [...g.turnOrderDeck],
      turnOrderDiscard: [...g.turnOrderDiscard],
      turnOrderTotal: g.turnOrderDeck.length + g.turnOrderDiscard.length,
      currentTurn: g.currentTurn,
      round: g.round,
    }
  })
}

test('Player count defaults to 2', async ({ page }) => {
  await page.goto('/?lang=en')
  const countSelect = page.getByLabel(/Player count/i)
  await expect(countSelect).toBeVisible()
  await expect(countSelect).toHaveValue('2')
})

for (const count of [1, 3, 4] as const) {
  test(`Player count ${count} starts the matching party and restores from a save`, async ({ page }) => {
    await page.goto('/?lang=en')
    const countSelect = page.getByLabel(/Player count/i)
    await countSelect.selectOption(String(count))
    await expect(countSelect).toHaveValue(String(count))
    await selectNemesis(page, 'rageborne')
    const mages = await selectMages(page, count)
    const seed = playerFirstSeed(mages)
    await applySeed(page, seed)
    await startGame(page)

    const expected = createGame(createMultiPlayerScenario(mages, 'rageborne', 'standard', seed))
    const firstTurn = expected.turnOrderDeck[0]!
    const state = await snapshot(page)
    expect(state.seed).toBe(seed)
    expect(state.scenarioPlayerCount).toBe(count)
    expect(state.players).toHaveLength(count)
    expect(new Set(state.players.map(player => player.id)).size).toBe(count)
    expect(state.players.map(player => player.mageType)).toEqual(mages)
    expect(state.players).toEqual(expected.players.map(player => ({ id: player.id, mageType: player.mageType })))
    expect(state.nemesisType).toBe('rageborne')
    expect(state.nemesisDeck).toEqual(expected.nemesis.deck)
    expect(state.nemesisDeck).toHaveLength(count === 1 ? 20 : count === 3 ? 27 : 31)
    expect(state.nemesisDiscardSize + state.nemesisPlayAreaSize).toBe(0)
    expect(state.turnOrderDeck).toEqual(expected.turnOrderDeck.slice(1))
    expect(state.turnOrderDiscard).toEqual([firstTurn])
    expect(state.turnOrderTotal).toBe(count === 1 ? 5 : 6)
    expect(state.players.some(player => player.id === state.currentTurn)).toBe(true)

    const turnCards = [...state.turnOrderDeck, ...state.turnOrderDiscard]
    const playerIds = state.players.map(player => player.id)
    const expectedTurnCards = count === 1
      ? [...playerIds, ...playerIds, ...playerIds, 'nemesis', 'nemesis']
      : count === 3
        ? [...playerIds, 'wild', 'nemesis', 'nemesis']
        : [...playerIds, 'nemesis', 'nemesis']
    expect([...turnCards].sort()).toEqual([...expectedTurnCards].sort())

    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'Exit Game?' })).toBeVisible()
    await page.getByRole('button', { name: 'Return to Main Menu' }).click()
    await openSavedGames(page)
    await expect(page.getByRole('heading', { name: /Saved Games\s+1/ })).toBeVisible()
    await page.locator('.main-menu__save-load').first().click()
    await expect(page.locator('.phase')).toContainText('Main Phase')
    const restored = await snapshot(page)
    expect(restored).toEqual(state)
  })
}

test('Pass and play two-player game shows the handoff overlay and hands off', async ({ page }) => {
  await page.goto('/?lang=en')
  await expect(page.getByLabel(/Player count/i)).toHaveValue('2')
  await selectNemesis(page, 'rageborne')
  const mages = await selectMages(page, 2)
  const passAndPlay = page.getByRole('checkbox', { name: /Pass and play/i })
  await expect(passAndPlay).toBeVisible()
  await passAndPlay.check()
  await expect(passAndPlay).toBeChecked()
  const seed = playerFirstSeed(mages)
  await applySeed(page, seed)
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()

  const overlay = page.locator('.handoff-overlay')
  await expect(overlay).toBeVisible()
  const state = await snapshot(page)
  expect(state.seed).toBe(seed)
  expect(state.players).toHaveLength(2)
  expect(state.players.some(player => player.id === state.currentTurn)).toBe(true)
  const button = overlay.locator('button')
  await expect(button.first()).toBeVisible()
  await button.first().click()
  await expect(overlay).toBeHidden()
  await expect(page.locator('.phase')).toContainText('Main Phase')
})

test('Wild starts only the selected Mage turn after restoring the unanswered choice', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.getByLabel('Player count', { exact: true }).selectOption('3')
  await selectNemesis(page, 'rageborne')
  const mages = await selectMages(page, 3)
  let seed = 0
  while (seed < 100 && createGame(createMultiPlayerScenario(mages, 'rageborne', 'standard', seed)).turnOrderDeck[0] !== 'wild') seed++
  expect(seed).toBeLessThan(100)
  await applySeed(page, seed)
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  const prompt = page.getByRole('heading', { name: 'Choose a Mage for the Wild turn' })
  await expect(prompt).toBeVisible()
  await page.goto('/?main-menu=1&lang=en')
  await openSavedGames(page)
  await page.locator('.main-menu__save-load').first().click()
  await expect(prompt).toBeVisible()
  const choices = page.locator('.decision-modal .decision-options button')
  await expect(choices).toHaveCount(3)
  await choices.nth(2).click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  const result = await snapshot(page)
  expect(result.currentTurn).toBe(result.players[2]!.id)
  expect(result.turnOrderDiscard).toEqual(['wild'])
  expect(result.turnOrderDeck).toHaveLength(5)
})

test('four seats support extra Mage selection and view switching without changing the active turn', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/?lang=en')
  await page.getByLabel('Player count', { exact: true }).selectOption('4')
  await selectNemesis(page, 'rageborne')
  const before = await selectMages(page, 4)
  const replacement = ['mist', 'lash', 'jian', 'brama', 'xaxos'].find(type => !before.includes(type))!
  await expect(page.getByRole('tablist', { name: 'Mage Wave Tabs — Third Player', exact: true })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Mage Wave Tabs — Fourth Player', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose Third Mage', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose Fourth Mage', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Randomize Third Mage', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Randomize Fourth Mage', exact: true })).toBeVisible()

  await selectMage(page, 3, replacement)
  await expect(page.locator('#player3-mage-select')).toHaveText(displayName(replacement))
  await page.getByRole('button', { name: 'Choose Fourth Mage', exact: true }).click()
  const fourthDialog = page.getByRole('dialog', { name: 'Choose Player 4 Mage', exact: true })
  await expect(fourthDialog).toBeVisible()
  await fourthDialog.getByRole('tab', { name: 'Wave 1', exact: true }).click()
  await expect(fourthDialog.getByRole('button', { name: `Choose ${displayName(replacement)} Mage`, exact: true })).toBeDisabled()
  await fourthDialog.getByRole('button', { name: 'Close Mage picker', exact: true }).click()
  await selectMage(page, 4, before[2]!)
  const party = await selectMages(page, 4)
  await applySeed(page, playerFirstSeed(party))
  await startGame(page)
  const state = await snapshot(page)
  const buttons = page.locator('[data-player-control-id]')
  await expect(buttons).toHaveCount(4)
  await buttons.nth(2).click()
  const view = () => page.evaluate(async () => (await import('/src/game/useGame.ts')).useGame().state.selectedPlayer)
  await expect.poll(view).toBe(state.players[2]!.id)
  await page.keyboard.press('4')
  await expect.poll(view).toBe(state.players[3]!.id)
  expect((await snapshot(page)).currentTurn).toBe(state.currentTurn)
})

for (const [count, seed] of [[1, 32], [2, 111], [3, 34], [4, 143]] as const) {
  test(`${count} Mage(s): cross a Nemesis turn and resume at the right seat`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/?lang=en')
    await page.getByLabel('Player count', { exact: true }).selectOption(String(count))
    await selectNemesis(page, 'rageborne')
    if (count > 1) await page.getByRole('checkbox', { name: 'Pass and play' }).check()
    await applySeed(page, seed)
    await page.getByRole('button', { name: 'Start Game', exact: true }).click()
    const handoff = page.locator('dialog.handoff-overlay')
    if (count > 1) await handoff.getByRole('button', { name: 'Ready' }).click()
    await expect(handoff).toBeHidden()
    const initial = await snapshot(page)
    const first = initial.players[0]!.id
    const last = initial.players[count - 1]!.id
    expect(initial.currentTurn).toBe(first)
    expect(initial.turnOrderDeck.slice(0, 2)).toEqual(['nemesis', last])
    const end = page.getByRole('button', { name: 'End Turn', exact: true })
    await end.click()
    await expect(page.locator('.end-turn-warning')).toBeVisible()
    await end.click()
    const reveal = page.locator('.nemesis-draw-reveal-screen')
    await expect(reveal).toBeVisible({ timeout: 10000 })
    await expect(handoff).toBeHidden()
    expect((await snapshot(page)).currentTurn).toBe('nemesis')
    await reveal.click({ position: { x: 12, y: 12 } })
    await expect.poll(async () => (await snapshot(page)).currentTurn).toBe(last)
    if (count > 1) {
      await expect(handoff).toBeVisible()
      await expect(handoff).toContainText('Pass to')
      const before = await snapshot(page)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Control+z')
      await page.keyboard.press('1')
      await expect(handoff).toBeVisible()
      expect(await snapshot(page)).toEqual(before)
      await handoff.getByRole('button', { name: 'Ready' }).click()
    }
    await expect(handoff).toBeHidden()
    await expect(page.locator('.phase')).toContainText('Main Phase')
    expect((await snapshot(page)).turnOrderDiscard).toEqual([first, 'nemesis', last])
    const { replayTo } = await import('../../aeons-end-engine/src/engine/replay')
    const { stateDigest } = await import('../../aeons-end-engine/src/engine/state-digest')
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('aeons-end-saves-v3')!)[0])
    expect(saved.game.currentTurn).toBe(last)
    const replayed = replayTo(saved.replay)
    expect(JSON.parse(JSON.stringify(replayed))).toEqual(saved.game)
    expect(stateDigest(replayed)).toBe(stateDigest(saved.game))
    expect(await page.evaluate(async () => (await import('/src/game/useGame.ts')).useGame().state.selectedPlayer)).toBe(last)
  })
}

async function startAndReadLife(page: Page) {
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect.poll(async () => page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    return state.game?.nemesis.difficulty ?? null
  })).not.toBeNull()
  return page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    const g = state.game!
    return {
      difficulty: g.nemesis.difficulty,
      players: g.players.map(player => ({
        hp: player.hp,
        maxHp: player.maxHp,
        bottomCard: player.deck[player.deck.length - 1] ?? '',
      })),
      gravehold: g.gravehold.hp,
      nemesisHp: g.nemesis.hp,
      corruptionDeck: g.nemesis.corruptionDeck?.length ?? null,
    }
  })
}

test('Setup difficulty offers the four rulebook levels in English and Chinese', async ({ page }) => {
  await page.goto('/?lang=en')
  const select = page.getByRole('combobox', { name: 'Nemesis Difficulty', exact: true })
  await expect(select.locator('option')).toHaveText(['Beginner', 'Standard', 'Expert', 'Extinction'])
  await expect(select).toHaveValue('standard')
  for (const value of ['beginner', 'increased', 'extinction', 'standard'] as const) {
    await setNemesisDifficulty(page, value)
  }
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  const zhSelect = page.getByRole('combobox', { name: '天罚难度', exact: true })
  await expect(zhSelect.locator('option')).toHaveText(['初学者', '普通', '专家', '灭绝'])
  await expect(zhSelect).toHaveValue('standard')
})

test('Beginner difficulty starts with rulebook life bonuses', async ({ page }) => {
  await page.goto('/?lang=en')
  await selectNemesis(page, 'rageborne')
  await setNemesisDifficulty(page, 'beginner')
  const game = await startAndReadLife(page)
  expect(game.difficulty).toBe('beginner')
  expect(game.players.map(player => [player.hp, player.maxHp])).toEqual([[12, 12], [12, 12]])
  expect(game.gravehold).toBe(35)
  expect(game.nemesisHp).toBe(60)
})

test('Extinction difficulty lowers life and uses increased-difficulty rules', async ({ page }) => {
  await page.goto('/?lang=en')
  await page.getByRole('button', { name: 'Choose Nemesis', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Choose Nemesis', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('tab', { name: 'Wave 9', exact: true }).click()
  await picker.getByRole('button', { name: 'Choose Crooked Mask Nemesis', exact: true }).click()
  await picker.getByRole('button', { name: 'Close Nemesis picker', exact: true }).click()
  await setNemesisDifficulty(page, 'extinction')
  const game = await startAndReadLife(page)
  expect(game.difficulty).toBe('extinction')
  expect(game.players.map(player => [player.hp, player.maxHp])).toEqual([[8, 8], [8, 8]])
  expect(game.gravehold).toBe(25)
  expect(game.nemesisHp).toBe(80)
  expect(game.corruptionDeck).toBe(9)
  for (const player of game.players) {
    expect(getCard(player.bottomCard).type).toBe('corruption')
  }
})
