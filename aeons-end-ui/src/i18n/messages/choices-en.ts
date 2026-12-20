import type { Message, MessageParams } from './en'

export const choicesEn = {
  'engine.prompt.choosePlayerToGainCorruption': 'Choose a player to gain Corruption(s)',
  'engine.prompt.chooseDifferentPlayerToGainCorruption': (p: MessageParams) => `Choose a different player to gain Corruption(s) (${p.current}/${p.total})`,
  'engine.prompt.choosePlayerToGainCorruptionProgress': (p: MessageParams) => `Choose a player to gain a Corruption (${p.current}/${p.total})`,
  'engine.prompt.choosePlayerToGainCorruptionAndShuffle': 'Choose a player to gain a Corruption and shuffle their discard pile',
  'engine.prompt.resolveCorruptionBeforeCasting': 'Choose a Corruption in hand to resolve before Casting',
  'engine.prompt.resolveCorruptionDrawnThisTurn': 'Choose a Corruption drawn this turn to resolve',
  'engine.prompt.choosePlayerToDestroyBreach': 'Choose a player to destroy one of their Breaches',
  'engine.prompt.chooseMageBreachToDestroy': (p: MessageParams) => `Choose a ${p.mage} Breach to destroy`,
  'engine.prompt.chooseBreachToDestroy': 'Choose a Breach to destroy',
  'engine.prompt.chooseHandCardToPlaceOnOwnDeck': 'Choose a card in hand to place on top of your deck',
  'engine.prompt.choosePlayerToPlaceCardOnAllyDeck': 'Choose a player to place a card on an ally’s deck',
  'engine.prompt.chooseMageAllyToReceiveCardOnDeck': (p: MessageParams) => `Choose an ally of ${p.mage} to receive a card on top of their deck`,
  'engine.prompt.chooseHandCardToPlaceOnAllyDeck': 'Choose a card in hand to place on top of an ally’s deck',
  'engine.prompt.choosePlayerWithMostCrystals': 'Choose a player with the most Crystals in hand',
  'engine.prompt.chooseCardsCostingTwoAetherToDiscard': (p: MessageParams) => `Choose ${p.count} card(s) costing 2 Aether or more to discard`,
  'engine.prompt.choosePlayerToShuffleHandIntoDeck': 'Choose a player to shuffle their hand into their deck',
  'engine.prompt.choosePlayerWithMostOpenedBreaches': 'Choose a player with the most opened Breaches',
  'engine.prompt.obliterateChoice': (p: MessageParams) => `${p.mage}: destroy four cards in hand or suffer 4 damage`,
  'engine.prompt.obliterateDestroyFour': 'Destroy four cards in hand',
  'engine.prompt.obliterateSufferFour': 'Suffer 4 damage',
  'engine.prompt.lookAtTopCardMayDestroy': (p: MessageParams) => `Look at ${p.card} on top of your deck. You may destroy it.`,
} as const satisfies Record<string, Message>

export type ChoiceMessageKey = keyof typeof choicesEn
