import { expect, test, type Page } from '@playwright/test'
import { selectMage } from './helpers'

async function startJianGame(page: Page): Promise<void> {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tab', { name: 'Wave 1', exact: true }).first().click()
  await page.getByRole('tab', { name: 'Wave 1', exact: true }).last().click()
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await page.getByRole('button', { name: 'Start Game' }).click()
  for (let attempt = 0; attempt < 20; attempt++) {
    const next = page.getByRole('button', { name: /^(Continue|Resolve Card|Skip|Confirm|Attack .+|Gravehold)$/ }).first()
    if (!(await next.isVisible().catch(() => false))) return
    await next.click()
  }
}

async function applyDebugState(page: Page, update: (state: any) => void): Promise<void> {
  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const state = JSON.parse(await field.inputValue())
  update(state)
  await field.fill(JSON.stringify(state))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()
}


test('Recall closes the discard viewer before a follow-up spell decision', async ({ page }) => {
  await startJianGame(page)
  await applyDebugState(page, state => {
    const player = state.game.players[0]
    state.selectedPlayer = player.id
    state.phase = 'main'
    state.game.currentTurn = player.id
    state.game.currentPhase = 'main'
    state.game.pendingDecision = null
    state.game.pendingEffect = null
    player.hand = ['crystal']
    player.deck = ['crystal']
    player.discard = ['eternitys_echo']
    player.turnEffects.usedRecallEffects = {}
    const breach = player.breaches[0]
    breach.opened = true
    breach.prepSpells = ['spark']
    breach.preppedThisTurn = [false]
    breach.preppedSpellFaceDown = [false]
  })

  const boardRecallCard = page.locator('.player-discard-pile .player-discard-top-card')
  await expect(boardRecallCard).toHaveClass(/game-highlight--recall/)
  await expect.poll(() => boardRecallCard.evaluate(element => getComputedStyle(element, '::after').borderTopColor))
    .toBe('rgb(131, 189, 255)')

  await page.locator('.player-discard-pile').click()
  const recallHint = page.locator('.recall-pile-hint')
  await expect(recallHint).toHaveText('Click a blue highlighted card to activate its Recall effect.')
  await expect.poll(() => recallHint.evaluate(element => getComputedStyle(element).color)).toBe('rgb(131, 189, 255)')
  const modalRecallCard = page.locator('.pile-modal .pile-card.recall-card-action')
  await expect(modalRecallCard).toHaveClass(/game-highlight--recall/)
  await expect.poll(() => modalRecallCard.evaluate(element => getComputedStyle(element, '::after').borderTopColor))
    .toBe('rgb(131, 189, 255)')
  await modalRecallCard.click()
  await expect(page.locator('.pile-modal')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Choose a prepped spell to cast' })).toBeVisible()
})


test('Irradiax Lump chooses a gained Trinket by clicking its large card immediately', async ({ page }) => {
  await startJianGame(page)
  await page.addStyleTag({ content: ':root { --card-flight-duration: 2200ms; }' })
  await applyDebugState(page, state => {
    const player = state.game.players[0]
    state.selectedPlayer = player.id
    state.phase = 'main'
    state.game.currentTurn = player.id
    state.game.currentPhase = 'main'
    state.game.pendingDecision = null
    state.game.pendingEffect = null
    player.hand = ['irradiax_lump']
    player.discard = []
    player.turnEffects.usedRecallEffects = {}
    state.game.trinketDeck = ['clouded_trinket', 'golden_trinket']
    state.game.trinketDeckRevealed = [false, false]
  })
  await page.evaluate(() => {
    const samples: Array<{ frontSrc: string | null; hasBack: boolean; animationCount: number }> = []
    Object.assign(window, { __trinketFlightSamples: samples })
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue
          const clones = [
            ...(node.matches('.card-flight-clone') ? [node] : []),
            ...node.querySelectorAll<HTMLElement>('.card-flight-clone'),
          ]
          for (const clone of clones) {
            const front = clone.querySelector<HTMLImageElement>('.card-flight-reveal-front')
            samples.push({
              frontSrc: front?.src ?? null,
              hasBack: !!clone.querySelector('.card-flight-reveal-back'),
              animationCount: clone.querySelector('.card-flight-flip-face')?.getAnimations().length ?? 0,
            })
          }
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })

  await page.locator('.hand img[alt="Irradiax Lump"]').click()
  const dialog = page.getByRole('heading', { name: 'Choose a gained Trinket to put into your hand' })
  await expect(dialog).toBeVisible()
  const choiceImageSources = await page.locator('.large-card-choice img').evaluateAll(images =>
    images.map(image => (image as HTMLImageElement).src))
  const flightSamples = await page.evaluate(() =>
    (window as Window & { __trinketFlightSamples?: Array<{
      frontSrc: string | null; hasBack: boolean; animationCount: number
    }> }).__trinketFlightSamples ?? [])
  const revealFlight = flightSamples.find(sample => sample.frontSrc && sample.hasBack)
  expect(revealFlight).toBeDefined()
  expect(choiceImageSources).toContain(revealFlight!.frontSrc)
  expect(revealFlight!.animationCount).toBeGreaterThan(0)
  const choices = page.locator('.large-card-choice')
  await expect(choices).toHaveCount(2)
  const cloudedTrinket = choices.filter({ has: page.locator('img[alt="Clouded Trinket"]') })
  const goldenTrinket = choices.filter({ has: page.locator('img[alt="Golden Trinket"]') })
  await expect(cloudedTrinket).toHaveCSS('width', '252px')
  await expect(cloudedTrinket.locator('img')).toHaveCount(1)
  const borderGaps = await cloudedTrinket.evaluate(button => {
    const frame = button.getBoundingClientRect()
    const image = button.querySelector('img')!.getBoundingClientRect()
    return {
      left: Math.round(image.left - frame.left),
      top: Math.round(image.top - frame.top),
      right: Math.round(frame.right - image.right),
      bottom: Math.round(frame.bottom - image.bottom),
    }
  })
  expect(borderGaps).toEqual({ left: 2, top: 2, right: 2, bottom: 2 })
  const optionLabels = await choices.allTextContents()
  expect(optionLabels.join(' ')).not.toContain('Put Golden Trinket into your hand')
  await expect(page.locator('.decision-modal .decision-footer')).toHaveCount(0)
  await goldenTrinket.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.decision-modal .decision-footer')).toHaveCount(0)

  await page.keyboard.press('Control+d')
  const field = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const result = JSON.parse(await field.inputValue())
  const player = result.game.players.find((candidate: { id: string }) => candidate.id === result.selectedPlayer)
  expect(player.hand).toContain('golden_trinket')
  expect(player.discard).toContain('clouded_trinket')
})
