import type { CardEffect, CardEffectBlock, NemesisCardDef, NemesisDef, NemesisEffectBlock } from '../../../types'
import { buildTieredNemesisDeck } from './cards'

type Tier = 1 | 2 | 3
const noCardEffects: CardEffectBlock[] = []
const immediate = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'immediately', effects }]
const persistent = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'persistent', effects }]
const powerResolved = (...effects: CardEffect[]): NemesisEffectBlock[] => [{ trigger: 'power_resolved', effects }]

function makeCard(
  id: string,
  name: string,
  type: NemesisCardDef['type'],
  tier: Tier,
  extra: Pick<NemesisCardDef, 'life' | 'power' | 'alignedPosition'> = {},
): NemesisCardDef {
  return { id, name, type, tier, cost: 0, set: 'wayward_one', effects: noCardEffects, ...extra }
}

export const WAYWARD_ONE_UNIQUE_CARDS: Record<string, NemesisCardDef> = {
  blinking_terror: {
    ...makeCard('blinking_terror', 'Blinking Terror', 'minion', 1, { life: 6, alignedPosition: 3 }),
    nemesisEffects: persistent({
      kind: 'choose_one',
      prompt: 'Choose the Blinking Terror effect',
      promptKey: 'engine.wayward.blinkingTerror.prompt',
      options: [
        {
          id: 'lose_charge',
          label: 'Any player loses 1 charge',
          labelKey: 'engine.wayward.blinkingTerror.loseCharge',
          condition: { kind: 'any_player_charge', amount: 1 },
          autoSelectIfSoleAvailable: true,
          effects: [{ kind: 'lose_charge', amount: 1, target: 'any_player', targetAvailability: 'full_or_max' }],
        },
        {
          id: 'damage',
          label: 'Any player suffers 2 damage',
          labelKey: 'engine.wayward.blinkingTerror.damage',
          autoSelectIfSoleAvailable: true,
          effects: [{ kind: 'deal_player_damage', amount: 2, target: 'any_player' }],
        },
      ],
    }),
  },
  irradiate: {
    ...makeCard('irradiate', 'Irradiate', 'attack', 1),
    nemesisEffects: immediate(
      { kind: 'deal_player_damage', amount: 2, target: 'any_player' },
      { kind: 'discard_prepped_spells', amount: 1, target: 'any_player', prepAlignment: 'misaligned' },
    ),
  },
  quantum_maze: {
    ...makeCard('quantum_maze', 'Quantum Maze', 'power', 1, { power: 2 }),
    nemesisEffects: powerResolved({
      kind: 'conditional',
      condition: { kind: 'aligned_prepped_spell_count', playerScope: 'any_player', comparison: 'at_least', count: 1 },
      effects: [{
        kind: 'deal_player_damage', amount: 5, target: 'any_player', selection: 'has_aligned_prepped_spell',
      }],
    }),
  },
  feedback_coil: {
    ...makeCard('feedback_coil', 'Feedback Coil', 'power', 2, { power: 2 }),
    toDiscard: { costs: [{ kind: 'spend_aether', amount: 7 }] },
    nemesisEffects: powerResolved(
      { kind: 'deal_player_damage', amount: 3, target: 'any_player', selection: 'most_misaligned_prepped_spells' },
      { kind: 'discard_cards', source: 'hand', amount: 2, target: 'self' },
    ),
  },
  fractured_nebula: {
    ...makeCard('fractured_nebula', 'Fractured Nebula', 'power', 2, { power: 2 }),
    nemesisEffects: powerResolved(
      { kind: 'move_sub_board_token', tokenId: 'wayward', regionId: 'p4' },
      {
        kind: 'deal_gravehold_damage_with_spell_discard',
        amount: 8, maxSpells: 2, reductionPerSpell: 4, prepAlignment: 'aligned',
      },
    ),
  },
  warper: {
    ...makeCard('warper', 'Warper', 'minion', 2, { life: 9, alignedPosition: 4 }),
  },
  aether_flux: {
    ...makeCard('aether_flux', 'Aether Flux', 'power', 3, { power: 2 }),
    nemesisEffects: powerResolved({
      kind: 'conditional',
      condition: { kind: 'misaligned_prepped_spell_count', playerScope: 'any_player', comparison: 'at_least', count: 2 },
      effects: [{
        kind: 'deal_player_damage', amount: 7, target: 'any_player',
        selection: 'at_least_two_misaligned_prepped_spells',
      }],
    }),
  },
  netherspawn: {
    ...makeCard('netherspawn', 'Netherspawn', 'minion', 3, { life: 15, alignedPosition: 2 }),
    nemesisEffects: persistent(
      { kind: 'destroy_breach_of_any_player' },
      { kind: 'deal_damage', amount: 4, target: 'gravehold' },
    ),
  },
  shunt: {
    ...makeCard('shunt', 'Shunt', 'attack', 3),
    nemesisEffects: immediate({
      kind: 'choose_one',
      prompt: 'Choose the Shunt effect',
      promptKey: 'engine.wayward.shunt.prompt',
      options: [
        {
          id: 'damage',
          label: 'Any player suffers 5 damage',
          labelKey: 'engine.wayward.shunt.damage',
          autoSelectIfSoleAvailable: true,
          effects: [{ kind: 'deal_player_damage', amount: 5, target: 'any_player' }],
        },
        {
          id: 'destroy_spells',
          label: 'The player with the most prepped spells destroys all of their prepped spells',
          labelKey: 'engine.wayward.shunt.destroySpells',
          condition: { kind: 'has_prepped_spell' },
          autoSelectIfSoleAvailable: true,
          effects: [{
            kind: 'discard_prepped_spells', amount: 'all', target: 'any_player',
            selection: 'most_prepped_spells', destroy: true,
          }],
        },
      ],
    }),
  },
}

export const WAYWARD_ONE_UNIQUE_CARDS_BY_TIER: Record<Tier, string[]> = {
  1: ['blinking_terror', 'irradiate', 'quantum_maze'],
  2: ['feedback_coil', 'fractured_nebula', 'warper'],
  3: ['aether_flux', 'netherspawn', 'shunt'],
}

export const WAYWARD_ONE_NEMESIS_CARDS: Record<string, NemesisCardDef> = {
  ...WAYWARD_ONE_UNIQUE_CARDS,
}

export const waywardOne: NemesisDef = {
  type: 'wayward_one',
  name: 'Wayward One',
  wave: 1,
  hp: 60,
  difficultyLevel: 7,
  uniqueCardIdsByTier: WAYWARD_ONE_UNIQUE_CARDS_BY_TIER,
  basicCardsPerTier: { 1: 3, 2: 5, 3: 7 },
  strikeCardIds: [],
  startingCounters: {},
  standardRules: {},
  increasedDifficultyRules: {},
  rulesModuleId: 'wayward_one',
  deckBuilder: (random?: () => number) => buildTieredNemesisDeck(waywardOne, random),
}
