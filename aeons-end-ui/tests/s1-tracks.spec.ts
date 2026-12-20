import { test, expect, type Page } from '@playwright/test'
import { selectMage, selectNemesis } from './helpers'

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
  await page.setViewportSize({ width: 1440, height: 900 })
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

async function readSubBoardState(page: Page) {
  return page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const game = useGame().state.game
    const allocation = game?.pendingEffect?.dividedDamageAllocation
    return {
      decisionKind: game?.pendingDecision?.kind ?? null,
      decisionId: game?.pendingDecision?.id ?? null,
      tokens: (game?.nemesis.subBoardTokens ?? []).map(token => ({
        instanceId: token.instanceId,
        tokenId: token.tokenId,
        regionId: token.regionId,
        lifeTokens: token.lifeTokens ?? null,
      })),
      allocation: allocation
        ? { total: allocation.total, remaining: allocation.remaining, amounts: { ...allocation.amounts } }
        : null,
      strikeDeck: [...(game?.nemesis.strikeDeck ?? [])],
    }
  })
}

function tokenTarget(id: string, instanceId: string, tokenId: string, regionId: string) {
  return {
    kind: 'sub_board_token',
    id,
    instanceId,
    tokenId,
    regionId,
    label: `${tokenId} ${regionId}`,
  }
}

test('Carapace Queen husk track shows token life, centered anchors, and resolves a token damage target', async ({ page }) => {
  await startCleanGame(page)
  await applyDebugState(page, debugState => {
    const game = debugState.game
    const player = game.players[0]
    debugState.phase = 'casting'
    debugState.selectedPlayer = player.id
    game.currentTurn = player.id
    game.currentPhase = 'casting'
    game.pendingDecision = null
    game.pendingEffect = null
    game.pendingNemesisDiscard = null
    game.nemesisResolution = null
    game.nemesis.type = 'carapace_queen'
    game.nemesis.playArea = []
    game.nemesis.subBoardTokens = [
      { instanceId: 's1-husk-1', tokenId: 'husk', regionId: 'h1', lifeTokens: 3, maxLifeTokens: 3 },
      { instanceId: 's1-husk-2', tokenId: 'husk', regionId: 'h2', lifeTokens: 1, maxLifeTokens: 1 },
    ]
    const breach = player.breaches[0]
    breach.opened = true
    breach.prepSpells = ['lava_tendril']
    breach.preppedThisTurn = [false]
    breach.preppedSpellFaceDown = [false]
    game.pendingDecision = {
      id: 's1-select-husk',
      playerId: player.id,
      prompt: 'Choose a damage target',
      kind: 'select_damage_target',
      targets: [
        tokenTarget('sub-board:s1-husk-1', 's1-husk-1', 'husk', 'h1'),
        tokenTarget('sub-board:s1-husk-2', 's1-husk-2', 'husk', 'h2'),
      ],
    }
    game.pendingEffect = {
      playerId: player.id,
      sourceCardId: 'lava_tendril',
      remainingEffects: [],
      awaiting: { kind: 'deal_damage', amount: 2, target: 'sub_board_token' },
      pendingSpellCast: {
        playerId: player.id, breachIndex: 1, spellIndex: 0, cardId: 'lava_tendril', discard: true,
      },
      spellDamageEffectSeen: true,
    }
  })

  const board = page.locator('.nemesis-sub-board')
  await expect(board.locator('.nemesis-sub-board-image')).toHaveAttribute('alt', 'Carapace Queen · Husk Track')
  await expect(board.locator('.nemesis-sub-board-region')).toHaveCount(15)
  const firstToken = board.locator('[data-damage-target="sub-board:s1-husk-1"]')
  const secondToken = board.locator('[data-damage-target="sub-board:s1-husk-2"]')
  await expect(firstToken.locator('.nemesis-sub-board-token-life')).toHaveText('3')
  await expect(firstToken.locator('.nemesis-sub-board-token-life')).toHaveAttribute('aria-label', 'Life 3')
  await expect(secondToken.locator('.nemesis-sub-board-token-life')).toHaveText('1')
  await expect(firstToken.locator('img')).toHaveAttribute('src', /.+/)
  await expect(firstToken).toHaveClass(/is-targetable/)
  await expect(secondToken).toHaveClass(/is-targetable/)

  const regionBox = await board.locator('.nemesis-sub-board-region').first().boundingBox()
  const tokenBox = await board.locator('.nemesis-sub-board-token-anchor').first().boundingBox()
  expect(regionBox).not.toBeNull()
  expect(tokenBox).not.toBeNull()
  expect(Math.abs((regionBox!.x + regionBox!.width / 2) - (tokenBox!.x + tokenBox!.width / 2))).toBeLessThan(3)
  expect(Math.abs((regionBox!.y + regionBox!.height / 2) - (tokenBox!.y + tokenBox!.height / 2))).toBeLessThan(3)

  await firstToken.click()
  await expect(firstToken.locator('.nemesis-sub-board-token-life')).toHaveText('1')
  const afterDamage = await readSubBoardState(page)
  expect(afterDamage.decisionKind).toBeNull()
  expect(afterDamage.tokens).toEqual([
    { instanceId: 's1-husk-1', tokenId: 'husk', regionId: 'h1', lifeTokens: 1 },
    { instanceId: 's1-husk-2', tokenId: 'husk', regionId: 'h2', lifeTokens: 1 },
  ])
})

