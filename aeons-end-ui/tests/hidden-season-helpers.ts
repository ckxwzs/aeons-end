import type { Page } from '@playwright/test'
import { WAVE1_BASIC_NEMESIS_CARDS_BY_TIER } from '../../aeons-end-engine/src/data'
import { createGame } from '../../aeons-end-engine/src/engine'
import type { GameState, MarketSetupConfig, ScenarioConfig } from '../../aeons-end-engine/src/types'

export function visibleBasicPool(): Record<1 | 2 | 3, string[]> {
  return {
    1: [...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[1]],
    2: [...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[2]],
    3: [...WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[3]],
  }
}

export function withVisibleBasics<T extends ScenarioConfig>(scenario: T): T {
  scenario.basicNemesisPool = visibleBasicPool()
  scenario.includeTrinketDeck = false
  return scenario
}

export function createVisibleGame(
  scenario: ScenarioConfig,
  options: { includeTrinketDeck?: boolean } = {},
): GameState {
  withVisibleBasics(scenario)
  if (options.includeTrinketDeck !== undefined) scenario.includeTrinketDeck = options.includeTrinketDeck
  return createGame(scenario)
}

export async function startGameWithMages(
  page: Page,
  mages: string[],
  nemesis = 'rageborne',
  marketSetup?: MarketSetupConfig,
  options: { clearStorage?: boolean } = {},
): Promise<void> {
  if (options.clearStorage !== false) {
    await page.goto('/')
    await page.evaluate(() => localStorage.clear())
    await page.reload()
  }
  await page.evaluate(async payload => {
    const { newGame } = await import('/src/game/useGame.ts')
    newGame(
      payload.mages[0] ?? 'jian',
      payload.mages[1] ?? payload.mages[0] ?? 'jian',
      payload.nemesis,
      'standard',
      payload.marketSetup,
      { mageTypes: payload.mages },
    )
  }, { mages, nemesis, marketSetup })
}

export async function injectGameState(
  page: Page,
  game: GameState,
  options: { phase?: string; selectedPlayer?: string; discardRemaining?: string[] } = {},
): Promise<void> {
  const selectedPlayer = options.selectedPlayer ?? game.players[0]!.id
  await page.evaluate(async payload => {
    const { useGame } = await import('/src/game/useGame.ts')
    const api = useGame()
    api.state.game = payload.game
    api.state.phase = payload.phase
    api.state.selectedPlayer = payload.selectedPlayer
    api.state.discardRemaining = payload.discardRemaining
    api.state.prepTarget = null
    api.state.activeSaveId = null
  }, {
    game,
    phase: options.phase ?? 'main',
    selectedPlayer,
    discardRemaining: options.discardRemaining ?? [],
  })
}
