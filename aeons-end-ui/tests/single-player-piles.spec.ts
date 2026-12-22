import { expect, test, type Page } from '@playwright/test'
import { createVisibleGame, injectGameState } from './hidden-season-helpers'
import { createMultiPlayerScenario, getCard } from '../../aeons-end-engine/src/data'
import {
  advanceNemesisTurn,
  createGame,
  resolvePendingDecision,
} from '../../aeons-end-engine/src/engine'
import type { GameState, PendingDecisionAnswer } from '../../aeons-end-engine/src/types'

function saveFixture(game: GameState, id: string, playerId: string) {
  const player = game.players.find(candidate => candidate.id === playerId) ?? game.players[0]!
  return {
    id,
    name: id,
    players: game.players.map(candidate => candidate.mageType),
    nemesisType: game.nemesis.definitionId,
    round: game.round,
    turn: game.timestamp,
    currentTurn: game.currentTurn,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    game,
    phase: 'main',
    selectedPlayer: player.id,
    discardRemaining: [],
    undoStack: [],
  }
}

async function loadSave(page: Page, save: ReturnType<typeof saveFixture>) {
  await page.addInitScript(saved => {
    localStorage.setItem('aeons-end-saves-v3', JSON.stringify([saved]))
  }, save)
  await page.goto('/?main-menu=1&lang=en')
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await page.locator('.main-menu__save-load').first().click()
}

function resolveOracleSetup(game: GameState) {
  let guard = 0
  while (game.pendingDecision && guard++ < 10) {
    const decision = game.pendingDecision
    if (decision.kind !== 'select_setup_supply_replacement') {
      throw new Error(`Unexpected Oracle setup decision: ${decision.kind}`)
    }
    resolvePendingDecision(game, decision.id, {
      kind: 'select_setup_supply_replacement',
      choice: { ...decision.candidates[0]! },
    })
  }
}

function answerCurrent(game: GameState, answer: PendingDecisionAnswer) {
  const decision = game.pendingDecision
  if (!decision) throw new Error('A pending decision is required')
  return resolvePendingDecision(game, decision.id, answer)
}

function oracleExpungeGame() {
  const game = createVisibleGame(createMultiPlayerScenario(['jian'], 'oracle_of_filth', 'standard', 11))
  resolveOracleSetup(game)
  game.nemesis.playArea = [{
    cardId: 'foretold_terrors', cardType: 'power', placedAt: 1,
    instanceId: 'foretold:expunge', enteredOnNemesisTurn: 0, powerTokens: 1,
  }]
  game.nemesis.strikeDeck = [
    'atomized_ash', 'chromia_sphere', 'wave9_crystal', 'spark',
    'wave9_spark', 'crystal', 'wave9_crystal', 'spark',
  ]
  game.nemesis.strikeDeckInstanceIds = undefined
  game.nemesis.deck = ['bubbling_anachro']
  game.nemesis.deckInstanceIds = undefined
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  advanceNemesisTurn(game)
  if (game.pendingDecision?.kind === 'confirm_nemesis_effect') {
    answerCurrent(game, { kind: 'confirm_nemesis_effect', accepted: true })
  }
  advanceNemesisTurn(game)
  if (game.pendingDecision?.kind !== 'select_cards' || !game.pendingDecision.reorderable) {
    throw new Error(`Expected the Oracle reorder decision, got ${game.pendingDecision?.kind ?? 'none'}`)
  }
  return game
}

function oracleInitialGame() {
  const game = createVisibleGame(createMultiPlayerScenario(['jian'], 'oracle_of_filth', 'standard', 11))
  resolveOracleSetup(game)
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  return game
}

