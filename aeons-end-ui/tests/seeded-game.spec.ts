import { expect, test, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    const g = state.game!
    return { seed: g.seed, cursor: g.rngState, order: [...g.turnOrderDeck], deck: [...g.nemesis.deck],
      market: g.market.piles.map(pile => pile.cardId) }
  })
}

test('seeded market preview reproduces the same game and rejects invalid seeds', async ({ page }) => {
  const starts = []
  for (let n = 0; n < 2; n++) {
    await page.goto('/?lang=en')
    await selectMage(page, 1, 'jian')
    await selectMage(page, 2, 'brama')
    await selectNemesis(page, 'rageborne')
    const seed = page.getByLabel('Game seed', { exact: true })
    await seed.fill('4294967296')
    await page.getByRole('button', { name: 'Start Game', exact: true }).click()
    await expect(seed).toBeVisible()
    await seed.fill('0')
    await page.getByRole('button', { name: 'Apply seed', exact: true }).click()
    const preview = await page.evaluate(async () => [...(await import('/src/game/useGame.ts')).useGame().state.marketSlots])
    await page.getByRole('button', { name: 'Start Game', exact: true }).click()
    await expect(page.locator('.phase')).toContainText('Main Phase')
    const start = await snapshot(page)
    expect(start.seed).toBe(0)
    expect(start.market).toEqual(preview)
    starts.push(start)
  }
  expect(starts[1]).toEqual(starts[0])
})

test('undo restores the RNG cursor and repeating a round transition deals the same order', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 3e-10 })
  await page.goto('/?lang=en')
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game', exact: true }).click()
  await expect(page.locator('.phase')).toContainText('Main Phase')
  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const save = JSON.parse(await field.inputValue())
  const [a, b] = save.game.players
  save.game.turnOrderDeck = []
  save.game.turnOrderDiscard = [b.id, 'nemesis', b.id, 'nemesis', a.id, a.id]
  a.hand = []
  a.playedThisTurn = []
  await field.fill(JSON.stringify(save))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
  const before = await snapshot(page)
  async function advance() {
    await page.getByRole('button', { name: 'End Turn', exact: true }).click()
    await expect(page.locator('.turn-round')).toHaveText('Round 2')
    await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
    return snapshot(page)
  }
  const first = await advance()
  expect(first.cursor).not.toBe(before.cursor)
  await page.keyboard.press('Control+z')
  await expect.poll(() => snapshot(page)).toEqual(before)
  expect(await advance()).toEqual(first)
})
