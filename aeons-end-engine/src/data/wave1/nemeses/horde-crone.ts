import type { CardEffect, CardEffectBlock, CardEffectCondition, EffectAmount, EffectComparison, NemesisCardDef, NemesisDef } from '../../../types'
import { buildTieredNemesisDeck } from './cards'

type Tier = 1 | 2 | 3
const noEffects: CardEffectBlock[] = []
const immediate = (...effects: CardEffect[]) => [{ trigger: 'immediately' as const, effects }]
const persistent = (...effects: CardEffect[]) => [{ trigger: 'persistent' as const, effects }]
const powerResolved = (...effects: CardEffect[]) => [{ trigger: 'power_resolved' as const, effects }]
const unleash = (amount = 1, trackPlacedMinions = false): CardEffect => ({
  kind: 'unleash', amount, ...(trackPlacedMinions ? { trackPlacedMinions: true } : {}),
})

function makeNemesisCard(
  id: string,
  name: string,
  type: NemesisCardDef['type'],
  tier: NemesisCardDef['tier'],
  extra: Pick<NemesisCardDef, 'life' | 'power'> = {},
): NemesisCardDef {
  return { id, name, type, tier, cost: 0, set: 'wave1_horde_crone', effects: noEffects, ...extra }
}

const troggCount = (
  tag: string,
  comparison: EffectComparison,
  count: number,
): CardEffectCondition => ({ kind: 'minion_in_play_count', minionTags: [tag], comparison, count })

const perTrogg = (amountPerCard: number): EffectAmount => ({
  kind: 'per_minion_in_play', minionTags: ['trogg'], base: 0, amountPerCard,
})

const troggCard = (tag: 'orp' | 'yud' | 'zom', effects: CardEffect[]): Pick<
  NemesisCardDef, 'minionTag' | 'increasedDifficultyLifeBonus' | 'returnToSpecificDiscardOnDefeat' | 'discardToSpecificDiscard' | 'nemesisEffects'
> => ({
  minionTag: tag,
  increasedDifficultyLifeBonus: 1,
  returnToSpecificDiscardOnDefeat: true,
  discardToSpecificDiscard: true,
  nemesisEffects: immediate(...effects),
})

export const HORDE_CRONE_TROGG_CARDS: Record<string, NemesisCardDef> = {
  orp: {
    ...makeNemesisCard('orp', 'Orp', 'minion', 0, { life: 2 }),
    ...troggCard('orp', [
    {
      kind: 'conditional',
      condition: troggCount('orp', 'equals', 2),
      effects: [{ kind: 'deal_damage', amount: 2, target: 'gravehold' }],
    },
    {
      kind: 'conditional',
      condition: troggCount('orp', 'equals', 3),
      effects: [{ kind: 'deal_damage', amount: 3, target: 'gravehold' }],
    },
    {
      kind: 'conditional',
      condition: troggCount('orp', 'at_least', 4),
      effects: [
        { kind: 'deal_damage', amount: 5, target: 'gravehold' },
        { kind: 'discard_minion', amount: 'all', minionTags: ['orp'] },
      ],
    },
    ]),
  },
  yud: {
    ...makeNemesisCard('yud', 'Yud', 'minion', 0, { life: 2 }),
    ...troggCard('yud', [
    {
      kind: 'conditional',
      condition: troggCount('yud', 'equals', 2),
      effects: [{ kind: 'deal_player_damage', amount: 2, target: 'any_player' }],
    },
    {
      kind: 'conditional',
      condition: troggCount('yud', 'equals', 3),
      effects: [{ kind: 'deal_player_damage', amount: 3, target: 'any_player' }],
    },
    {
      kind: 'conditional',
      condition: troggCount('yud', 'at_least', 4),
      effects: [
        { kind: 'deal_player_damage', amount: 4, target: 'any_player', selection: 'lowest_hp' },
        { kind: 'discard_minion', amount: 'all', minionTags: ['yud'] },
      ],
    },
    ]),
  },
  zom: {
    ...makeNemesisCard('zom', 'Zom', 'minion', 0, { life: 2 }),
    ...troggCard('zom', [
    {
      kind: 'conditional',
      condition: troggCount('zom', 'equals', 2),
      effects: [{ kind: 'deal_player_damage', amount: 1, target: 'any_player', selection: 'lowest_hp' }],
    },
    {
      kind: 'conditional',
      condition: troggCount('zom', 'equals', 3),
      effects: [{
        kind: 'discard_cards', source: 'hand', amount: 3, target: 'any_player',
        targetAvailability: 'full_or_max',
      }],
    },
    {
      kind: 'conditional',
      condition: troggCount('zom', 'at_least', 4),
      effects: [
        { kind: 'deal_damage', amount: perTrogg(1), target: 'gravehold' },
        { kind: 'discard_minion', amount: 'all', minionTags: ['zom'] },
      ],
    },
    ]),
  },
}

