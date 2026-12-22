import { expect, test, type Locator, type Page } from '@playwright/test'

async function expectTapTarget(page: Page, locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded()
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  const viewport = page.viewportSize()!
  expect(box!.x).toBeGreaterThanOrEqual(-0.5)
  expect(box!.y).toBeGreaterThanOrEqual(-0.5)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 0.5)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5)
  await expect.poll(() => locator.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return top && element.contains(top) ? 'reachable' : top?.outerHTML.slice(0, 180)
  })).toBe('reachable')
}

async function expectBottomNav(page: Page): Promise<Locator> {
  const nav = page.locator('.mobile-nav')
  await expect(nav).toBeVisible()
  const viewport = page.viewportSize()!
  const box = await nav.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.y + box!.height).toBeGreaterThanOrEqual(viewport.height - 1)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5)
  const buttons = nav.locator('button')
  await expect(buttons).toHaveCount(5)
  for (let index = 0; index < 5; index++) {
    await expectTapTarget(page, buttons.nth(index))
  }
  return nav
}

async function expectEndTurnInBottomBar(page: Page): Promise<Locator> {
  const endTurn = page.getByRole('button', { name: 'End Turn', exact: true })
  await expect(endTurn).toBeEnabled()
  await expectTapTarget(page, endTurn)
  const buttonBox = (await endTurn.boundingBox())!
  const navBox = (await page.locator('.mobile-nav').boundingBox())!
  expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(navBox.y + 0.5)
  return endTurn
}

async function readTurnState(page: Page) {
  return page.evaluate(async () => {
    const { state } = (await import('/src/game/useGame.ts')).useGame()
    const game = state.game!
    return {
      currentTurn: game.currentTurn,
      selectedPlayer: state.selectedPlayer,
      playerIds: game.players.map(player => player.id),
    }
  })
}

test.describe('390×844 touch pass-and-play handoff', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('ending a turn through the Nemesis draw reveal hands off to the next Mage on the same screen', async ({ page }) => {
    await page.addInitScript(() => { Math.random = () => 0 })
    await page.goto('/?lang=en')
    await expect(page.getByLabel(/Player count/i)).toHaveValue('2')

    const nextMageName = (await page.locator('#player1-mage-select').innerText()).trim()
    const firstMageName = (await page.locator('#player2-mage-select').innerText()).trim()
    const passAndPlay = page.getByRole('checkbox', { name: /Pass and play/i })
    await expectTapTarget(page, passAndPlay)
    await passAndPlay.tap()
    await expect(passAndPlay).toBeChecked()

    const seedInput = page.getByLabel('Game seed', { exact: true })
    await seedInput.fill('298')
    const applySeed = page.getByRole('button', { name: 'Apply seed', exact: true })
    await expectTapTarget(page, applySeed)
    await applySeed.tap()
    await expect(seedInput).toHaveValue('298')

    const startGame = page.getByRole('button', { name: 'Start Game', exact: true })
    await expectTapTarget(page, startGame)
    await startGame.tap()

    const handoff = page.locator('dialog.handoff-overlay')
    await expect(handoff).toBeVisible()
    await expect(handoff.getByRole('heading')).toHaveText(/^Pass to /)
    const initialReady = handoff.getByRole('button', { name: 'Ready', exact: true })
    await expectTapTarget(page, initialReady)
    await initialReady.tap()
    await expect(handoff).toBeHidden()
    await expect(page.locator('.phase')).toContainText('Main Phase')
    await expect(page.locator('.turn-transition-shield')).toHaveCount(0)

    const initial = await readTurnState(page)
    expect(initial.playerIds).toHaveLength(2)
    expect(initial.currentTurn).toBe(initial.playerIds[1])
    expect(initial.selectedPlayer).toBe(initial.playerIds[1])
    const nextPlayerId = initial.playerIds[0]!

    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'player')
    const nav = await expectBottomNav(page)
    const endTurn = await expectEndTurnInBottomBar(page)
    await endTurn.tap()
    await expect(page.locator('.end-turn-warning')).toBeVisible()
    const confirmEndTurn = await expectEndTurnInBottomBar(page)
    await confirmEndTurn.tap()

    const reveal = page.locator('.nemesis-draw-reveal-screen')
    await expect(reveal).toBeVisible({ timeout: 10000 })
    await expect(handoff).toBeHidden()
    await expect.poll(() => page.evaluate(async () => {
      const { state } = (await import('/src/game/useGame.ts')).useGame()
      return state.nemesisDrawRevealAnimating
    })).toBe(false)
    await expect(page.locator('.card-motion-shield')).toHaveCount(0)
    const revealedCard = reveal.locator('.nemesis-reveal-card')
    await expectTapTarget(page, revealedCard)
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'nemesis')
    await revealedCard.tap()

    // Seed 298 draws the second Mage again after the Nemesis, then the first Mage.
    await expect(handoff.getByRole('heading')).toHaveText(`Pass to ${firstMageName}`)
    await initialReady.tap()
    await expect(handoff).toBeHidden()
    await expect(page.locator('.turn-transition-shield')).toHaveCount(0)
    expect((await readTurnState(page)).currentTurn).toBe(initial.playerIds[1])
    await (await expectEndTurnInBottomBar(page)).tap()
    await expect(page.locator('.end-turn-warning')).toBeVisible()
    await (await expectEndTurnInBottomBar(page)).tap()

    await expect.poll(async () => (await readTurnState(page)).currentTurn).toBe(nextPlayerId)
    await expect(handoff).toBeVisible()
    await expect(handoff.getByRole('heading')).toHaveText(`Pass to ${nextMageName}`)
    const ready = handoff.getByRole('button', { name: 'Ready', exact: true })
    await expectTapTarget(page, ready)
    await ready.tap()

    await expect(handoff).toBeHidden()
    await expect(page.locator('.phase')).toContainText('Main Phase')
    await expect.poll(async () => (await readTurnState(page)).selectedPlayer).toBe(nextPlayerId)
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'player')
    const resumedNav = await expectBottomNav(page)
    await resumedNav.locator('button[data-pane="player"]').tap()
    await expect(page.locator('.app')).toHaveAttribute('data-mobile-pane', 'player')
    await expectEndTurnInBottomBar(page)
  })
})
