import type {
  CardEffect, CardEffectBlock, CardEffectCondition, EffectAmount, NemesisCardDef, NemesisDef, NemesisEffectBlock,
} from '../../../types'
import { buildTieredNemesisDeck } from './cards'

type Tier = 1 | 2 | 3

const noCardEffects: CardEffectBlock[] = []
const immediate = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'immediately', effects }]
const persistent = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'persistent', effects }]
const powerResolved = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'power_resolved', effects }]
const unleash = (amount = 1): CardEffect => ({ kind: 'unleash', amount })

const HUSK_OVERFLOW: CardEffect[] = [{ kind: 'deal_damage', amount: 1, target: 'gravehold' }]

function placeHusks(amount: number | EffectAmount): CardEffect {
  return {
    kind: 'place_sub_board_token',
    tokenId: 'husk',
    regionId: 'next_available',
    amount,
    overflow: HUSK_OVERFLOW.map(effect => ({ ...effect })),
  }
}

function swarmRange(min: number, max?: number): CardEffectCondition {
  if (max === undefined) {
    return { kind: 'sub_board_token_count', tokenId: 'husk', comparison: 'at_least', count: min }
  }
  if (min <= 0) {
    return { kind: 'sub_board_token_count', tokenId: 'husk', comparison: 'at_most', count: max }
  }
  return {
    kind: 'all_of',
    conditions: [
      { kind: 'sub_board_token_count', tokenId: 'husk', comparison: 'at_least', count: min },
      { kind: 'sub_board_token_count', tokenId: 'husk', comparison: 'at_most', count: max },
    ],
  }
}

/** Carapace Queen's Swarm keyword, reevaluated against the current husk count each trigger. */
export function carapaceQueenSwarmEffects(): CardEffect[] {
  return [{
    kind: 'choose_one',
    prompt: 'Resolve Carapace Queen Swarm',
    promptKey: 'engine.queen.swarm.prompt',
    options: [
      {
        id: 'swarm_0_3',
        label: 'Swarm (0-3 husks): Place four husks',
        labelKey: 'engine.queen.swarm.range0to3',
        condition: swarmRange(0, 3),
        autoSelectIfSoleAvailable: true,
        effects: [placeHusks(4)],
      },
      {
        id: 'swarm_4_6',
        label: 'Swarm (4-6 husks): Discard a prepped spell and place two husks',
        labelKey: 'engine.queen.swarm.range4to6',
        condition: swarmRange(4, 6),
        autoSelectIfSoleAvailable: true,
        effects: [
          { kind: 'discard_prepped_spells', amount: 1, target: 'any_player' },
          placeHusks(2),
        ],
      },
      {
        id: 'swarm_7_10',
        label: 'Swarm (7-10 husks): Gravehold suffers 5 damage',
        labelKey: 'engine.queen.swarm.range7to10',
        condition: swarmRange(7, 10),
        autoSelectIfSoleAvailable: true,
        effects: [{ kind: 'deal_damage', amount: 5, target: 'gravehold' }],
      },
      {
        id: 'swarm_11_12',
        label: 'Swarm (11-12 husks): Lowest-life player suffers 3 damage; discard a husk',
        labelKey: 'engine.queen.swarm.range11to12',
        condition: swarmRange(11, 12),
        autoSelectIfSoleAvailable: true,
        effects: [
          { kind: 'deal_player_damage', amount: 3, target: 'any_player', selection: 'lowest_hp' },
          { kind: 'remove_sub_board_tokens', tokenId: 'husk', amount: 1 },
        ],
      },
      {
        id: 'swarm_13_plus',
        label: 'Swarm (13+ husks): The players lose',
        labelKey: 'engine.queen.swarm.range13plus',
        condition: swarmRange(13),
        autoSelectIfSoleAvailable: true,
        effects: [{ kind: 'players_lose' }],
      },
    ],
  }]
}

function makeNemesisCard(
  id: string,
  name: string,
  type: NemesisCardDef['type'],
  tier: Tier,
  extra: Pick<NemesisCardDef, 'life' | 'power'> = {},
): NemesisCardDef {
  return { id, name, type, tier, cost: 0, set: 'wave1_carapace_queen', effects: noCardEffects, ...extra }
}

