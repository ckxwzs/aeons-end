import type { Message, MessageParams as P } from './en'

export const powerCostEn = {
  'log.powerCost.spendAether': (p: P) => `Spent ${p.amount} Aether to discard ${p.targetCardId}`,
  'log.powerCost.loseCharge': (p: P) => `${p.player} loses ${p.amount} charge to discard ${p.targetCardId}`,
  'log.powerCost.discardCards': (p: P) => `Discarded ${p.cards} to discard ${p.targetCardId}`,
  'log.powerCost.destroyCards': (p: P) => `Destroyed ${p.cards} to discard ${p.targetCardId}`,
  'log.powerCost.drawAfter': (p: P) => `${p.player} draws ${p.amount} card${p.amount === 1 ? '' : 's'} after paying ${p.targetCardId}'s To Discard cost`,
  'log.powerCost.discardForCost': (p: P) => `Discarded ${p.cards} to pay the Power cost`,
  'log.powerCost.returned': (p: P) => `Returned ${p.targetCardId} to the bottom of the ${p.deck}`,
  'log.powerCost.discardedPower': (p: P) => `Discarded Power: ${p.targetCardId}`,
} as const satisfies Record<string, Message>