test.describe('S1 touch divided damage', () => {
  test.use({ hasTouch: true, viewport: { width: 1440, height: 900 } })

  test('Blight Lord tainted track assigns divided damage by tap and cancels with the touch minus button', async ({ page }) => {
    await startCleanGame(page)
    await applyDebugState(page, debugState => {
      const game = debugState.game
      const [first] = game.players
      debugState.selectedPlayer = first.id
      debugState.phase = 'nemesis_main'
      game.currentTurn = 'nemesis'
      game.currentPhase = 'nemesis_main'
      game.pendingDecision = null
      game.pendingEffect = null
      game.pendingNemesisDiscard = null
      game.nemesisResolution = null
      game.nemesis.type = 'blight_lord'
      game.nemesis.playArea = []
      game.nemesis.subBoardTokens = [
        { instanceId: 's1-blight-1', tokenId: 'blight', regionId: 'b2', lifeTokens: 4, maxLifeTokens: 4 },
        { instanceId: 's1-blight-2', tokenId: 'blight', regionId: 'b5', lifeTokens: 2, maxLifeTokens: 2 },
      ]
      game.pendingDecision = {
        id: 's1-allocate-blight',
        prompt: 'Allocate 3 damage',
        kind: 'allocate_divided_damage',
        sourceCardId: 'absorb',
        total: 3,
        targets: [
          tokenTarget('sub-board:s1-blight-1', 's1-blight-1', 'blight', 'b2'),
          tokenTarget('sub-board:s1-blight-2', 's1-blight-2', 'blight', 'b5'),
        ],
      }
      game.pendingEffect = {
        sourceCardId: 'absorb',
        remainingEffects: [],
        awaiting: { kind: 'deal_damage_divided', amount: 3, target: 'sub_board_token' },
        nemesisResume: true,
        dividedDamageAllocation: { total: 3, remaining: 3, target: 'sub_board_token', amounts: {} },
      }
    })

    const board = page.locator('.nemesis-sub-board')
    await expect(board.locator('.nemesis-sub-board-image')).toHaveAttribute('alt', 'Blight Lord · Tainted Track')
    await expect(board.locator('.nemesis-sub-board-region')).toHaveCount(9)
    const firstToken = board.locator('[data-damage-target="sub-board:s1-blight-1"]')
    const secondToken = board.locator('[data-damage-target="sub-board:s1-blight-2"]')
    await expect(firstToken.locator('.nemesis-sub-board-token-life')).toHaveText('4')
    await expect(secondToken.locator('.nemesis-sub-board-token-life')).toHaveText('2')
    await expect(board.locator('[data-touch-remove-damage]')).toHaveCount(0)

    await firstToken.tap()
    await expect(firstToken.locator('.damage-allocation-badge')).toHaveText('−1')
    const removeFirst = board.locator(
      '[data-touch-remove-damage][data-remove-damage-target="sub-board:s1-blight-1"]',
    )
    await expect(removeFirst).toBeVisible()
    await expect(removeFirst).toHaveAttribute('aria-label', /^Remove 1 damage from blight/)
    let state = await readSubBoardState(page)
    expect(state.decisionKind).toBe('allocate_divided_damage')
    expect(state.allocation).toEqual({ total: 3, remaining: 2, amounts: { 'sub-board:s1-blight-1': 1 } })
    expect(state.tokens).toEqual([
      { instanceId: 's1-blight-1', tokenId: 'blight', regionId: 'b2', lifeTokens: 4 },
      { instanceId: 's1-blight-2', tokenId: 'blight', regionId: 'b5', lifeTokens: 2 },
    ])

    await removeFirst.tap()
    await expect(firstToken.locator('.damage-allocation-badge')).toHaveCount(0)
    await expect(board.locator('[data-touch-remove-damage]')).toHaveCount(0)
    state = await readSubBoardState(page)
    expect(state.allocation).toEqual({ total: 3, remaining: 3, amounts: {} })

    await firstToken.tap()
    await secondToken.tap()
    await expect(firstToken.locator('.damage-allocation-badge')).toHaveText('−1')
    await expect(secondToken.locator('.damage-allocation-badge')).toHaveText('−1')
    const removeSecond = board.locator(
      '[data-touch-remove-damage][data-remove-damage-target="sub-board:s1-blight-2"]',
    )
    await removeSecond.tap()
    await expect(secondToken.locator('.damage-allocation-badge')).toHaveCount(0)
    state = await readSubBoardState(page)
    expect(state.allocation).toEqual({ total: 3, remaining: 2, amounts: { 'sub-board:s1-blight-1': 1 } })
    expect(state.tokens.map(token => token.lifeTokens)).toEqual([4, 2])
  })
})