export const CARAPACE_QUEEN_UNIQUE_CARDS: Record<string, NemesisCardDef> = {
  broodwomb: {
    ...makeNemesisCard('broodwomb', 'Broodwomb', 'minion', 1, { life: 5 }),
    nemesisEffects: persistent(placeHusks(1)),
  },
  endless_throng: {
    ...makeNemesisCard('endless_throng', 'Endless Throng', 'attack', 1),
    nemesisEffects: immediate(...carapaceQueenSwarmEffects()),
  },
  hatch: {
    ...makeNemesisCard('hatch', 'Hatch', 'attack', 1),
    nemesisEffects: immediate(placeHusks({ kind: 'per_turn_order_discard', base: 0, amountPerCard: 1 })),
  },
  blot_the_sun: {
    ...makeNemesisCard('blot_the_sun', 'Blot the Sun', 'power', 2, { power: 2 }),
    nemesisEffects: powerResolved(
      ...carapaceQueenSwarmEffects(),
      unleash(),
      ...carapaceQueenSwarmEffects(),
    ),
    toDiscard: { costs: [{ kind: 'lose_charge', amount: 4 }] },
  },
  foul_multitudes: {
    ...makeNemesisCard('foul_multitudes', 'Foul Multitudes', 'power', 2, { power: 3 }),
    nemesisEffects: [
      ...immediate(unleash()),
      ...powerResolved(...carapaceQueenSwarmEffects()),
    ],
  },
  infest: {
    ...makeNemesisCard('infest', 'Infest', 'attack', 2),
    nemesisEffects: immediate({
      kind: 'choose_one',
      prompt: 'Choose the Infest effect',
      promptKey: 'engine.queen.infest.prompt',
      options: [
        {
          id: 'swarm_twice',
          label: 'Carapace Queen Swarms twice',
          labelKey: 'engine.queen.infest.swarmTwice',
          effects: [...carapaceQueenSwarmEffects(), ...carapaceQueenSwarmEffects()],
        },
        {
          id: 'damage',
          label: 'Any player suffers 4 damage',
          labelKey: 'engine.queen.infest.damage',
          effects: [{ kind: 'deal_player_damage', amount: 4, target: 'any_player' }],
        },
      ],
    }),
  },
  legion_beacon: {
    ...makeNemesisCard('legion_beacon', 'Legion Beacon', 'power', 3, { power: 2 }),
    nemesisEffects: [
      ...immediate(unleash(2)),
      ...powerResolved(
        { kind: 'remove_sub_board_tokens', tokenId: 'husk', amount: 'half_rounded_up' },
        {
          kind: 'deal_damage',
          amount: { kind: 'last_removed_sub_board_tokens', base: 0, amountPerToken: 2 },
          target: 'gravehold',
        },
        ...carapaceQueenSwarmEffects(),
      ),
    ],
  },
  maggot_engine: {
    ...makeNemesisCard('maggot_engine', 'Maggot Engine', 'minion', 3, { life: 0 }),
    nemesisEffects: [
      ...immediate(
        unleash(3),
        {
          kind: 'set_source_minion_life',
          base: 0,
          amountPerEmptyMarketPile: 0,
          amountPerSubBoardToken: { tokenId: 'husk', amountPerToken: 2 },
        },
      ),
      ...persistent(...carapaceQueenSwarmEffects()),
    ],
  },
  spawn: {
    ...makeNemesisCard('spawn', 'Spawn', 'attack', 3),
    nemesisEffects: immediate(
      ...carapaceQueenSwarmEffects(),
      unleash(),
      ...carapaceQueenSwarmEffects(),
    ),
  },
}

export const CARAPACE_QUEEN_UNIQUE_CARDS_BY_TIER: Record<Tier, string[]> = {
  1: ['broodwomb', 'endless_throng', 'hatch'],
  2: ['blot_the_sun', 'foul_multitudes', 'infest'],
  3: ['legion_beacon', 'maggot_engine', 'spawn'],
}

export const carapaceQueen: NemesisDef = {
  type: 'carapace_queen',
  name: 'Carapace Queen',
  wave: 1,
  hp: 60,
  difficultyLevel: 3,
  uniqueCardIdsByTier: CARAPACE_QUEEN_UNIQUE_CARDS_BY_TIER,
  basicCardsPerTier: { 1: 3, 2: 5, 3: 7 },
  strikeCardIds: [],
  startingCounters: {},
  standardRules: {},
  increasedDifficultyRules: {},
  rulesModuleId: 'carapace_queen',
  deckBuilder: (random?: () => number) => buildTieredNemesisDeck(carapaceQueen, random),
}
