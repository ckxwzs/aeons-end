import type { CardDef, GemCard, RelicCard, SpellCard } from '../../types'

export const banishingTopaz: GemCard = {
  id: 'banishing_topaz', name: 'Banishing Topaz', type: 'gem', cost: 5, set: 'wave1_depths',
  effects: [{
    trigger: { kind: 'on_play' },
    effects: [
      { kind: 'gain_aether', amount: 2 },
      {
        kind: 'choose_optional',
        prompt: 'Place a card in hand on top of your deck to gain 2 additional Aether?',
        promptKey: 'engine.wave1.banishingTopaz.prompt',
        skipIfUnavailable: true,
        effects: [
          { kind: 'place_card_on_top_of_own_deck' },
          { kind: 'gain_aether', amount: 2 },
        ],
      },
    ],
  }],
}

export const transmogrifier: RelicCard = {
  id: 'transmogrifier', name: 'Transmogrifier', type: 'relic', cost: 4, set: 'wave1_depths',
  effects: [{
    trigger: { kind: 'on_play' },
    effects: [
      {
        kind: 'destroy_cards',
        source: 'hand',
        minAmount: 1,
        maxAmount: 1,
        target: 'self',
        prompt: 'Choose a card in hand to destroy',
        promptKey: 'engine.wave1.transmogrifier.destroyPrompt',
      },
      {
        kind: 'conditional',
        condition: { kind: 'last_selection_nonempty' },
        effects: [{
          kind: 'choose_optional',
          prompt: 'Gain a supply card costing up to 3 more than the destroyed card?',
          promptKey: 'engine.wave1.transmogrifier.prompt',
          skipIfUnavailable: true,
          effects: [{ kind: 'gain_card_from_market', bonusOverLastSelection: 3 }],
        }],
      },
    ],
  }],
}

export const vimDynamo: RelicCard = {
  id: 'vim_dynamo', name: 'Vim Dynamo', type: 'relic', cost: 4, set: 'wave1_depths',
  effects: [{
    trigger: { kind: 'on_play' },
    effects: [{
      kind: 'choose_one',
      prompt: 'Choose one: suffer 1 damage so any player draws two cards, or destroy Vim Dynamo so any player gains 2 life and 1 charge',
      promptKey: 'engine.wave1.vimDynamo.prompt',
      layout: 'stacked-panels',
      options: [
        {
          id: 'draw',
          label: 'Suffer 1 damage. Any player draws two cards.',
          labelKey: 'engine.wave1.vimDynamo.drawOption',
          effects: [
            { kind: 'deal_player_damage', amount: 1, target: 'self' },
            { kind: 'draw_cards', amount: 2, target: 'any_player' },
          ],
        },
        {
          id: 'life_charge',
          label: 'Destroy this. Any player gains 2 life and 1 charge.',
          labelKey: 'engine.wave1.vimDynamo.destroyOption',
          effects: [
            { kind: 'destroy_cards', source: 'self' },
            { kind: 'gain_life', amount: 2, target: 'any_player', continueAsTarget: true },
            { kind: 'gain_charge', amount: 1, target: 'self' },
          ],
        },
      ],
    }],
  }],
}

export const combustion: SpellCard = {
  id: 'combustion', name: 'Combustion', type: 'spell', cost: 5, set: 'wave1_depths',
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [
      { kind: 'deal_damage', amount: 2, target: 'minion' },
      { kind: 'deal_damage', amount: 2, target: 'nemesis_or_minion', excludeLastDamageTarget: true },
    ],
  }],
}

