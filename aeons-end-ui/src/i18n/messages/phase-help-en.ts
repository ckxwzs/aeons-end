export const phaseHelpEn = {
  'rules.phase.setup': 'Choose two different Mages, one Nemesis and nine supply piles. Resolve any required setup choices before the first turn.',
  'rules.phase.casting': 'Cast spells marked MUST first. When none remain, you may keep other prepped spells and start the Main Phase.',
  'rules.phase.main': 'Play Gems for Aether. Spend it to buy cards, focus or open Breaches, or gain charges. You can also play Relics or prep spells. Unspent Aether does not carry over.',
  'rules.phase.discard_order': 'Choose the order in which played cards enter your discard pile, then refill your hand to five. Normally you rebuild your deck without shuffling, so this affects future draws.',
  'rules.phase.nemesis_main': 'Resolve cards in the highlighted order. Minions trigger Persistent effects. Power cards lose tokens and resolve their Power effect when the last token is removed.',
  'rules.phase.nemesis_draw': 'Confirm the revealed Nemesis card. Attacks resolve immediately. Minions and Powers usually stay in play. Check their immediate effects and discard conditions.',
  'rules.phase.gameover': 'Check the outcome. Some Nemeses have special defeat conditions in addition to life totals.',
} as const

export type PhaseHelpMessageKey = keyof typeof phaseHelpEn
