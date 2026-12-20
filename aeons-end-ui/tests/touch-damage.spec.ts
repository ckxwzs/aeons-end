import { test, expect, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

type DamageSnapshot = {
  decisionKind: string | null
  decisionId: string | null
  awaitingKind: string | null
  pendingSpellCardId: string | null
  allocation: { total: number; remaining: number; target: string; amounts: Record<string, number> } | null
  nemesisHp: number | null
  minionLifeTokens: number | null
  playerIds: string[]
  playerHp: number[]
}

async function clearInitialNemesisDraw(page: Page) {
  let quietChecks = 0
  for (let attempt = 0; attempt < 40; attempt++) {
    const flight = page.locator('.nemesis-draw-flight-scene')
    if (await flight.isVisible().catch(() => false)) {
      await expect(flight).toHaveCount(0, { timeout: 5000 })
      quietChecks = 0
      continue
    }
    const reveal = page.locator('.nemesis-draw-reveal-screen')
    if (await reveal.isVisible().catch(() => false)) {
      await reveal.click({ position: { x: 12, y: 12 } })
      await expect(reveal).toHaveCount(0)
      quietChecks = 0
      continue
    }
    const shield = page.locator('.turn-transition-shield')
    if (await shield.isVisible().catch(() => false)) {
      await expect(shield).toBeHidden({ timeout: 5000 })
      quietChecks = 0
      continue
    }
    await page.waitForTimeout(100)
    if (++quietChecks >= 3) return
  }
}

async function startCleanGame(page: Page) {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tab', { name: 'Wave 1' }).first().click()
  await page.getByRole('tab', { name: 'Wave 1' }).last().click()
  await selectMage(page, 1, 'jian')
  await selectMage(page, 2, 'brama')
  await selectNemesis(page, 'rageborne')
  await page.getByRole('button', { name: 'Start Game' }).click()

  for (let attempt = 0; attempt < 20; attempt++) {
    const continueButton = page.getByRole('button', { name: 'Continue', exact: true })
    if (await continueButton.isVisible().catch(() => false)) {
      await continueButton.click()
      continue
    }
    const resolveCard = page.getByRole('button', { name: 'Resolve Card', exact: true })
    if (await resolveCard.isVisible().catch(() => false)) {
      await resolveCard.click()
      continue
    }
    const skip = page.getByRole('button', { name: 'Skip', exact: true })
    if (await skip.isVisible().catch(() => false)) {
      await skip.click()
      continue
    }
    const confirm = page.getByRole('button', { name: 'Confirm', exact: true })
    if (await confirm.isVisible().catch(() => false)) {
      await confirm.click()
      continue
    }
    break
  }
  await clearInitialNemesisDraw(page)
}

async function applyDebugState(page: Page, update: (debugState: any) => void) {
  await page.keyboard.press('Control+d')
  const stateField = page.locator('.debug-panel textarea')
  await expect(stateField).toBeVisible()
  await page.getByRole('button', { name: 'Load Current', exact: true }).click()
  const debugState = JSON.parse(await stateField.inputValue())
  update(debugState)
  await stateField.fill(JSON.stringify(debugState))
  await page.getByRole('button', { name: 'Apply', exact: true }).click()
  await page.getByRole('button', { name: 'Close Debug Tools (Ctrl+D)', exact: true }).click()
}

async function readGameState(page: Page): Promise<DamageSnapshot> {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const game = useGame().state.game
    const allocation = game?.pendingEffect?.dividedDamageAllocation
    const minion = game?.nemesis.playArea.find(card => card.placedAt === 123456)
    return {
      decisionKind: game?.pendingDecision?.kind ?? null,
      decisionId: game?.pendingDecision?.id ?? null,
      awaitingKind: game?.pendingEffect?.awaiting?.kind ?? null,
      pendingSpellCardId: game?.pendingEffect?.pendingSpellCast?.cardId ?? null,
      allocation: allocation
        ? {
            total: allocation.total,
            remaining: allocation.remaining,
            target: allocation.target,
            amounts: { ...allocation.amounts },
          }
        : null,
      nemesisHp: game?.nemesis.hp ?? null,
      minionLifeTokens: minion?.lifeTokens ?? null,
      playerIds: game?.players.map(player => player.id) ?? [],
      playerHp: game?.players.map(player => player.hp) ?? [],
    }
  })
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 360, height: 800 }])
test.describe(`touch divided damage ${viewport.width}px`, () => {
  test.use({ hasTouch: true, viewport })

  test('tapping a player assigns damage and the touch remove button cancels it before resolution', async ({ page }) => {
    await startCleanGame(page)
    await applyDebugState(page, debugState => {
      const game = debugState.game
      const [first, second] = game.players
      debugState.selectedPlayer = first.id
      debugState.phase = 'nemesis_main'
      game.currentTurn = 'nemesis'
      game.currentPhase = 'nemesis_main'
      game.pendingDecision = null
      game.pendingEffect = null
      game.pendingNemesisDiscard = null
      game.nemesisResolution = null
      const targets = [first, second].map(player => ({
        kind: 'player',
        id: `player:${player.id}`,
        playerId: player.id,
        label: player.mageType,
      }))
      game.pendingDecision = {
        id: 'touch-player-divided-damage',
        prompt: 'Allocate 7 damage among the players',
        kind: 'allocate_divided_damage',
        sourceCardId: 'absorb',
        targets,
        total: 7,
      }
      game.pendingEffect = {
        sourceCardId: 'absorb',
        remainingEffects: [],
        awaiting: { kind: 'deal_damage_divided', amount: 7, target: 'all_players' },
        nemesisResume: true,
        dividedDamageAllocation: { total: 7, remaining: 7, target: 'all_players', amounts: {} },
      }
    })

    const modal = page.locator('.player-damage-allocation-modal')
    await expect(modal).toBeVisible()
    const playerButtons = modal.locator('.damage-target-choice')
    await expect(playerButtons).toHaveCount(2)
    const footerStat = modal.locator('.decision-footer .stat')
    const confirm = modal.locator('.decision-footer .btn.primary')
    const before = await readGameState(page)

    await expect(footerStat).toHaveText('Assigned 0/7')
    await expect(confirm).toBeDisabled()
    await expect(modal.locator('[data-touch-remove-damage]')).toHaveCount(0)

    await playerButtons.first().tap()
    await expect(footerStat).toHaveText('Assigned 1/7')
    await expect(playerButtons.first()).toHaveAttribute('aria-label', /currently assigned 1/)
    await expect(playerButtons.first().locator('.damage-choice-assigned')).toHaveText('−1')
    const removeFirst = modal.locator(
      `[data-touch-remove-damage][data-remove-damage-target="${before.playerIds[0]}"]`,
    )
    await expect(removeFirst).toBeVisible()
    await expect(removeFirst).toHaveAttribute('aria-label', /^Remove 1 damage from /)
    await expect(confirm).toBeDisabled()

    const assignedState = await readGameState(page)
    expect(assignedState.decisionKind).toBe('allocate_divided_damage')
    expect(assignedState.decisionId).toBe('touch-player-divided-damage')
    expect(assignedState.awaitingKind).toBe('deal_damage_divided')
    expect(assignedState.allocation).toMatchObject({
      total: 7,
      remaining: 6,
      amounts: { [`player:${before.playerIds[0]}`]: 1 },
    })
    expect(assignedState.playerHp).toEqual(before.playerHp)

    await removeFirst.tap()
    await expect(footerStat).toHaveText('Assigned 0/7')
    await expect(playerButtons.first()).toHaveAttribute('aria-label', /currently assigned 0/)
    await expect(playerButtons.first().locator('.damage-choice-assigned')).toHaveCount(0)
    await expect(modal.locator('[data-touch-remove-damage]')).toHaveCount(0)
    await expect(confirm).toBeDisabled()
    await expect(modal).toBeVisible()

    const undoneState = await readGameState(page)
    expect(undoneState.decisionKind).toBe('allocate_divided_damage')
    expect(undoneState.decisionId).toBe('touch-player-divided-damage')
    expect(undoneState.awaitingKind).toBe('deal_damage_divided')
    expect(undoneState.allocation).toMatchObject({ total: 7, remaining: 7, amounts: {} })
    expect(undoneState.playerHp).toEqual(before.playerHp)
  })

  test('tapping nemesis targets assigns damage and the touch remove button cancels it before resolution', async ({ page }) => {
    await startCleanGame(page)
    await applyDebugState(page, debugState => {
      const game = debugState.game
      const player = game.players[0]
      debugState.selectedPlayer = player.id
      debugState.phase = 'casting'
      game.currentTurn = player.id
      game.currentPhase = 'casting'
      game.pendingDecision = null
      game.pendingEffect = null
      game.pendingNemesisDiscard = null
      game.nemesisResolution = null
      game.nemesis.hp = 70
      game.nemesis.playArea = [{
        instanceId: 'touch-minion',
        cardId: 'haze_spewer',
        cardType: 'minion',
        placedAt: 123456,
        lifeTokens: 5,
        enteredOnNemesisTurn: 0,
      }]
      player.pulseTokens = 0
      for (const breach of player.breaches) {
        breach.prepSpells = []
        breach.preppedThisTurn = []
        breach.preppedSpellFaceDown = []
        breach.preppedSpellInstanceIds = []
      }
      const breach = player.breaches[0]
      breach.opened = true
      breach.prepSpells = ['frostfire_maelstrom']
      breach.preppedThisTurn = [false]
      breach.preppedSpellFaceDown = [false]
      breach.preppedSpellInstanceIds = ['touch-frostfire']
    })

    const hp = page.locator('.nemesis-info-nemesis .hp-num b')
    await expect(hp).toHaveText('70')
    await page.locator('.breach[data-breach-index="1"] .breach-spell-card-frame').tap()

    const prompt = page.locator('.centered-decision-modal .decision-hint')
    await expect(prompt).toContainText('Damage assigned: 2/2.')
    const minion = page.locator('.nemesis-play-card[data-damage-target="minion:123456"]')
    await expect(minion).toBeVisible()
    const minionBadge = minion.locator('.damage-allocation-badge')
    await expect(minionBadge).toHaveText('−2')
    await expect(minionBadge).toHaveAttribute('aria-label', '2 damage assigned')
    const minionRemove = minion.locator('[data-touch-remove-damage]')
    await expect(minionRemove).toBeVisible()
    await expect(minionRemove).toHaveAttribute('aria-label', /^Remove 1 damage from /)
    const nemesisMat = page.locator('.nemesis-mat-wrap')
    await expect(nemesisMat).toHaveClass(/damage-target/)
    await expect(nemesisMat.locator('.damage-allocation-badge')).toHaveCount(0)
    await expect(page.locator('[data-touch-remove-damage][data-remove-damage-target="nemesis"]')).toHaveCount(0)

    const before = await readGameState(page)
    expect(before.decisionKind).toBe('allocate_divided_damage')
    expect(before.pendingSpellCardId).toBe('frostfire_maelstrom')
    expect(before.allocation).toMatchObject({
      total: 2,
      remaining: 0,
      amounts: { 'minion:123456': 2 },
    })

    await minionRemove.tap()
    await expect(prompt).toContainText('Damage assigned: 1/2.')
    await expect(minionBadge).toHaveText('−1')
    await expect(minionBadge).toHaveAttribute('aria-label', '1 damage assigned')
    const afterMinionRemove = await readGameState(page)
    expect(afterMinionRemove.allocation).toMatchObject({
      total: 2,
      remaining: 1,
      amounts: { 'minion:123456': 1 },
    })
    expect(afterMinionRemove.nemesisHp).toBe(70)
    expect(afterMinionRemove.minionLifeTokens).toBe(5)

    await nemesisMat.tap()
    await expect(prompt).toContainText('Damage assigned: 2/2.')
    await expect(nemesisMat.locator('.damage-allocation-badge')).toHaveText('−1')
    await expect(minionBadge).toHaveText('−1')
    const nemesisRemove = page.locator('[data-touch-remove-damage][data-remove-damage-target="nemesis"]')
    await expect(nemesisRemove).toBeVisible()
    await expect(nemesisRemove).toHaveAttribute('aria-label', /^Remove 1 damage from /)
    const afterNemesisAssign = await readGameState(page)
    expect(afterNemesisAssign.allocation).toMatchObject({
      total: 2,
      remaining: 0,
      amounts: { 'minion:123456': 1, nemesis: 1 },
    })

    await nemesisRemove.tap()
    await expect(prompt).toContainText('Damage assigned: 1/2.')
    await expect(nemesisMat.locator('.damage-allocation-badge')).toHaveCount(0)
    await expect(nemesisRemove).toHaveCount(0)
    await expect(minionBadge).toHaveText('−1')
    await expect(hp).toHaveText('70')

    const after = await readGameState(page)
    expect(after.decisionKind).toBe('allocate_divided_damage')
    expect(after.decisionId).toBe(before.decisionId)
    expect(after.awaitingKind).toBe('deal_damage_divided')
    expect(after.pendingSpellCardId).toBe('frostfire_maelstrom')
    expect(after.allocation).toMatchObject({
      total: 2,
      remaining: 1,
      amounts: { 'minion:123456': 1 },
    })
    expect(after.nemesisHp).toBe(70)
    expect(after.minionLifeTokens).toBe(5)
    expect(after.playerHp).toEqual(before.playerHp)
  })
})
