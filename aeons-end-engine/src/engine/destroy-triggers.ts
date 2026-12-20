import { getCard } from '../data'
import type { CardEffect } from '../types'

export interface DestroyedCardTrigger {
  cardId?: string
  /** The Mage whose effect destroyed the card, when a player did so. */
  destroyedByPlayerId?: string
}

/**
 * Build the effect sequence for the "if you destroy this card in any other
 * way" text printed on a destroyed card. The destroying player is the "you".
 */
export function destroyedCardTriggerEffects(
  entries: DestroyedCardTrigger[],
  suppressOnDestroy: boolean | undefined,
  restoreContext?: CardEffect,
): CardEffect[] {
  if (suppressOnDestroy) return []
  const effects: CardEffect[] = []
  for (const entry of entries) {
    if (!entry.cardId) continue
    const trigger = getCard(entry.cardId)?.onDestroy
    if (!trigger || trigger.length === 0) continue
    effects.push({
      kind: 'restore_effect_context',
      sourcePlayerId: entry.destroyedByPlayerId,
      sourceCardOwnerId: entry.destroyedByPlayerId,
      sourceCardId: entry.cardId,
      effectPlayerId: entry.destroyedByPlayerId,
    }, ...trigger)
  }
  if (effects.length > 0 && restoreContext) effects.push(restoreContext)
  return effects
}
