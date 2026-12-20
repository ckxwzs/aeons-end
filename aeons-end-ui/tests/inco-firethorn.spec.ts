import { expect, test } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

test('Inco buys the revealed Firethorn by clicking its pile', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tablist', { name: 'Mage Wave Tabs — First Player' })
    .getByRole('tab', { name: 'Wave 9' }).click()
  await selectMage(page, 1, 'inco')
  await page.getByRole('tablist', { name: 'Mage Wave Tabs — Second Player' })
    .getByRole('tab', { name: 'Wave 1' }).click()
  await selectMage(page, 2, 'jian')
  await selectNemesis(page, 'rageborne')
  await page.evaluate(() => { Math.random = () => 0 })
  await page.getByRole('button', { name: 'Start Game' }).click()

  await page.keyboard.press('Control+d')
  const stateField = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await stateField.inputValue())
  const inco = debugState.game.players.find((player: { mageType: string }) => player.mageType === 'inco')
  const firethornInstanceId = inco.specificDeckInstanceIds?.[0]
  inco.bonusAether = 5
  inco.regularAetherSpent = 0
  debugState.game.currentTurn = inco.id
  debugState.game.currentPhase = 'main'
  debugState.game.pendingDecision = null
  debugState.game.pendingEffect = null
  debugState.game.nemesisResolution = null
  debugState.phase = 'main'
  debugState.selectedPlayer = inco.id
  await stateField.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()

  const firethornPile = page.locator('.player-specific-deck-pile')
  await expect(firethornPile.locator('.specific-deck-gain-button')).toHaveCount(0)
  await expect(firethornPile.locator('.player-pile-count')).toHaveText('10')
  await firethornPile.click()
  const flight = page.locator('.card-flight-clone')
  await expect(flight).toBeVisible()
  await expect(flight).toHaveAttribute('data-card-flight-instance-id', firethornInstanceId)
  await expect(firethornPile.locator('.player-pile-count')).toHaveText('9')
  await expect(page.locator('.pile-modal')).toHaveCount(0)
})

test('Inco reveals each player Deck and Discard Pile, including a skip-only empty choice', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tablist', { name: 'Mage Wave Tabs — First Player' })
    .getByRole('tab', { name: 'Wave 9' }).click()
  await selectMage(page, 1, 'inco')
  await page.getByRole('tablist', { name: 'Mage Wave Tabs — Second Player' })
    .getByRole('tab', { name: 'Wave 1' }).click()
  await selectMage(page, 2, 'jian')
  await selectNemesis(page, 'rageborne')
  await page.evaluate(() => { Math.random = () => 0 })
  await page.getByRole('button', { name: 'Start Game' }).click()

  await page.keyboard.press('Control+d')
  const stateField = page.locator('.debug-panel textarea')
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await stateField.inputValue())
  const inco = debugState.game.players.find((player: { mageType: string }) => player.mageType === 'inco')
  const jian = debugState.game.players.find((player: { mageType: string }) => player.mageType === 'jian')
  inco.charge = inco.chargeThreshold
  inco.breaches[0].prepSpells = ['spark']
  inco.breaches[0].preppedThisTurn = [false]
  inco.breaches[0].preppedSpellFaceDown = [false]
  inco.deck = ['arcing_firethorn', 'crystal']
  inco.discard = ['jade', 'blooming_firethorn']
  jian.deck = ['spark', 'crystal']
  jian.discard = ['jade']
  debugState.game.currentTurn = inco.id
  debugState.game.currentPhase = 'main'
  debugState.game.pendingDecision = null
  debugState.game.pendingEffect = null
  debugState.phase = 'main'
  debugState.selectedPlayer = inco.id
  await stateField.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)' }).click()

  await page.getByRole('button', { name: 'Activate Ability' }).click()
  const highlightedSpell = page.locator('.breach-spell-card-frame.ability-prepped-spell')
  await expect(highlightedSpell).toHaveCount(1)
  await highlightedSpell.click()
  const decision = page.locator('.decision-modal')
  await expect(decision).toBeVisible()
  await expect(decision.locator('.decision-card-zone-label')).toHaveText(['DECK', 'DISCARD PILE'])
  await expect(decision.locator('.decision-card-choice')).toHaveCount(5)
  const crystal = decision.locator('[data-card-selection-id="crystal"]:disabled').first()
  await expect(crystal).toHaveAttribute('title', 'Only Firethorns can be selected.')
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  await expect(crystal).toHaveAttribute('title', '只能选择火棘牌。')
  await expect(crystal).toHaveAttribute('aria-description', '只能选择火棘牌。')
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
  await expect(crystal).toHaveAttribute('title', 'Only Firethorns can be selected.')
  await expect(decision.locator('.decision-card-choice:disabled')).toHaveCount(3)
  await expect(decision.getByRole('button', { name: 'Confirm' })).toBeVisible()
  await decision.locator('.decision-card-choice').filter({ has: page.locator('img[alt="Arcing Firethorn"]') }).click()
  await decision.getByRole('button', { name: 'Confirm' }).click()

  await expect(decision).toBeVisible()
  await expect(decision.locator('.decision-card-zone-label')).toHaveText(['DECK', 'DISCARD PILE'])
  await expect(decision.locator('.decision-card-choice:disabled')).toHaveCount(3)
  await expect(decision.getByRole('button', { name: 'Confirm' })).toHaveCount(0)
  await expect(decision.getByRole('button', { name: 'Skip' })).toBeVisible()
  await decision.getByRole('button', { name: 'Skip' }).click()
  await expect(decision).toHaveCount(0)
})