test('Oracle Vortex viewer hides the shuffled card order after Expunge', async ({ page }) => {
  const game = oracleExpungeGame()
  answerCurrent(game, {
    kind: 'select_cards', choices: [],
    order: [...game.pendingDecision!.candidates].reverse(),
  })
  const player = game.players[0]!
  expect(game.nemesis.strikeDeck).toHaveLength(2)
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null

  await page.goto('/?lang=en')
  await injectGameState(page, game, { phase: 'main', selectedPlayer: player.id })

  const pileButton = page.getByRole('button', { name: 'Open Vortex Deck' })
  await expect(pileButton).toBeVisible()
  await expect(page.locator('.nemesis-specific-pile-asset .nemesis-pile-count')).toHaveText('2')
  await pileButton.click()

  const modal = page.locator('.pile-modal')
  await expect(modal.getByRole('heading', { name: /Vortex Deck/ })).toBeVisible()
  await expect(modal.locator('.pile-card')).toHaveCount(2)
  await expect(modal.locator('.pile-unknown-card')).toHaveCount(2)
  await expect(modal.locator('img[alt="Vortex Deck card back"]')).toHaveCount(2)
  await expect(modal.locator('.pile-card img[alt="Crystal"]')).toHaveCount(0)
  await expect(modal.locator('.pile-card img[alt="Spark"]')).toHaveCount(0)
})

test('Oracle Vortex viewer shows initial revealed Crystals face up', async ({ page }) => {
  const game = oracleInitialGame()
  const player = game.players[0]!
  expect(game.nemesis.strikeDeck).toHaveLength(4)

  await page.goto('/?lang=en')
  await injectGameState(page, game, { phase: 'main', selectedPlayer: player.id })

  const pileButton = page.getByRole('button', { name: 'Open Vortex Deck' })
  await expect(pileButton).toBeVisible()
  await expect(page.locator('.nemesis-specific-pile-asset .nemesis-pile-count')).toHaveText('4')
  await pileButton.click()

  const modal = page.locator('.pile-modal')
  await expect(modal.getByRole('heading', { name: /Vortex Deck/ })).toBeVisible()
  await expect(modal.locator('.pile-card')).toHaveCount(4)
  await expect(modal.locator('.pile-unknown-card')).toHaveCount(0)
  await expect(modal.locator('.pile-card img[alt="Crystal"]')).toHaveCount(4)
})

test('Oracle Expunge reorder decision shows only card backs, stays sortable, and confirms the chosen order', async ({ page }) => {
  const game = oracleExpungeGame()
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  const dealtOrder = player.deck.slice(0, 6)
  expect(dealtOrder).toHaveLength(6)

  await page.goto('/?lang=en')
  await injectGameState(page, game, { phase: 'main', selectedPlayer: player.id })

  const modal = page.locator('.decision-modal')
  await expect(modal.getByRole('heading', { name: /Put the cards dealt from the Vortex/ })).toBeVisible()
  const cards = modal.locator('.decision-card-sort-row .decision-card-choice')
  await expect(cards).toHaveCount(6)
  await expect(modal.locator('.decision-footer .btn.primary')).toBeVisible()
  await expect(modal.locator('.decision-footer .btn.primary')).toBeEnabled()
  await expect(modal.locator('.decision-footer')).not.toContainText('Skip')

  const backUrl = await page.evaluate(async () => (await import('/src/card-images.ts')).playerCardBackUrl())
  await expect(cards.locator('img')).toHaveCount(6)
  expect(await cards.locator('img').evaluateAll(images => images.map(image => image.getAttribute('src'))))
    .toEqual(Array.from({ length: 6 }, () => backUrl))
  expect(await cards.locator('img').evaluateAll(images => images.map(image => image.getAttribute('alt'))))
    .toEqual(Array.from({ length: 6 }, () => 'Deck card back'))
  const ariaLabels = await cards.evaluateAll(items => items.map(item => item.getAttribute('aria-label') ?? ''))
  ariaLabels.forEach((label, index) => expect(label).toContain(`position ${index + 1}`))
  expect(await cards.evaluateAll(items => items.map(item => item.getAttribute('data-card-selection-id'))))
    .toEqual(Array.from({ length: 6 }, () => null))

  const hiddenTokens = [...new Set(dealtOrder.flatMap(cardId => [cardId, getCard(cardId).name]))]
  const modalHtml = (await modal.innerHTML()).toLowerCase()
  for (const token of hiddenTokens) expect(modalHtml).not.toContain(token.toLowerCase())

  await cards.first().hover()
  await page.waitForTimeout(700)
  await expect(page.locator('.card-hover-preview')).toHaveCount(0)

  const deckBefore = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const current = useGame().state.game?.players[0]
    return {
      cards: current?.deck.slice(0, 6) ?? [],
      instances: current?.deckInstanceIds?.slice(0, 6) ?? null,
    }
  })
  const initialKeys = await cards.evaluateAll(items =>
    items.map(item => item.getAttribute('data-card-selection-key') ?? ''))
  for (const key of initialKeys) {
    for (const token of hiddenTokens) expect(key.toLowerCase()).not.toContain(token.toLowerCase())
  }
  await cards.first().focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => cards.evaluateAll(items =>
    items.map(item => item.getAttribute('data-card-selection-key') ?? ''))).toEqual([
    initialKeys[1], initialKeys[2], initialKeys[0], ...initialKeys.slice(3),
  ])

  await modal.locator('.decision-footer .btn.primary').click()

  await expect(modal).toHaveCount(0)
  await expect.poll(async () => page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const current = useGame().state.game
    return current?.pendingDecision ? current.pendingDecision.kind : null
  })).toBeNull()
  const deckAfter = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const current = useGame().state.game?.players[0]
    return {
      cards: current?.deck.slice(0, 6) ?? [],
      instances: current?.deckInstanceIds?.slice(0, 6) ?? null,
    }
  })
  const expectedOrder = [1, 2, 0, 3, 4, 5]
  expect(deckAfter.cards).toEqual(expectedOrder.map(index => deckBefore.cards[index]))
  if (deckBefore.instances && deckAfter.instances) {
    expect(deckAfter.instances).toEqual(expectedOrder.map(index => deckBefore.instances![index]))
  }
})