test('Blight Lord shows the face-up Tainted Jade pile without a purchase action', async ({ page }) => {
  await startCleanGame(page)
  await applyDebugState(page, debugState => {
    const game = debugState.game
    debugState.phase = 'main'
    debugState.selectedPlayer = game.players[0].id
    game.currentTurn = game.players[0].id
    game.currentPhase = 'main'
    game.pendingDecision = null
    game.pendingEffect = null
    game.pendingNemesisDiscard = null
    game.nemesisResolution = null
    game.nemesis.type = 'blight_lord'
    game.nemesis.playArea = []
    game.nemesis.strikeDeck = ['jade']
    game.nemesis.strikeDiscard = []
  })

  const pile = page.locator('.nemesis-specific-pile-asset[aria-label="Tainted Jade pile"]')
  await expect(pile).toBeVisible()
  await expect(pile).toHaveClass(/shows-face-up-card/)
  await expect(pile.locator('.face-up-pile-card img')).toHaveAttribute('alt', 'Jade')
  await expect(pile.locator('.nemesis-specific-buy')).toHaveCount(0)
  await expect(pile.locator('.nemesis-pile-count')).toHaveText('1')

  await pile.locator('.face-up-pile-card').click()
  await expect(page.locator('.pile-modal')).toBeVisible()
  await expect.poll(async () => (await readSubBoardState(page)).strikeDeck).toEqual(['jade'])
})

test('Wayward One position chart renders four positions with centered token anchors', async ({ page }) => {
  await startCleanGame(page)
  await applyDebugState(page, debugState => {
    const game = debugState.game
    debugState.phase = 'main'
    debugState.selectedPlayer = game.players[0].id
    game.currentTurn = game.players[0].id
    game.currentPhase = 'main'
    game.pendingDecision = null
    game.pendingEffect = null
    game.pendingNemesisDiscard = null
    game.nemesisResolution = null
    game.nemesis.type = 'wayward_one'
    game.nemesis.playArea = []
    game.nemesis.subBoardTokens = [
      { instanceId: 's1-wayward-1', tokenId: 'wayward', regionId: 'p2', lifeTokens: 5, maxLifeTokens: 5 },
    ]
  })

  const board = page.locator('.nemesis-sub-board')
  await expect(board.locator('.nemesis-sub-board-image')).toHaveAttribute('alt', 'Wayward One · Position Chart')
  const regions = board.locator('.nemesis-sub-board-region')
  await expect(regions).toHaveCount(4)
  await expect(regions.nth(0)).toHaveAttribute('aria-label', 'Position I')
  await expect(regions.nth(3)).toHaveAttribute('aria-label', 'Position IV')
  const token = board.locator('[data-damage-target="sub-board:s1-wayward-1"]')
  await expect(token.locator('.nemesis-sub-board-token-life')).toHaveText('5')
  await expect(token.locator('img')).toHaveAttribute('src', /.+/)

  const inPosition = await board.evaluate((element) => {
    const region = element.querySelectorAll<HTMLElement>('.nemesis-sub-board-region')[1]!.getBoundingClientRect()
    const anchor = element.querySelector<HTMLElement>('.nemesis-sub-board-token-anchor')!.getBoundingClientRect()
    return {
      dx: Math.abs((region.left + region.width / 2) - (anchor.left + anchor.width / 2)),
      dy: Math.abs((region.top + region.height / 2) - (anchor.top + anchor.height / 2)),
    }
  })
  expect(inPosition.dx).toBeLessThan(3)
  expect(inPosition.dy).toBeLessThan(3)
})

