import { expect, test } from '@playwright/test'
import { createTwoPlayerScenario } from '../../aeons-end-engine/src/data'
import { withVisibleBasics } from './hidden-season-helpers'
import { createGame } from '../../aeons-end-engine/src/engine'
import { openSavedGames } from './helpers'

// Historical v4 schema comes from ff1b5de: save-migrations.ts had no seed/rngState
// normalization, game-persistence.ts stored saves without hotseat/replay or
// undo replayIndex, and ScenarioConfig had no seed field.
function legacyV4TwoPlayerSave() {
  const game = createGame(withVisibleBasics(createTwoPlayerScenario(['jian', 'brama'])))
  const player = game.players[0]!
  game.currentTurn = player.id
  game.currentPhase = 'main'
  game.pendingDecision = null
  game.pendingEffect = null
  player.hand = ['crystal', 'crystal', 'spark']
  player.handInstanceIds = undefined
  player.playedThisTurn = []
  player.playedThisTurnInstanceIds = undefined
  player.bonusAether = 0
  player.regularAetherSpent = 0
  player.conditionalAetherEarned = {}
  player.condAetherSpent = {}
  player.aetherTokens = 0
  player.charge = 0

  const legacyGame = JSON.parse(JSON.stringify(game))
  delete legacyGame.seed
  delete legacyGame.rngState
  delete legacyGame.scenario.seed
  delete legacyGame.scenario.basicNemesisPool

  return {
    formatVersion: 4,
    id: 'legacy-v4-two-player',
    name: 'Legacy V4 Two Player',
    mageTypes: ['jian', 'brama'],
    players: ['Jian', 'Brama'],
    nemesisDefinitionId: 'rageborne',
    nemesisType: 'Rageborne',
    round: legacyGame.round,
    turn: legacyGame.turnOrderDiscard.length,
    currentTurn: player.id,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_500_000,
    game: legacyGame,
    phase: 'main',
    selectedPlayer: player.id,
    discardRemaining: [],
    undoStack: [{
      game: JSON.parse(JSON.stringify(legacyGame)),
      phase: 'main',
      prepTarget: null,
      selectedPlayer: player.id,
      discardRemaining: [],
    }],
  }
}

test('legacy two-player v4 save restores, plays a card, and survives reload', async ({ page }) => {
  const legacySave = legacyV4TwoPlayerSave()
  expect(legacySave.game).not.toHaveProperty('seed')
  expect(legacySave.game).not.toHaveProperty('rngState')
  expect(legacySave.game.scenario).not.toHaveProperty('seed')
  expect(legacySave).not.toHaveProperty('hotseat')
  expect(legacySave).not.toHaveProperty('replay')
  expect(legacySave.undoStack[0]).not.toHaveProperty('replayIndex')

  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.addInitScript(saved => {
    const key = 'aeons-end-saves-v3'
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([saved]))
  }, legacySave)

  await page.goto('/?main-menu=1&lang=en')
  await openSavedGames(page)
  await expect(page.locator('.main-menu__save-card').filter({ hasText: 'Legacy V4 Two Player' })).toBeVisible()
  await page.locator('.main-menu__save-load').click()

  await expect(page.locator('.player-area')).toBeVisible()
  await expect.poll(() => page.evaluate(async () => (await import('/src/game/useGame.ts')).useGame().state.game?.players.length)).toBe(2)
  await expect(page.locator('.phase')).toContainText('Main Phase')
  const restored = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    return {
      playerCount: state.game?.players.length,
      scenarioId: state.game?.scenario.id,
      seed: state.game?.seed,
      rngState: state.game?.rngState,
      hand: state.game?.players[0]?.hand,
    }
  })
  expect(restored.playerCount).toBe(2)
  expect(restored.scenarioId).toBe('two_player')
  expect(restored.seed).toBe(0)
  expect(restored.rngState).toBe(0)
  expect(restored.hand?.filter(cardId => cardId === 'crystal')).toHaveLength(2)

  const handCrystals = page.locator('.hand [data-hand-card-id="crystal"]')
  await expect(handCrystals).toHaveCount(2)
  await handCrystals.first().click()
  await expect(handCrystals).toHaveCount(1)
  await expect(page.locator('.played-zone-center [data-played-card-id="crystal"]')).toBeVisible()

  await page.reload()
  await openSavedGames(page)
  await expect(page.locator('.main-menu__save-card').filter({ hasText: 'Legacy V4 Two Player' })).toBeVisible()
  await page.locator('.main-menu__save-load').click()

  await expect(page.locator('.player-area')).toBeVisible()
  await expect.poll(() => page.evaluate(async () => (await import('/src/game/useGame.ts')).useGame().state.game?.players.length)).toBe(2)
  await expect(page.locator('.phase')).toContainText('Main Phase')
  await expect(page.locator('.hand [data-hand-card-id="crystal"]')).toHaveCount(1)
  await expect(page.locator('.played-zone-center [data-played-card-id="crystal"]')).toBeVisible()
  const resumedAfterReload = await page.evaluate(async () => {
    const { useGame } = await import('/src/game/useGame.ts')
    const state = useGame().state
    return {
      hand: state.game?.players[0]?.hand,
      played: state.game?.players[0]?.playedThisTurn,
    }
  })
  expect(resumedAfterReload.hand?.filter(cardId => cardId === 'crystal')).toHaveLength(1)
  expect(resumedAfterReload.played).toContain('crystal')
})
