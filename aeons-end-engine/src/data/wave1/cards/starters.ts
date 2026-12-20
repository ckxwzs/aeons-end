import type { CardDef, GemCard, SpellCard } from '../../../types'

// Cinder is Nym's unique starting card.
export const cinder: SpellCard = {
  id: 'cinder', name: 'Cinder', type: 'spell', cost: 0, set: 'wave1',
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [{
      kind: 'choose_one',
      prompt: 'Cast Cinder: Deal 1 damage, or gain 2 Aether',
      promptKey: 'engine.s1.cinder.prompt',
      options: [
        {
          id: 'damage', label: 'Deal 1 damage', labelKey: 'engine.s1.cinder.damage',
          effects: [{ kind: 'deal_damage', amount: 1, target: 'nemesis_or_minion' }],
        },
        {
          id: 'aether', label: 'Gain 2 Aether', labelKey: 'engine.s1.cinder.aether',
          effects: [{ kind: 'gain_aether', amount: 2 }],
        },
      ],
    }],
  }],
}

// Obsidian Shard is Reeve's unique starting card.
export const obsidianShard: GemCard = {
  id: 'obsidian_shard', name: 'Obsidian Shard', type: 'gem', cost: 0, set: 'wave1',
  effects: [{
    trigger: { kind: 'on_play' },
    effects: [
      { kind: 'gain_aether', amount: 1 },
      {
        kind: 'choose_optional',
        prompt: 'Suffer 1 damage to gain 2 additional Aether?',
        promptKey: 'engine.s1.obsidianShard.prompt',
        effects: [
          { kind: 'deal_player_damage', amount: 1, target: 'self' },
          { kind: 'gain_aether', amount: 2 },
        ],
      },
    ],
  }],
}

// Eternal Ember is Z'hana's unique starting card.
export const eternalEmber: SpellCard = {
  id: 'eternal_ember', name: 'Eternal Ember', type: 'spell', cost: 0, set: 'wave1',
  effects: [{
    trigger: { kind: 'on_cast' },
    effects: [{
      kind: 'choose_one',
      prompt: 'Cast Eternal Ember: Deal 1 damage, or cast one of your prepped spells without discarding it',
      promptKey: 'engine.s1.eternalEmber.prompt',
      options: [
        {
          id: 'damage', label: 'Deal 1 damage', labelKey: 'engine.s1.eternalEmber.damage',
          effects: [{ kind: 'deal_damage', amount: 1, target: 'nemesis_or_minion' }],
        },
        {
          id: 'cast_prepped_spell',
          label: 'Cast one of your prepped spells without discarding it',
          labelKey: 'engine.s1.eternalEmber.castPrepped',
          condition: { kind: 'has_prepped_spell', ownerScope: 'self', excludeSourceSpell: true },
          effects: [{
            kind: 'cast_prepped_spell', source: 'any_prepped_spell',
            ownerScope: 'self', discard: false, excludeSourceCard: true,
          }],
        },
      ],
    }],
  }],
}

// Immolate is Malastar's unique starting card.
export const immolate: SpellCard = {
  id: 'immolate', name: 'Immolate', type: 'spell', cost: 0, set: 'wave1',
  effects: [
    {
      trigger: { kind: 'while_prepped', phase: 'on_suffer_damage' },
      effects: [{ kind: 'gain_charge', amount: 1, target: 'self' }],
    },
    {
      trigger: { kind: 'on_cast' },
      effects: [{ kind: 'deal_damage', amount: 1, target: 'nemesis_or_minion' }],
    },
  ],
}

export const INITIAL_STARTER_CARDS: Record<string, CardDef> = {
  cinder,
  obsidian_shard: obsidianShard,
  eternal_ember: eternalEmber,
  immolate,
}

export const STARTER_CARDS = INITIAL_STARTER_CARDS