test('Horde-Crone shows hidden Trogg deck and Trogg discard piles and keeps accessory token art wired', async ({ page }) => {
  await startCleanGame(page)
  await applyDebugState(page, debugState => {
    const game = debugState.game
    debugState.phase = 'main'
    debugState.selectedPlayer = game.players[0].id
    game.currentTurn = game.players[0].id
    game.currentPhase = 'main'
    game.pendingDecision = null
    game.pendingEffect = null
    game.pendingNemesisDiscard = null
    game.nemesisResolution = null
    game.nemesis.type = 'horde_crone'
    game.nemesis.playArea = []
    game.nemesis.strikeDeck = ['jade', 'jade', 'jade']
    game.nemesis.strikeDiscard = ['jade']
  })

  const deck = page.locator('.nemesis-specific-pile-asset[aria-label="Trogg deck"]')
  await expect(deck).toBeVisible()
  await expect(deck).not.toHaveClass(/shows-face-up-card/)
  await expect(deck.locator('.nemesis-pile-count')).toHaveText('3')
  await expect(deck.locator('.nemesis-specific-buy')).toHaveCount(0)
  const discard = page.getByRole('button', { name: 'Open Trogg discard', exact: true })
  await expect(discard).toBeVisible()
  await expect(discard.locator('.nemesis-pile-count')).toHaveText('1')

  const images = await page.evaluate(async () => {
    const { nemesisTokenImageUrl, nemesisMatImageUrl, cardImageUrl } = await import('/src/card-images.ts')
    return {
      husk: nemesisTokenImageUrl('carapace_queen', 'husk'),
      blight: nemesisTokenImageUrl('blight_lord', 'blight'),
      wayward: nemesisTokenImageUrl('wayward_one', 'wayward'),
      orp: nemesisTokenImageUrl('horde_crone', 'orp'),
      yud: nemesisTokenImageUrl('horde_crone', 'yud'),
      zom: nemesisTokenImageUrl('horde_crone', 'zom'),
      carapaceMat: nemesisMatImageUrl('carapace_queen', 'front'),
      blightMat: nemesisMatImageUrl('blight_lord', 'back'),
      waywardMat: nemesisMatImageUrl('wayward_one', 'front'),
      hordeMat: nemesisMatImageUrl('horde_crone', 'front'),
      taintedJade: cardImageUrl('tainted_jade'),
      orpCard: cardImageUrl('orp'),
    }
  })
  for (const [key, url] of Object.entries(images)) {
    expect(url, `${key} image url`).toBeTruthy()
  }
})

test('rule-based defeat shows bilingual game-over reason', async ({ page }) => {
  await startCleanGame(page)
  await applyDebugState(page, debugState => {
    const game = debugState.game
    debugState.phase = 'gameover'
    game.gameOver = true
    game.winner = 'nemesis'
    game.playersLostByRule = true
    game.gravehold.hp = 30
    game.nemesis.hp = 60
    game.nemesis.deck = ['spark']
    game.pendingDecision = null
    game.pendingEffect = null
  })

  const reason = page.locator('.gameover-reason')
  await expect(reason).toHaveText('The Nemesis won by its special rules.')
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('zh'))
  await expect(reason).toHaveText('天罚的特殊规则导致败北。')
  const logText = await page.evaluate(async () => {
    const { t } = await import('/src/i18n/index.ts')
    return t('log.outcome.rule')
  })
  expect(logText).toBe('失败！天罚的特殊规则导致败北。')
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLocale('en'))
})
