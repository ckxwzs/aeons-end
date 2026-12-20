import type { GameState } from '../types'
import { isSeed } from './random'

export const CURRENT_SAVE_FORMAT_VERSION = 4

/** Return an independent, migrated game without mutating the stored source. */
export function migrateGameState(game: GameState): GameState {
  const migrated = JSON.parse(JSON.stringify(game)) as GameState
  // Legacy saves already contain their decks. Seed only future draws; never reshuffle here.
  if (!isSeed(migrated.seed)) migrated.seed = isSeed(migrated.scenario?.seed) ? migrated.scenario.seed : 0
  if (!isSeed(migrated.rngState)) migrated.rngState = migrated.seed
  normalizeRemnantRiftBreaches(migrated)
  return migrated
}

/** Normalize legacy Remnant Rift setup and focus progress. */
function normalizeRemnantRiftBreaches(game: GameState): void {
  const rules = [
    {
      index: 3,
      focusToOpen: 3,
      directions: ['south', 'west', 'north'] as const,
      openDirection: 'north' as const,
    },
    {
      index: 4,
      focusToOpen: 2,
      directions: ['west', 'north'] as const,
      openDirection: 'north' as const,
    },
  ]
  for (const player of game.players) {
    if (player.mageType !== 'remnant') continue
    for (const rule of rules) {
      const breach = player.breaches.find(candidate => candidate.index === rule.index && candidate.special === 'rift')
      if (!breach || breach.present === false) continue
      const focusCount = Math.max(0, Math.floor(breach.focusCount ?? (breach.opened ? rule.focusToOpen : 0)))
      breach.focusToOpen = rule.focusToOpen
      breach.focusCount = Math.min(focusCount, rule.focusToOpen)
      breach.opened = breach.focusCount >= rule.focusToOpen
      if (breach.opened) {
        breach.focusDirection = rule.openDirection
      } else {
        breach.focusDirection = rule.directions[breach.focusCount] ?? rule.directions[0]
      }
    }
  }
}