function afflictGame() {
  const game = createVisibleGame(createMultiPlayerScenario(['jian', 'brama', 'xaxos'], 'crooked_mask_core', 'standard', 21))
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_draw'
  game.nemesis.nemesisTurnNumber = 1
  game.nemesisResolution = null
  game.nemesis.deck = ['afflict_crooked_mask', 'crystal']
  game.nemesis.deckInstanceIds = undefined
  let started = false
  for (let step = 0; step < 30; step += 1) {
    const decision = game.pendingDecision
    if (decision?.kind === 'select_player_target') return game
    if (decision) {
      if (decision.kind === 'confirm_nemesis_draw') {
        answerCurrent(game, { kind: 'confirm_nemesis_draw', accepted: true })
      } else if (decision.kind === 'confirm_nemesis_effect') {
        answerCurrent(game, { kind: 'confirm_nemesis_effect', accepted: true })
      } else if (decision.kind === 'await_card_motions') {
        answerCurrent(game, { kind: 'await_card_motions', accepted: true })
      } else {
        throw new Error(`Unexpected Afflict decision: ${decision.kind}`)
      }
      continue
    }
    if (started && !game.nemesisResolution) break
    advanceNemesisTurn(game)
    started = true
  }
  throw new Error('Afflict did not pause for its recipient choice')
}

test('three-player Afflict lets the player choose two different recipients', async ({ page }) => {
  const game = afflictGame()
  for (const player of game.players) player.hp = player.maxHp - 3
  const first = game.players[0]!
  const hpBefore = game.players.map(player => player.hp)
  const deckBefore = game.players.map(player => player.deck.length)
  game.currentTurn = first.id
  game.currentPhase = 'main'

  await loadSave(page, saveFixture(game, 'afflict-three-player', first.id))

  const modal = page.locator('.decision-modal')
  await expect(modal.getByRole('heading', { name: /Choose a different player to gain Corruption/ })).toBeVisible()
  await expect(modal.locator('.player-target-option')).toHaveCount(3)

  const chosenIds: string[] = []
  await modal.locator('.player-target-option').nth(1).click()
  chosenIds.push(game.players[1]!.id)
  await expect(modal.getByRole('heading', { name: /\(2\/2\)/ })).toBeVisible()
  await expect(modal.locator('.player-target-option')).toHaveCount(2)
  const remainingTexts = await modal.locator('.player-target-option').allTextContents()
  expect(remainingTexts.some(text => text.includes('Brama'))).toBe(false)

  await modal.locator('.player-target-option').last().click()
  chosenIds.push(game.players[2]!.id)
  await expect(modal).toHaveCount(0)

  const players = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const current = useGame().state.game
    return current?.players.map(player => ({ id: player.id, hp: player.hp, deckLength: player.deck.length })) ?? []
  })
  for (const [index, player] of players.entries()) {
    const chosen = chosenIds.includes(player.id)
    expect(player.hp).toBe(hpBefore[index]! + (chosen ? 1 : 0))
    expect(player.deckLength).toBe(deckBefore[index]! + (chosen ? 2 : 0))
  }
})

