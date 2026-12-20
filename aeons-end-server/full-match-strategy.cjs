'use strict';

const SEED = 123;
const CONFIG = { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' };
const MAX_STEPS = 400;

const DECISION_ORDER = [
  'confirm_nemesis_draw',
  'confirm_nemesis_effect',
  'confirm_prepped_effect',
  'confirm_revealed_card',
  'confirm_turn_order_reveal',
  'confirm_player_card_effect',
  'choose_optional',
  'select_damage_target',
  'select_player_target',
  'select_collective_cards',
  'select_cards',
  'choose_one',
  'select_breach',
  'select_exhaust_breach',
  'select_prepped_spells',
  'select_prepped_spell',
  'select_life_target',
  'select_market_pile',
  'choose_token_amount',
  'allocate_divided_damage',
  'place_specific_deck_card',
  'select_turn_order_card',
  'choose_turn_order_position',
  'select_setup_devour_pile',
  'select_setup_exiled_pile',
  'select_setup_supply_replacement',
  'confirm_oracle_nemesis_damage_target',
];

const COMMAND_ORDER = ['cast', 'play', 'prep', 'buy', 'charge', 'focus', 'open', 'ability', 'main', 'endTurn'];

function pickDecisionAction(decisions) {
  for (const kind of DECISION_ORDER) {
    const matches = decisions.filter(({ action }) => action.args[1] && action.args[1].kind === kind);
    if (matches.length === 0) continue;
    if (kind === 'choose_optional') {
      return matches.find(({ action }) => action.args[1].accepted === true) || matches[0];
    }
    if (kind === 'select_damage_target') {
      return matches.find(({ action }) =>
        action.args[1].target && action.args[1].target.kind === 'nemesis') || matches[0];
    }
    if (kind === 'select_collective_cards') {
      return matches.find(({ action }) => action.args[1].choices.length === 0) || matches[0];
    }
    if (kind === 'confirm_oracle_nemesis_damage_target') {
      return matches.find(({ action }) => action.args[1].accepted === false) || matches[0];
    }
    return matches[0];
  }
  return decisions[0];
}

function chooseAction(latest) {
  const actions = [];
  for (let seat = 0; seat < latest.length; seat += 1) {
    for (const action of latest[seat].actions) actions.push({ seat, action });
  }
  const decisions = actions.filter(({ action }) => action.type === 'decide');
  if (decisions.length > 0) return pickDecisionAction(decisions);
  for (const type of COMMAND_ORDER) {
    const found = actions.find(({ action }) => action.type === type);
    if (found) return found;
  }
  return actions[0];
}

module.exports = {
  SEED,
  CONFIG,
  MAX_STEPS,
  DECISION_ORDER,
  COMMAND_ORDER,
  pickDecisionAction,
  chooseAction,
};