export const HORDE_CRONE_UNIQUE_CARDS: Record<string, NemesisCardDef> = {
  crushing_masses: {
    ...makeNemesisCard('crushing_masses', 'Crushing Masses', 'power', 1, { power: 2 }),
    nemesisEffects: powerResolved({
      kind: 'conditional',
      condition: { kind: 'minion_in_play_count', minionTags: ['trogg'], comparison: 'equals', count: 0 },
      effects: [unleash(2)],
      elseEffects: [{ kind: 'deal_damage', amount: perTrogg(2), target: 'gravehold' }],
    }),
  },
  night_raid: {
    ...makeNemesisCard('night_raid', 'Night Raid', 'attack', 1),
    nemesisEffects: immediate(unleash(2), { kind: 'discard_minion', amount: 1, minionTags: ['trogg'] }),
  },
  overwhelm: {
    ...makeNemesisCard('overwhelm', 'Overwhelm', 'attack', 1),
    nemesisEffects: immediate(unleash(), {
      kind: 'discard_cards_collectively', amount: perTrogg(1), source: 'hand', cardType: 'gem',
    }),
  },
  horde_hybrid: {
    ...makeNemesisCard('horde_hybrid', 'Horde Hybrid', 'minion', 2, { life: 7 }),
    nemesisEffects: immediate(unleash(), { kind: 'become_trogg_and_resolve' }),
  },
  rabid_hysteria: {
    ...makeNemesisCard('rabid_hysteria', 'Rabid Hysteria', 'power', 2, { power: 2 }),
    nemesisEffects: [
      ...immediate(unleash(2)),
      ...powerResolved({ kind: 'deal_player_damage', amount: perTrogg(1), target: 'any_player' }),
    ],
  },
  servitude_to_evil: {
    ...makeNemesisCard('servitude_to_evil', 'Servitude to Evil', 'power', 2, { power: 2 }),
    toDiscard: { costs: [{ kind: 'spend_aether', amount: 7 }] },
    nemesisEffects: powerResolved(
      unleash(4),
      { kind: 'discard_minion', amount: 2, minionTags: ['trogg'] },
    ),
  },
  besiege: {
    ...makeNemesisCard('besiege', 'Besiege', 'attack', 3),
    nemesisEffects: immediate(
      unleash(2),
      { kind: 'unleash_until_minion_count', minionTags: ['trogg'], targetCount: 4 },
    ),
  },
  underworld_totem: {
    ...makeNemesisCard('underworld_totem', 'Underworld Totem', 'minion', 3, { life: 12 }),
    nemesisEffects: [
      ...immediate(unleash(2)),
      ...persistent(unleash(2)),
    ],
  },
  wreak_havoc: {
    ...makeNemesisCard('wreak_havoc', 'Wreak Havoc', 'attack', 3),
    nemesisEffects: immediate(
      unleash(2, true),
      { kind: 'resolve_placed_trogg_effects_again' },
    ),
  },
}

export const HORDE_CRONE_UNIQUE_CARDS_BY_TIER: Record<Tier, string[]> = {
  1: ['crushing_masses', 'night_raid', 'overwhelm'],
  2: ['horde_hybrid', 'rabid_hysteria', 'servitude_to_evil'],
  3: ['besiege', 'underworld_totem', 'wreak_havoc'],
}

export const HORDE_CRONE_CARDS: Record<string, NemesisCardDef> = {
  ...HORDE_CRONE_UNIQUE_CARDS,
  ...HORDE_CRONE_TROGG_CARDS,
}

export function buildHordeCroneTroggDeck(random: () => number = Math.random): string[] {
  const deck = [
    'orp', 'orp', 'orp', 'orp',
    'yud', 'yud', 'yud', 'yud',
    'zom', 'zom', 'zom', 'zom',
  ]
  for (let index = deck.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[deck[index], deck[swapIndex]] = [deck[swapIndex]!, deck[index]!]
  }
  return deck
}

export const hordeCrone: NemesisDef = {
  type: 'horde_crone',
  name: 'Horde-Crone',
  wave: 1,
  hp: 60,
  difficultyLevel: 6,
  uniqueCardIdsByTier: HORDE_CRONE_UNIQUE_CARDS_BY_TIER,
  basicCardsPerTier: { 1: 3, 2: 5, 3: 7 },
  strikeCardIds: [],
  startingCounters: {},
  standardRules: {},
  increasedDifficultyRules: {},
  rulesModuleId: 'horde_crone',
  deckBuilder: (random?: () => number) => buildTieredNemesisDeck(hordeCrone, random),
  specificDeckBuilder: buildHordeCroneTroggDeck,
  specificDeckName: 'Trogg deck',
}