export const devouringShadow: SpellCard = {
  id: 'devouring_shadow', name: 'Devouring Shadow', type: 'spell', cost: 6, set: 'wave1_depths',
  effects: [
    {
      trigger: { kind: 'while_prepped', phase: 'main_phase' },
      condition: { kind: 'has_card_in_zone', zone: 'hand' },
      oncePerTurn: true,
      manualActivation: true,
      effects: [{
        kind: 'destroy_cards',
        source: 'hand',
        minAmount: 0,
        maxAmount: 1,
        target: 'self',
        prompt: 'Destroy a card in hand?',
        promptKey: 'engine.wave1.devouringShadow.prompt',
      }],
    },
    {
      trigger: { kind: 'on_cast' },
      effects: [{ kind: 'deal_damage', amount: 3, target: 'nemesis_or_minion' }],
    },
  ],
}

export const disintegratingScythe: SpellCard = {
  id: 'disintegrating_scythe', name: 'Disintegrating Scythe', type: 'spell', cost: 7, set: 'wave1_depths',
  spellCastDestination: 'destroy_or_any_player_discard_top',
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [
      { kind: 'deal_damage', amount: 8, target: 'nemesis_or_minion' },
      { kind: 'deal_player_damage', amount: 1, target: 'self' },
    ],
  }],
}

export const monstrousInferno: SpellCard = {
  id: 'monstrous_inferno', name: 'Monstrous Inferno', type: 'spell', cost: 8, set: 'wave1_depths',
  dualBreach: true,
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [{ kind: 'deal_damage_divided', amount: 7, target: 'nemesis_or_minion' }],
  }],
}

export const voidBond: SpellCard = {
  id: 'void_bond', name: 'Void Bond', type: 'spell', cost: 4, set: 'wave1_depths',
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [
      { kind: 'deal_damage', amount: 3, target: 'nemesis_or_minion' },
      {
        kind: 'choose_optional',
        prompt: "Cast any player's prepped spell?",
        promptKey: 'engine.wave1.voidBond.prompt',
        skipIfUnavailable: true,
        effects: [{
          kind: 'cast_prepped_spell',
          source: 'any_prepped_spell',
          ownerScope: 'any_player',
          excludeSourceCard: true,
        }],
      },
    ],
  }],
}

export const leechingAgate: GemCard = {
  id: 'leeching_agate', name: 'Leeching Agate', type: 'gem', cost: 3, set: 'wave1_nameless',
  effects: [
    {
      trigger: { kind: 'on_gain' },
      effects: [{ kind: 'gain_charge', amount: 1, target: 'self' }],
    },
    {
      trigger: { kind: 'on_play' },
      effects: [{ kind: 'gain_aether', amount: 2 }],
    },
  ],
}

export const moltenHammer: RelicCard = {
  id: 'molten_hammer', name: 'Molten Hammer', type: 'relic', cost: 5, set: 'wave1_nameless',
  effects: [{
    trigger: { kind: 'on_play' },
    effects: [
      { kind: 'gain_charge', amount: 1, target: 'self' },
      {
        kind: 'choose_optional',
        prompt: "Destroy a card in your hand or on top of any player's discard pile?",
        promptKey: 'engine.wave1.moltenHammer.prompt',
        skipIfUnavailable: true,
        effects: [{
          kind: 'choose_one',
          prompt: 'Choose where to destroy a card',
          promptKey: 'engine.wave1.moltenHammer.chooseSource',
          layout: 'two-button-choice',
          options: [
            {
              id: 'hand',
              label: 'Destroy a card in your hand',
              labelKey: 'engine.wave1.moltenHammer.handOption',
              effects: [{
                kind: 'destroy_cards',
                source: 'hand',
                minAmount: 0,
                maxAmount: 1,
                target: 'self',
                prompt: 'Choose a card in hand to destroy',
                promptKey: 'engine.wave1.moltenHammer.destroyHandPrompt',
              }],
            },
            {
              id: 'discard_top',
              label: "Destroy the top card of any player's discard pile",
              labelKey: 'engine.wave1.moltenHammer.discardTopOption',
              effects: [{
                kind: 'destroy_cards',
                source: 'discard',
                discardTopOnly: true,
                minAmount: 1,
                maxAmount: 1,
                target: 'any_player',
                prompt: "Choose the top card of a player's discard pile to destroy",
                promptKey: 'engine.wave1.moltenHammer.destroyDiscardTopPrompt',
              }],
            },
          ],
        }],
      },
    ],
  }],
}

