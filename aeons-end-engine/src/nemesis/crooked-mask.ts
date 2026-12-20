import { usesIncreasedDifficulty } from '../types'
import type { GameState } from '../types'
import type { NemesisRuleModule } from './types'

/** Increased Difficulty places destroyed Corruption in a player's discard pile instead of the deck bottom. */
/** Core Box Crooked Mask and the Beyond the Breach version both use a Corruption deck. */
export function usesCorruptionDeck(type: string): boolean {
  return type === 'crooked_mask' || type === 'crooked_mask_core'
}

/** Only the Core Box version's increased difficulty sends destroyed Corruption to any player's discard pile. */
export function shouldPlaceDestroyedCorruptionInDiscard(game: GameState): boolean {
  return game.nemesis.type === 'crooked_mask_core' && usesIncreasedDifficulty(game.nemesis.difficulty)
}

/** Crooked Mask's Unleash inflicts a hidden Corruption and reshuffles that player's discard. */
export const crookedMaskRules: NemesisRuleModule = {
  id: 'crooked_mask',
  unleashEffects: [{ kind: 'gain_corruption_and_shuffle_discard' }],
}
