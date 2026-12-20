import type { Message } from './en'

export const nemesisErrorsEn = {
  'log.nemesisError.noSupplyDevour': 'No supply pile can be Devoured',
  'log.nemesisError.notNemesisTurn': 'It is not the Nemesis turn',
  'log.nemesisError.noPendingToDiscard': 'No pending To Discard action',
  'log.nemesisError.powerNoLongerDiscardable': 'The Power card can no longer be discarded',
  'log.nemesisError.toDiscardCostUnpayable': 'The To Discard cost can no longer be paid',
  'log.nemesisError.spellRequirementUnavailable': 'The To Discard spell requirement is no longer available',
  'log.nemesisError.cardRequirementUnavailable': 'The To Discard card requirement is no longer available',
  'log.nemesisError.resolvePendingFirst': 'Resolve the pending action first',
  'log.nemesisError.powerNotDiscardableNow': 'This Power cannot be discarded right now',
} as const satisfies Record<string, Message>
