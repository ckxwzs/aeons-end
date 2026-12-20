import type { Message, MessageParams } from './en'

export const decisionHelpEn = {
  'decision.help.fallback': 'Follow the highlighted choices to continue.',
  'decision.help.chooseOne': (p: MessageParams) => (Number(p.count) === 1
    ? 'Only one option is available; choose it to continue.'
    : `Choose exactly one of ${p.count} options; the result resolves immediately.`),
  'decision.help.chooseOptional': 'This step is optional: choose the accepting option to apply the effect, or skip to decline it.',
  'decision.help.chooseTokenAmount': (p: MessageParams) => `Choose a whole number of Pulse tokens from ${p.min} to ${p.max} (${p.available} available)${Number(p.min) === 0 ? '; choosing 0 spends none' : ''}. Confirm if prompted.`,
  'decision.help.selectCardsExact': (p: MessageParams) => `Select exactly ${p.count} card(s)${Number(p.reorderable) ? ', in the order you want' : ''}. Confirm if prompted.`,
  'decision.help.selectCardsRange': (p: MessageParams) => `Select between ${p.min} and ${p.max} card(s); at least ${p.min} ${Number(p.min) === 1 ? 'is' : 'are'} required${Number(p.reorderable) ? '; you can reorder the selected cards before confirming' : ''}.`,
  'decision.help.selectCardsOptional': (p: MessageParams) => (Number(p.max) === 0
    ? 'No card is available. Skip to continue.'
    : `Optional: select up to ${p.max} card(s), or skip the selection${Number(p.reorderable) ? '; selected cards can be reordered' : ''}.`),
  'decision.help.distributeCards': (p: MessageParams) => `Assign all ${p.cards} card(s) to the listed players before confirming; each card goes to ${p.destination === 'deck_top' ? 'the top of that player’s deck' : 'that player’s discard pile'}.`,
  'decision.help.placeSpecificDeckCard': (p: MessageParams) => `Choose one of the remaining ${p.count} revealed card(s), then place it on the top or bottom of the Mage-specific deck.`,
  'decision.help.selectPreppedSpell': (p: MessageParams) => {
    if (Number(p.repeat)) return 'Confirm the same prepped spell again to cast it a second time.'
    return Number(p.allowSkip)
      ? `Choose one of ${p.count} prepped spell(s) to cast, or skip to cast none.`
      : `Choose one of ${p.count} prepped spell(s) to cast; this selection is required.`
  },
  'decision.help.selectBreach': (p: MessageParams) => {
    if (p.action === 'focus') return `Choose one of ${p.count} Breach(es) to Focus.`
    if (p.action === 'attach') return `Choose one of ${p.count} Breach(es) to attach this card to.`
    return `Choose one of ${p.count} eligible Breach(es).`
  },
  'decision.help.selectConjureBreach': 'Choose an eligible Breach to prepare the conjured spell, or skip to return it to the top of the deck.',
  'decision.help.selectExhaustBreach': 'Choose which Breach to destroy for this exhaustion step; the selection is required.',
  'decision.help.selectPreppedSpells': (p: MessageParams) => {
    const rule = Number(p.min) === Number(p.max) && Number(p.min) > 0
      ? `Select exactly ${p.min} prepped spell(s)`
      : Number(p.min) === 0
        ? `Optional: select up to ${p.max} prepped spell(s), or skip the selection`
        : `Select between ${p.min} and ${p.max} prepped spell(s); at least ${p.min} ${Number(p.min) === 1 ? 'is' : 'are'} required`
    return `${rule}${Number(p.confirmSelection) ? '; then press Confirm to resolve the selection' : ''}.`
  },
  'decision.help.selectCollectiveCards': (p: MessageParams) => {
    if (Number(p.repeat)) return 'Confirm the highlighted spell again to cast it a second time.'
    if (Number(p.min) === Number(p.max) && Number(p.min) > 0) return `Select exactly ${p.min} card(s) for this collective effect. Confirm if prompted.`
    if (Number(p.min) === 0) return `Optional: select up to ${p.max} card(s) for this collective effect, or skip the selection.`
    return `Select between ${p.min} and ${p.max} card(s) for this collective effect; at least ${p.min} ${Number(p.min) === 1 ? 'is' : 'are'} required.`
  },
  'decision.help.selectLifeTarget': (p: MessageParams) => `Choose one of ${p.count} characters to receive the life change; only the selected target is affected.`,
  'decision.help.selectPlayerTarget': (p: MessageParams) => {
    const details = [
      Number(p.damage) ? 'the damage each player would suffer is shown on their option' : '',
      Number(p.discard) ? 'the chosen player must follow the discard prompt' : '',
    ].filter(Boolean)
    return `Choose one of ${p.count} eligible player(s)${details.length ? `: ${details.join('; ')}` : ''}; only one player can be chosen.`
  },
  'decision.help.confirmOracleTarget': 'Confirm to keep targeting the Nemesis, or cancel to choose another damage target.',
  'decision.help.selectMarketPile': (p: MessageParams) => `Choose one of ${p.count} listed supply piles; this selection is required.`,
  'decision.help.selectSetupDevourPile': (p: MessageParams) => `Choose a supply pile to Devour; ${p.remaining} choice(s) remain, including this one.`,
  'decision.help.selectSetupExiledPile': 'Choose one of the highest-cost supply piles to start the Exiled pile.',
  'decision.help.selectSetupSupplyReplacement': (p: MessageParams) => `Choose a supply pile to replace with the replacement card${Number(p.more) ? '; another replacement follows' : ''}.`,
  'decision.help.reorderTurnOrder': (p: MessageParams) => `Drag all ${p.count} revealed turn-order cards into the order you want; every card must be used exactly once.`,
  'decision.help.selectTurnOrderCard': (p: MessageParams) => `Choose one of ${p.count} player turn-order cards in the discard pile to shuffle back into the turn-order deck.`,
  'decision.help.confirmTurnOrderReveal': 'Confirm to reveal the top card of the turn-order deck and continue.',
  'decision.help.chooseTurnOrderPosition': 'Place the revealed turn-order card on top of the turn-order deck or on the bottom.',
  'decision.help.confirmNemesisDraw': (p: MessageParams) => (p.source === 'specific_deck'
    ? 'Reveal the drawn Nemesis specific card, then confirm to resolve its effect.'
    : 'Reveal the drawn Nemesis card, then confirm to continue.'),
  'decision.help.confirmNemesisPower': 'Confirm to advance the countdown. The Power effect resolves when the last Power token is removed.',
  'decision.help.confirmNemesisPersistent': 'Confirm to resolve this Nemesis persistent effect.',
  'decision.help.confirmNemesisEffect': 'Confirm to resolve this Nemesis card’s effect.',
  'decision.help.confirmRevealedCard': 'Confirm to resolve the revealed card’s effect and continue.',
  'decision.help.confirmPreppedEffect': 'Confirm to resolve the highlighted prepped spell’s effect.',
  'decision.help.confirmPlayerCardEffect': 'Confirm to resolve the highlighted triggered card’s effect.',
  'decision.help.selectDamageTarget': (p: MessageParams) => `Choose one of ${p.count} eligible enemies to receive the damage; only the listed targets can be chosen.`,
  'decision.help.allocateDividedDamage': (p: MessageParams) => (p.mode === 'players'
    ? `Assign all ${p.total} damage among the players: left-click adds 1 damage and right-click removes 1. Every point must be assigned before you can resolve.`
    : `Review the ${p.total} damage assigned among the enemies: left-click adds 1 damage and right-click removes 1. Every point must stay assigned before you resolve.`),
  'decision.help.nemesisPowerCost': 'Select the cards used to pay this Nemesis Power card’s To Discard cost; completing the payment discards the Power card.',
  'decision.help.awaitCardMotions': 'Waiting for cards to finish moving; no choice is needed.',
} as const satisfies Record<string, Message>

export type DecisionHelpKey = keyof typeof decisionHelpEn
