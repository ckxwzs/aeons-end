import { expect, test, type Page } from '@playwright/test'
import { createVisibleGame } from './hidden-season-helpers'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { createGame, resolveEffects } from '../../aeons-end-engine/src/engine'

const TOKEN_ROW = '.turn-order-token-row .turn-order-token-choice'

async function tokenOrder(page: Page): Promise<string[]> {
  return page.locator(TOKEN_ROW).evaluateAll(items =>
    items.map(item => item.getAttribute('data-sort-key') ?? ''))
}

async function tokenLabel(page: Page, key: string): Promise<string> {
  return await page.locator(`${TOKEN_ROW}[data-sort-key="${key}"]`).getAttribute('aria-label') ?? ''
}

async function loadReorderFixture(page: Page): Promise<Record<string, string>> {
  const game = createVisibleGame(createTwoPlayerScenario(['jian', 'brama'], 'rageborne'))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  resolveEffects(game, player.id, [{ kind: 'reveal_turn_order_deck' }])
  const decision = game.pendingDecision
  if (decision?.kind !== 'reorder_turn_order') throw new Error('Expected reorder_turn_order decision')
  const cardIdsByKey = Object.fromEntries(decision.cards.map(card => [String(card.index), card.cardId]))
  await page.addInitScript(save => localStorage.setItem('aeons-end-saves-v3', JSON.stringify([save])),
    { game, id: 'touch-reorder', name: 'Touch reorder fixture', phase: 'main', selectedPlayer: player.id })
  await page.goto('/?main-menu=1&lang=en')
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await page.locator('.main-menu__save-load').click()
  await expect(page.locator(TOKEN_ROW)).toHaveCount(6)
  return cardIdsByKey
}

function reorderControls(page: Page) {
  const root = page.locator('.touch-reorder-controls')
  return {
    root,
    earlier: root.locator('.touch-reorder-step').nth(0),
    later: root.locator('.touch-reorder-step').nth(1),
  }
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 360, height: 800 }])
test.describe(`touch turn-order reorder controls ${viewport.width}px`, () => {
  test.use({ hasTouch: true, viewport })

  test('moves the selected token earlier and later without dragging', async ({ page }) => {
    await loadReorderFixture(page)
    const initial = await tokenOrder(page)
    const [first, second, selected, fourth, fifth, last] = initial
    expect(selected).toBeTruthy()
    await expect(page.locator('.touch-reorder-controls')).toHaveCount(0)

    await page.locator(`${TOKEN_ROW}[data-sort-key="${selected}"]`).tap()
    const { root, earlier, later } = reorderControls(page)
    const label = await tokenLabel(page, selected!)
    await expect(root).toBeVisible()
    await expect(root.locator('.touch-reorder-name')).toHaveText(label)
    await expect(earlier).toBeEnabled()
    await expect(later).toBeEnabled()
    await expect(earlier).toHaveAttribute('aria-label', `Move ${label} earlier`)
    await expect(later).toHaveAttribute('aria-label', `Move ${label} later`)

    await earlier.tap()
    await expect.poll(() => tokenOrder(page)).toEqual([first!, selected!, second!, fourth!, fifth!, last!])
    await expect(page.locator(`${TOKEN_ROW}[data-sort-key="${selected}"]`)).toHaveAttribute('aria-pressed', 'true')

    await later.tap()
    await expect.poll(() => tokenOrder(page)).toEqual(initial)
    await expect(page.locator(`${TOKEN_ROW}[data-sort-key="${selected}"]`)).toHaveAttribute('aria-pressed', 'true')
  })

  test('disables moving earlier at the first position and later at the last position', async ({ page }) => {
    await loadReorderFixture(page)
    const initial = await tokenOrder(page)
    const firstKey = initial[0]!
    const lastKey = initial[initial.length - 1]!

    await page.locator(`${TOKEN_ROW}[data-sort-key="${firstKey}"]`).tap()
    const { earlier, later } = reorderControls(page)
    await expect(earlier).toBeDisabled()
    await expect(later).toBeEnabled()
    await earlier.evaluate(button => (button as HTMLButtonElement).click())
    await expect.poll(() => tokenOrder(page)).toEqual(initial)

    await page.locator(`${TOKEN_ROW}[data-sort-key="${lastKey}"]`).tap()
    await expect(earlier).toBeEnabled()
    await expect(later).toBeDisabled()
    await later.evaluate(button => (button as HTMLButtonElement).click())
    await expect.poll(() => tokenOrder(page)).toEqual(initial)
  })

  test('applies the button-arranged order to the turn-order deck after confirming', async ({ page }) => {
    const cardIdsByKey = await loadReorderFixture(page)
    const initial = await tokenOrder(page)
    const selected = initial[4]!
    const movedLater = initial[1]!

    await page.locator(`${TOKEN_ROW}[data-sort-key="${selected}"]`).tap()
    await reorderControls(page).earlier.tap()
    await page.locator(`${TOKEN_ROW}[data-sort-key="${movedLater}"]`).tap()
    await reorderControls(page).later.tap()

    const arranged = await tokenOrder(page)
    expect(arranged).not.toEqual(initial)
    const expectedDeck = arranged.map(key => cardIdsByKey[key]!)

    const confirm = page.locator('.turn-order-decision-footer .btn.primary')
    await expect(confirm).toBeEnabled()
    await confirm.tap()

    await expect(page.locator('.turn-order-token-row')).toHaveCount(0)
    await expect.poll(() => page.evaluate(async () => {
      const { useGame } = await import('/src/game/useGame.ts')
      const game = useGame().state.game
      return {
        pending: game?.pendingDecision?.kind ?? null,
        deck: game?.turnOrderDeck ? [...game.turnOrderDeck] : [],
      }
    }), { timeout: 10_000 }).toEqual({ pending: null, deck: expectedDeck })
  })
})
