import type { CardDef, CardEffect, CardEffectBlock, NemesisCardDef, NemesisDef } from '../../../types'
import { buildTieredNemesisDeck } from './cards'

type Tier = 1 | 2 | 3
const noEffects: CardEffectBlock[] = []
const immediate = (...effects: CardEffect[]) => [{ trigger: 'immediately' as const, effects }]
const persistent = (...effects: CardEffect[]) => [{ trigger: 'persistent' as const, effects }]
const powerResolved = (...effects: CardEffect[]) => [{ trigger: 'power_resolved' as const, effects }]

function makeNemesisCard(id: string, name: string, type: NemesisCardDef['type'], tier: Tier, extra: Pick<NemesisCardDef, 'life' | 'power'> = {}): NemesisCardDef {
  return { id, name, type, tier, cost: 0, set: 'wave1_crooked_mask', effects: noEffects, ...extra }
}

const corruptionCard = (id: string, name: string, effects: CardEffect[]): CardDef => ({
  id, name, type: 'corruption', cost: 0, set: 'wave1_crooked_mask_corruption',
  effects: [{ trigger: { kind: 'on_play' }, effects }],
})

export const CROOKED_MASK_CORE_UNIQUE_CARDS: Record<string, NemesisCardDef> = {
  burden: { ...makeNemesisCard('burden', 'Burden', 'attack', 1), nemesisEffects: immediate({ kind: 'gain_corruptions_collectively', amount: 2, destination: 'deck_top' }, { kind: 'focus_breach', target: 'any_player' }) },
  corrupter: { ...makeNemesisCard('corrupter', 'Corrupter', 'minion', 1, { life: 6 }), onDamage: [{ kind: 'gain_corruptions', amount: 1, target: 'self', destination: 'deck_top' }], nemesisEffects: persistent({ kind: 'deal_damage', amount: 1, target: 'gravehold' }) },
  tempt: { ...makeNemesisCard('tempt', 'Tempt', 'attack', 1), nemesisEffects: immediate({ kind: 'tempt_highest_crystals' }) },
  pain_sower: { ...makeNemesisCard('pain_sower', 'Pain Sower', 'minion', 2, { life: 11 }), nemesisEffects: persistent({ kind: 'deal_player_damage', amount: 2, target: 'any_player' }, { kind: 'focus_breach', target: 'ally' }) },
  twisting_madness: { ...makeNemesisCard('twisting_madness', 'Twisting Madness', 'power', 2, { power: 2 }), nemesisEffects: powerResolved({ kind: 'gain_life', amount: 3, target: 'gravehold' }, { kind: 'gain_life', amount: 13, target: 'nemesis' }), toDiscard: { costs: [{ kind: 'discard_cards', source: 'hand', amount: 4, drawAfter: 1 }] } },
  vex: { ...makeNemesisCard('vex', 'Vex', 'attack', 2), nemesisEffects: immediate({ kind: 'discard_nemesis_top_cards', amount: 2, graveholdDamagePerTierThree: 4 }) },
  afflict_crooked_mask: { ...makeNemesisCard('afflict_crooked_mask', 'Afflict (Crooked Mask)', 'attack', 3), nemesisEffects: immediate({ kind: 'afflict_two_players_with_corruptions', corruptionAmount: 2 }) },
  bedlam_sage: { ...makeNemesisCard('bedlam_sage', 'Bedlam Sage', 'minion', 3, { life: 14 }), nemesisEffects: persistent({ kind: 'gain_life', amount: 2, target: 'gravehold' }, { kind: 'deal_player_damage', amount: 3, target: 'any_player', selection: 'highest_hp' }) },
  ruin_priest: { ...makeNemesisCard('ruin_priest', 'Ruin Priest', 'minion', 3, { life: 17 }), nemesisEffects: persistent({ kind: 'discard_noncorruptions_and_gain_corruptions', discardAmount: 3, corruptionAmount: 3, destination: 'hand', targetAvailability: 'full_or_max' }) },
}

export const CROOKED_MASK_CORE_UNIQUE_CARDS_BY_TIER: Record<Tier, string[]> = {
  1: ['burden', 'corrupter', 'tempt'],
  2: ['pain_sower', 'twisting_madness', 'vex'],
  3: ['afflict_crooked_mask', 'bedlam_sage', 'ruin_priest'],
}