function devourTieGame() {
  const game = createVisibleGame(createMultiPlayerScenario(
    ['jian', 'brama', 'xaxos'], 'prince_of_gluttons', 'standard', 551,
    {
      mode: 'manual',
      slots: [
        'diamond_cluster', 'searing_ruby', 'burning_opal',
        'mages_talisman', 'book_of_before',
        'planar_insight', 'arcane_nexus', 'chaos_arc', 'wildfire_whip',
      ],
    },
  ))
  game.currentTurn = 'nemesis'
  game.currentPhase = 'nemesis_main'
  game.nemesis.playArea = []
  game.nemesis.deck = ['slaughter']
  game.nemesis.deckInstanceIds = undefined
  let started = false
  for (let step = 0; step < 30; step += 1) {
    const decision = game.pendingDecision
    if (decision?.kind === 'select_market_pile') return game
    if (decision) {
      if (decision.kind === 'confirm_nemesis_draw') {
        answerCurrent(game, { kind: 'confirm_nemesis_draw', accepted: true })
      } else if (decision.kind === 'confirm_nemesis_effect') {
        answerCurrent(game, { kind: 'confirm_nemesis_effect', accepted: true })
      } else if (decision.kind === 'await_card_motions') {
        answerCurrent(game, { kind: 'await_card_motions', accepted: true })
      } else {
        throw new Error(`Unexpected Devour decision: ${decision.kind}`)
      }
      continue
    }
    if (started && !game.nemesisResolution) break
    advanceNemesisTurn(game)
    started = true
  }
  throw new Error('Prince of Gluttons did not pause for the Devour tie choice')
}

test('Prince of Gluttons Devour tie offers both tied supply piles and applies the selection', async ({ page }) => {
  const game = devourTieGame()
  const first = game.players[0]!
  const decision = game.pendingDecision
  expect(decision?.kind).toBe('select_market_pile')
  if (decision?.kind !== 'select_market_pile') throw new Error('Expected a market choice')
  const candidateIds = decision.candidates.map(candidate => candidate.cardId).sort()
  expect(candidateIds).toEqual(['diamond_cluster', 'searing_ruby'])
  const diamondBefore = game.market.piles.find(pile => pile.cardId === 'diamond_cluster')!.remaining
  const rubyBefore = game.market.piles.find(pile => pile.cardId === 'searing_ruby')!.remaining
  game.currentTurn = first.id
  game.currentPhase = 'main'

  await page.goto('/?lang=en')
  await injectGameState(page, game, { phase: 'main', selectedPlayer: first.id })

  const diamondPile = page.locator('[data-supply-card-id="diamond_cluster"]')
  const rubyPile = page.locator('[data-supply-card-id="searing_ruby"]')
  await expect(diamondPile).toHaveClass(/decision-market-choice/)
  await expect(rubyPile).toHaveClass(/decision-market-choice/)

  await rubyPile.click()

  await expect.poll(async () => page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const current = useGame().state.game
    if (!current) return null
    const diamond = current.market.piles.find(pile => pile.cardId === 'diamond_cluster')!
    const ruby = current.market.piles.find(pile => pile.cardId === 'searing_ruby')!
    return {
      diamond: diamond.remaining,
      ruby: ruby.remaining,
      devouredTop: current.nemesis.strikeDeck.slice(0, 2),
      pending: current.pendingDecision?.kind ?? null,
    }
  })).toEqual({
    diamond: diamondBefore,
    ruby: rubyBefore - 2,
    devouredTop: ['searing_ruby', 'searing_ruby'],
    pending: null,
  })
})
