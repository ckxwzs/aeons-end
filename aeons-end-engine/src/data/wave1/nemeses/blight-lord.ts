import type {
  CardDef, CardEffect, CardEffectBlock, GemCard, NemesisCardDef, NemesisDef, NemesisEffectBlock,
} from '../../../types'
import { buildTieredNemesisDeck } from '../../wave1/nemeses/cards'

type Tier = NemesisCardDef['tier']
const noEffects: CardEffectBlock[] = []
const immediate = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'immediately', effects }]
const persistent = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'persistent', effects }]
const powerResolved = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'power_resolved', effects }]

const advanceTrack = (): CardEffect => ({ kind: 'advance_sub_board_token', tokenId: 'blight' })
const gainTaintedJade = (
  amount: number,
  recipient: 'any_player' | 'collective' | 'active',
  destination: 'discard' | 'hand' | 'deck_top' | 'deck_bottom',
): CardEffect => ({
  kind: 'gain_nemesis_supply_card',
  cardId: 'tainted_jade',
  amount,
  recipient,
  destination,
  emptyFallbackDamage: 1,
})

function makeNemesisCard(
  id: string,
  name: string,
  type: NemesisCardDef['type'],
  tier: Tier,
  extra: Pick<NemesisCardDef, 'life' | 'power'> = {},
): NemesisCardDef {
  return {
    id, name, type, tier, cost: 0, set: 'wave1_blight_lord',
    effects: noEffects,
    ...extra,
  }
}

export const BLIGHT_LORD_UNIQUE_CARDS: Record<string, NemesisCardDef> = {
  creeping_viridian: {
    ...makeNemesisCard('creeping_viridian', 'Creeping Viridian', 'power', 1, { power: 3 }),
    toDiscard: { costs: [{ kind: 'spend_aether', amount: 7 }] },
    nemesisEffects: powerResolved(
      gainTaintedJade(1, 'any_player', 'hand'),
      advanceTrack(),
    ),
  },
  shard_spitter: {
    ...makeNemesisCard('shard_spitter', 'Shard Spitter', 'minion', 1, { life: 5 }),
    nemesisEffects: persistent(
      { kind: 'deal_damage', amount: 2, target: 'gravehold' },
      gainTaintedJade(1, 'any_player', 'deck_top'),
    ),
  },
  vitrify: {
    ...makeNemesisCard('vitrify', 'Vitrify', 'attack', 1),
    nemesisEffects: immediate(gainTaintedJade(2, 'collective', 'hand')),
  },
  dread_plinth: {
    ...makeNemesisCard('dread_plinth', 'Dread Plinth', 'power', 2, { power: 2 }),
    toDiscard: { costs: [{ kind: 'spend_aether', amount: 8 }] },
    nemesisEffects: powerResolved(advanceTrack(), advanceTrack()),
  },
  ossify: {
    ...makeNemesisCard('ossify', 'Ossify', 'attack', 2),
    nemesisEffects: immediate(gainTaintedJade(3, 'collective', 'deck_top')),
  },
  verdigra: {
    ...makeNemesisCard('verdigra', 'Verdigra', 'minion', 2, { life: 9 }),
    nemesisEffects: persistent(
      { kind: 'deal_player_damage', amount: 3, target: 'any_player' },
      {
        kind: 'conditional',
        condition: { kind: 'source_minion_life', comparison: 'at_most', amount: 8 },
        effects: [advanceTrack()],
      },
    ),
  },
  glittering_doom: {
    ...makeNemesisCard('glittering_doom', 'Glittering Doom', 'power', 3, { power: 2 }),
    toDiscard: { costs: [{ kind: 'spend_aether', amount: 8 }] },
    nemesisEffects: powerResolved(
      {
        kind: 'discard_cards',
        source: 'hand',
        amount: 3,
        target: 'any_player',
        targetAvailability: 'full_or_max',
        selectionMode: 'together',
      },
      gainTaintedJade(3, 'active', 'hand'),
    ),
  },
  petrify: {
    ...makeNemesisCard('petrify', 'Petrify', 'attack', 3),
    nemesisEffects: immediate({
      kind: 'choose_one',
      prompt: 'Choose Petrify’s effect',
      promptKey: 'engine.blight.petrify.prompt',
      options: [
        {
          id: 'advance_track',
          label: 'Advance the Tainted Track twice',
          labelKey: 'engine.blight.petrify.advanceTrack',
          effects: [advanceTrack(), advanceTrack()],
        },
        {
          id: 'gravehold_damage',
          label: 'Gravehold suffers 8 damage',
          labelKey: 'engine.blight.petrify.graveholdDamage',
          effects: [{ kind: 'deal_damage', amount: 8, target: 'gravehold' }],
        },
      ],
    }),
  },
  slag_horror: {
    ...makeNemesisCard('slag_horror', 'Slag Horror', 'minion', 3, { life: 18 }),
    nemesisEffects: persistent(
      gainTaintedJade(2, 'any_player', 'discard'),
      advanceTrack(),
    ),
  },
}

export const TAINTED_JADE_CARD: GemCard = {
  id: 'tainted_jade', name: 'Tainted Jade', type: 'gem', cost: 0, set: 'wave1_blight_lord',
  returnToNemesisSupplyOnDestroy: true,
  onDestroy: [{ kind: 'deal_player_damage', amount: 1, target: 'self' }],
  effects: [{
    trigger: { kind: 'on_play' },
    effects: [{
      kind: 'choose_one',
      prompt: 'Choose a Tainted Jade effect',
      promptKey: 'engine.blight.taintedJade.prompt',
      options: [
        {
          id: 'use',
          label: 'Gain 2 Aether and suffer 1 damage',
          labelKey: 'engine.blight.taintedJade.use',
          autoSelectIfSoleAvailable: true,
          effects: [
            { kind: 'gain_aether', amount: 2 },
            { kind: 'deal_player_damage', amount: 1, target: 'self' },
          ],
        },
        {
          id: 'destroy',
          label: 'Spend 2 Aether to destroy this',
          labelKey: 'engine.blight.taintedJade.destroy',
          condition: { kind: 'has_aether', amount: 2 },
          effects: [
            { kind: 'spend_aether', amount: 2 },
            { kind: 'destroy_cards', source: 'self', suppressSourceOnDestroy: true },
          ],
        },
      ],
    }],
  }],
}

export const BLIGHT_LORD_NEMESIS_CARDS: Record<string, CardDef> = {
  ...BLIGHT_LORD_UNIQUE_CARDS,
  tainted_jade: TAINTED_JADE_CARD,
}

export const blightLord: NemesisDef = {
  type: 'blight_lord',
  name: 'Blight Lord',
  wave: 1,
  hp: 70,
  difficultyLevel: 4,
  noLifeMaximum: true,
  uniqueCardIdsByTier: {
    1: ['creeping_viridian', 'shard_spitter', 'vitrify'],
    2: ['dread_plinth', 'ossify', 'verdigra'],
    3: ['glittering_doom', 'petrify', 'slag_horror'],
  },
  basicCardsPerTier: { 1: 3, 2: 5, 3: 7 },
  strikeCardIds: [],
  startingCounters: {},
  standardRules: {},
  increasedDifficultyRules: { taintedJadeSupplyDelta: -2 },
  specificDeckVisibility: 'revealed',
  specificDeckName: 'Tainted Jade supply',
  rulesModuleId: 'blight_lord',
  deckBuilder: (random?: () => number) => buildTieredNemesisDeck(blightLord, random),
  specificDeckBuilder: () => [],
}