export const CROOKED_MASK_CORE_CORRUPTION_CARDS: Record<string, CardDef> = {
  blind_abandon: corruptionCard('blind_abandon', 'Blind Abandon', [{ kind: 'deal_player_damage', amount: 1, target: 'self' }, { kind: 'choose_optional', prompt: 'You may destroy a non-Corruption card in hand', promptKey: 'engine.wave9.blindAbandonBtb.prompt', skipIfUnavailable: true, effects: [{ kind: 'destroy_cards', source: 'hand', minAmount: 1, maxAmount: 1, cardTypes: ['gem', 'relic', 'spell', 'treasure'] }] }]),
  contagion: corruptionCard('contagion', 'Contagion', [{ kind: 'deal_player_damage', amount: 1, target: 'self' }, { kind: 'return_cards_to_hand', source: 'discard', amount: 1, minAmount: 1, cardTypes: ['gem', 'relic', 'spell', 'treasure', 'corruption'], maxCost: 0 }]),
  delirium_veil: corruptionCard('delirium_veil', 'Delirium Veil', [{ kind: 'deal_damage', amount: 2, target: 'gravehold' }, { kind: 'focus_breach', target: 'self' }]),
  dire_wisdom: corruptionCard('dire_wisdom', 'Dire Wisdom', [{ kind: 'gain_card_from_market', cardType: 'spell' }, { kind: 'gain_corruptions', amount: 3, target: 'self', destination: 'deck_top' }]),
  endless_hunger: corruptionCard('endless_hunger', 'Endless Hunger', [{ kind: 'deal_damage', amount: 3, target: 'gravehold' }, { kind: 'gain_life', amount: 2, target: 'self' }]),
  fever_of_war: corruptionCard('fever_of_war', 'Fever of War', [{ kind: 'deal_player_damage', amount: 1, target: 'self' }, { kind: 'deal_damage', amount: 2, target: 'nemesis_or_minion' }]),
  grim_sight: corruptionCard('grim_sight', 'Grim Sight', [{ kind: 'deal_damage', amount: 2, target: 'gravehold' }, { kind: 'look_at_top_card_may_destroy' }]),
  insatiable_avarice: corruptionCard('insatiable_avarice', 'Insatiable Avarice', [{ kind: 'deal_player_damage', amount: 2, target: 'self' }, { kind: 'gain_least_expensive_card', cardType: 'gem', destination: 'hand', withoutGainTriggers: true }]),
  lust_for_power: corruptionCard('lust_for_power', 'Lust for Power', [{ kind: 'deal_player_damage', amount: 1, target: 'self' }, { kind: 'gain_charge', amount: 1, target: 'self' }]),
  nothingness: corruptionCard('nothingness', 'Nothingness', [{ kind: 'discard_noncorruption_cards', amount: 2 }, { kind: 'deal_player_damage', amount: 2, target: 'self' }, { kind: 'shuffle_turn_order_card', damage: 0, target: 'any_player' }]),
  reckless_might: corruptionCard('reckless_might', 'Reckless Might', [{ kind: 'gain_card_from_market', cardType: 'relic', destination: 'deck_top' }, { kind: 'deal_player_damage_by_last_selected_cost', divisor: 2, roundUp: true, target: 'self' }]),
}

export const CROOKED_MASK_CORE_CARDS: Record<string, NemesisCardDef | CardDef> = {
  ...CROOKED_MASK_CORE_UNIQUE_CARDS,
  ...CROOKED_MASK_CORE_CORRUPTION_CARDS,
}

const corruptionIds = Object.keys(CROOKED_MASK_CORE_CORRUPTION_CARDS)
function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1))
    ;[result[index], result[swap]] = [result[swap]!, result[index]!]
  }
  return result
}

export const crookedMaskCore: NemesisDef = {
  type: 'crooked_mask_core',
  name: 'Crooked Mask',
  wave: 1,
  hp: 70,
  difficultyLevel: 5,
  uniqueCardIdsByTier: CROOKED_MASK_CORE_UNIQUE_CARDS_BY_TIER,
  basicCardsPerTier: { 1: 3, 2: 5, 3: 7 },
  strikeCardIds: [],
  startingCounters: {},
  standardRules: {},
  increasedDifficultyRules: {},
  rulesModuleId: 'crooked_mask',
  deckBuilder: (random?: () => number) => buildTieredNemesisDeck(crookedMaskCore, random),
  corruptionDeckBuilder: (random?: () => number) => shuffled(corruptionIds, random),
}
