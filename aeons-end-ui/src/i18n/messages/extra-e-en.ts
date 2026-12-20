import type { Message, MessageParams as P } from './en'

function breachLabels(value: string | number) {
  return String(value).split(',').map(index => `Breach ${index}`).join(' and ')
}

export const extraEEn = {
  'log.extraE.noEligibleCardsToExile': 'No eligible cards are available to Exile',
  'log.extraE.noCardsAvailableToDiscard': 'No cards available to discard',
  'log.extraE.noCardsToDiscardCollectively': 'No cards are available to discard collectively',
  'log.extraE.noEligibleCardsInDiscard': 'No eligible cards are available in the discard pile',
  'log.extraE.shuffleDiscardIntoDeck': (p: P) => `${p.player} shuffles their discard pile into their deck`,
  'log.extraE.noEligiblePreppedSpell': 'No eligible prepped spell is available',
  'log.extraE.noPreppedSpellsToDiscardCollectively': 'No prepped spells are available to discard collectively',
  'log.extraE.sourceCardUnavailableToDestroy': 'Source card is no longer available to destroy',
  'log.extraE.noCardsAvailableToDestroy': 'No cards available to destroy',
  'log.extraE.noEffectOptionAvailable': 'No effect option is currently available',
  'log.extraE.optionalEffectUnavailable': 'This optional effect is unavailable',
  'log.extraE.nextBreachActionCostReduction': (p: P) => `Next ${p.actions} breach action costs ${p.amount} less Aether`,
  'log.extraE.anySpellsPrepBreaches': (p: P) => `Any number of spells may be prepped on ${breachLabels(p.breaches)} this turn`,
  'log.extraE.upToSpellsPrepBreaches': (p: P) => `Up to ${p.limit} spells may be prepped on ${breachLabels(p.breaches)} this turn`,
  'log.extraE.anySpellsPrepEachBreach': 'Any number of spells may be prepped on each breach this turn',
  'log.extraE.upToSpellsPrepEachBreach': (p: P) => `Up to ${p.limit} spells may be prepped on each breach this turn`,
  'log.extraE.noPlayedGemToReturn': 'No played gem is available to return',
  'log.extraE.returnedCardToHand': (p: P) => `Returned ${p.targetCardId} to hand`,
  'log.extraE.noTransferSpellPending': 'No Transfer spell is pending',
  'log.extraE.noAllyTransferReturnsToOwner': 'No ally is available; the Transfer spell returns to its owner',
  'log.extraE.transferSpellReturns': (p: P) => `Transfer spell will return to ${p.player}'s hand`,
  'log.extraE.noPreppedSpellAvailable': 'No prepped spell is available',
  'log.extraE.noPreppedSpellSelected': 'No prepped spell has been selected',
  'log.extraE.selectedPreppedSpellUnavailable': 'The selected prepped spell is no longer available',
  'log.extraE.selectedCardNotSpell': 'The selected card is not a spell',
} as const satisfies Record<string, Message>