export const temporalHelix: RelicCard = {
  id: 'temporal_helix', name: 'Temporal Helix', type: 'relic', cost: 7, set: 'wave1_nameless',
  effects: [{
    trigger: { kind: 'on_play' },
    effects: [{
      kind: 'cast_prepped_spell',
      source: 'any_prepped_spell',
      ownerScope: 'any_player',
      discard: false,
    }],
  }],
}

export const blaze: SpellCard = {
  id: 'blaze', trackCastsThisTurn: true, name: 'Blaze', type: 'spell', cost: 4, set: 'wave1_nameless',
  effects: [
    {
      trigger: { kind: 'on_gain' },
      effects: [{
        kind: 'choose_optional',
        prompt: "Place Blaze on top of any player's discard pile?",
        promptKey: 'engine.wave1.blaze.prompt',
        skipIfUnavailable: true,
        effects: [{ kind: 'place_source_card_on_player_discard_top', target: 'any_player' }],
      }],
    },
    {
      trigger: { kind: 'on_cast' },
      effects: [{
        kind: 'deal_damage',
        amount: 2,
        target: 'nemesis_or_minion',
        additionalDamage: [
          { amount: { kind: 'per_card_cast_this_turn', cardId: 'blaze', base: 0, amountPerCast: 1, excludeCurrent: true } },
          { amount: { kind: 'per_prepped_card', cardId: 'blaze', base: 0, amountPerCard: 1, excludeSourceSpell: true } },
        ],
      }],
    },
  ],
}

export const radiance: SpellCard = {
  id: 'radiance', name: 'Radiance', type: 'spell', cost: 8, set: 'wave1_nameless',
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [
      { kind: 'deal_damage', amount: 5, target: 'nemesis_or_minion' },
      { kind: 'draw_cards', amount: 1, target: 'each_ally', relativeToSpellCaster: true },
    ],
  }],
}

export const sagesBrand: SpellCard = {
  id: 'sages_brand', name: "Sage's Brand", type: 'spell', cost: 7, set: 'wave1_nameless',
  dualBreach: true,
  drawPhaseExtraDraw: 1,
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [{ kind: 'deal_damage', amount: 6, target: 'nemesis_or_minion' }],
  }],
}

export const scryingBolt: SpellCard = {
  id: 'scrying_bolt', name: 'Scrying Bolt', type: 'spell', cost: 6, set: 'wave1_nameless',
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [
      { kind: 'deal_damage', amount: 5, target: 'nemesis_or_minion' },
      {
        kind: 'choose_optional',
        prompt: 'Lose 1 charge to reveal the top two cards of the Nemesis deck and return them in any order?',
        promptKey: 'engine.wave1.scryingBolt.prompt',
        skipIfUnavailable: true,
        acceptCondition: { kind: 'has_charge', amount: 1 },
        effects: [
          { kind: 'lose_charge', amount: 1, target: 'self' },
          { kind: 'reveal_nemesis_top_cards_reorder', amount: 2 },
        ],
      },
    ],
  }],
}

export const WAVE1_EXPANSION_MARKET_CARDS: Record<string, CardDef> = {
  banishing_topaz: banishingTopaz,
  transmogrifier,
  vim_dynamo: vimDynamo,
  combustion,
  devouring_shadow: devouringShadow,
  disintegrating_scythe: disintegratingScythe,
  monstrous_inferno: monstrousInferno,
  void_bond: voidBond,
  leeching_agate: leechingAgate,
  molten_hammer: moltenHammer,
  temporal_helix: temporalHelix,
  blaze,
  radiance,
  sages_brand: sagesBrand,
  scrying_bolt: scryingBolt,
}
