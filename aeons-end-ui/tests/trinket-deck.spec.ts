import { test, expect } from '@playwright/test'
import { createMultiPlayerScenario, TRINKET_DECK_CARD_IDS } from '../../aeons-end-engine/src/data'
import { selectMage, selectNemesis } from './helpers'
import { createVisibleGame, injectGameState } from './hidden-season-helpers'

test('the shared Trinket deck keeps unknown copies hidden and shows known copies in its viewer', async ({ page }) => {
  const scenario = createMultiPlayerScenario(['jian', 'brama'], 'rageborne', 'standard', 7)
  const game = createVisibleGame(scenario, { includeTrinketDeck: true })
  game.currentTurn = game.players[0]!.id
  game.currentPhase = 'main'
  await page.goto('/')
  await injectGameState(page, game, { phase: 'main', selectedPlayer: game.players[0]!.id })

  const deckPile = page.getByRole('button', { name: 'Open Trinket Deck' })
  await expect(deckPile).toBeVisible()
  await expect(deckPile.locator('img')).toHaveAttribute('alt', 'Trinket deck card back')
  await expect(deckPile.locator('.player-pile-count')).toHaveText('13')

  await deckPile.click()
  await expect(page.locator('.pile-modal h3')).toContainText('Trinket Deck')
  await expect(page.locator('.pile-modal .pile-card')).toHaveCount(13)
  await expect(page.locator('.pile-modal .pile-unknown-card')).toHaveCount(13)
  await page.locator('.pile-modal').getByRole('button', { name: 'Close' }).click()

  await page.keyboard.press('Control+d')
  const stateField = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await stateField.inputValue())
  const debugGame = debugState.game
  debugGame.trinketDeck = ['clouded_trinket', 'golden_trinket']
  debugGame.trinketDeckRevealed = [true, false]
  const player = debugGame.players.find((candidate: { id: string }) => candidate.id === debugState.selectedPlayer)
  const breach = player.breaches.find((candidate: { present?: boolean }) => candidate.present !== false)
  breach.opened = true
  breach.prepSpells = ['spark']
  breach.preppedThisTurn = [false]

  await stateField.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()

  await expect(deckPile.locator('img')).toHaveAttribute('alt', 'Trinket deck card back')
  await expect(deckPile.locator('.player-pile-count')).toHaveText('2')
  const marketThirdColumn = await page.locator('.market-grid .pile').nth(2).boundingBox()
  const trinketDeckRect = await deckPile.boundingBox()
  const prepRect = await page.locator('.breach-spell-card-frame').first().boundingBox()
  expect(marketThirdColumn).not.toBeNull()
  expect(trinketDeckRect).not.toBeNull()
  expect(prepRect).not.toBeNull()
  expect(Math.abs(
    marketThirdColumn!.x + marketThirdColumn!.width / 2 - (trinketDeckRect!.x + trinketDeckRect!.width / 2),
  )).toBeLessThanOrEqual(4)
  expect(Math.abs(
    prepRect!.y + prepRect!.height / 2 - (trinketDeckRect!.y + trinketDeckRect!.height / 2),
  )).toBeLessThanOrEqual(4)

  await deckPile.click()
  await expect(page.locator('.pile-modal .pile-card')).toHaveCount(2)
  await expect(page.locator('.pile-modal .pile-card-image:not(.pile-unknown-card)')).toHaveCount(1)
  await expect(page.locator('.pile-modal .pile-unknown-card')).toHaveCount(1)
  await expect(page.locator('.pile-modal img[alt="Clouded Trinket"]')).toHaveCount(1)
  await expect(page.locator('.pile-modal img[alt="Trinket deck card back"]')).toHaveCount(1)
})

test('a normal Season 1 new game hides the Trinket deck pile and stores no Wave 9 Trinket cards or instances', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.locator('.phase').waitFor({ timeout: 15000 })
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('aeons-end-saves-v3') || '[]').length > 0, null, { timeout: 15000 })

  await expect(page.locator('.trinket-deck-pile')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open Trinket Deck' })).toHaveCount(0)

  const snapshot = await page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    const game = state.game!
    return {
      includeTrinketDeck: game.scenario.includeTrinketDeck,
      trinketDeck: game.trinketDeck ?? [],
      trinketDeckInstanceIds: game.trinketDeckInstanceIds ?? [],
      cardInstanceCardIds: Object.values(game.cardInstanceStates ?? {}).map(entry => entry.cardId),
      savedText: localStorage.getItem('aeons-end-saves-v3') ?? '',
    }
  })
  expect(snapshot.includeTrinketDeck).toBe(false)
  expect(snapshot.trinketDeck).toEqual([])
  expect(snapshot.trinketDeckInstanceIds).toEqual([])
  const trinketIds = new Set<string>(TRINKET_DECK_CARD_IDS)
  expect(snapshot.cardInstanceCardIds.some(cardId => trinketIds.has(cardId))).toBe(false)
  expect(snapshot.savedText).not.toContain('clouded_trinket')
  expect(snapshot.savedText).not.toContain('_trinket')
})
