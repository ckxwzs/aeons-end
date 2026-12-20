'use strict';

const test = require('node:test');
const { project } = require('./match.cjs');
const assert = require('node:assert/strict');
const engine = require('../aeons-end-engine/dist/engine.js');
const data = require('../aeons-end-engine/dist/data.js');
const replay = require('../aeons-end-engine/dist/engine/replay.js');
const { createMatch, apply, actionsFor } = require('./authority.cjs');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertReplay(state) {
  const replayed = replay.replayTo(clone(state.history));
  assert.deepEqual(clone(replayed), clone(state.game));
}

function expectCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, code, error.message);
    return true;
  });
}

function allActions(state) {
  const list = [];
  for (let seat = 0; seat < state.seatCount; seat += 1) {
    for (const action of actionsFor(state, seat)) list.push({ seat, action });
  }
  return list;
}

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

function chooseAction(state) {
  const actions = allActions(state);
  const decisions = actions.filter(({ action }) => action.type === 'decide');
  if (decisions.length > 0) return pickDecisionAction(decisions);
  for (const type of COMMAND_ORDER) {
    const found = actions.find(({ action }) => action.type === type);
    if (found) return found;
  }
  return actions[0];
}

function driveUntil(state, predicate, maxSteps = 150) {
  let current = state;
  for (let step = 0; step < maxSteps && !current.game.gameOver && !predicate(current); step += 1) {
    const choice = chooseAction(current);
    assert.ok(choice, 'driveUntil needs a legal action');
    const next = apply(current, choice.seat, clone(choice.action));
    assert.notDeepEqual(next, current);
    current = next;
  }
  return current;
}

test('createMatch validates options and produces a deterministic seeded match', () => {
  const valid = { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' };
  expectCode(() => createMatch(null, 1), 'INVALID_OPTIONS');
  expectCode(() => createMatch({ mages: ['jian'], nemesis: 'rageborne', difficulty: 'standard' }, 1), 'INVALID_MAGES');
  expectCode(() => createMatch({ mages: ['jian', 'jian'], nemesis: 'rageborne', difficulty: 'standard' }, 1), 'INVALID_MAGES');
  expectCode(() => createMatch({ mages: ['jian', 'missing'], nemesis: 'rageborne', difficulty: 'standard' }, 1), 'INVALID_MAGES');
  expectCode(() => createMatch({ mages: ['jian', 'brama'], nemesis: 'missing', difficulty: 'standard' }, 1), 'INVALID_NEMESIS');
  expectCode(() => createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'hard' }, 1), 'INVALID_DIFFICULTY');
  expectCode(() => createMatch(valid, -1), 'INVALID_SEED');
  expectCode(() => createMatch(valid, 2 ** 32), 'INVALID_SEED');
  expectCode(() => createMatch(valid, 1.5), 'INVALID_SEED');

  const state = createMatch(valid, 123);
  assert.equal(state.seed, 123);
  assert.equal(state.game.seed, 123);
  assert.equal(state.game.scenario.seed, 123);
  assert.equal(state.history.version, 1);
  assert.equal(state.history.scenario.seed, 123);
  assert.equal(state.seatCount, 2);
  assert.equal(state.seats[0].playerId, state.game.players[0].id);
  assert.equal(state.seats[1].playerId, state.game.players[1].id);
  assert.equal(state.game.pendingDecision.kind, 'confirm_nemesis_draw');
  assert.equal(state.game.pendingEffect, null);
  assertReplay(state);

  const same = createMatch(valid, 123);
  assert.deepEqual(same, state);
  const other = createMatch(valid, 456);
  assert.notDeepEqual(other.game, state.game);
  assertReplay(other);

  const bramaFirst = createMatch(valid, 3);
  assert.equal(bramaFirst.game.currentTurn, 'wave1_BRAMA');
  assert.equal(bramaFirst.game.currentPhase, 'main');
  assert.equal(bramaFirst.game.pendingDecision, null);
  assertReplay(bramaFirst);

  const wildTurn = createMatch({ mages: ['jian', 'brama', 'nook'], nemesis: 'rageborne', difficulty: 'standard' }, 9);
  assert.equal(wildTurn.seatCount, 3);
  assert.equal(wildTurn.game.pendingDecision.kind, 'select_player_target');
  assert.equal(wildTurn.game.pendingDecision.wildTurn, true);
  assertReplay(wildTurn);

  const four = createMatch({ mages: ['jian', 'brama', 'nook', 'mist'], nemesis: 'the_timeless', difficulty: 'increased' }, 7);
  assert.equal(four.seatCount, 4);
  assert.equal(new Set(four.seats.map((seat) => seat.playerId)).size, 4);
  assert.equal(four.game.nemesis.difficulty, 'increased');
  assertReplay(four);

  for (const difficulty of ['beginner', 'standard', 'increased', 'extinction']) {
    const variant = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty }, 123);
    assert.equal(variant.game.nemesis.difficulty, difficulty);
    assertReplay(variant);
  }
  const beginner = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'beginner' }, 123);
  assert.equal(beginner.game.players[0].hp, 12);
  assert.equal(beginner.game.gravehold.hp, 35);
  assert.equal(beginner.game.nemesis.hp, 60);
  const extinction = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'extinction' }, 123);
  assert.equal(extinction.game.players[0].hp, 8);
  assert.equal(extinction.game.gravehold.hp, 25);
  assert.equal(extinction.game.nemesis.hp, 80);

  const randomA = createMatch(valid);
  const randomB = createMatch(valid);
  assert.ok(Number.isInteger(randomA.seed) && randomA.seed >= 0 && randomA.seed <= 0xFFFFFFFF);
  assert.equal(randomA.game.seed, randomA.seed);
  assert.notEqual(randomA.seed, randomB.seed);
});

test('actionsFor only exposes legal seat commands and hides other seats information', () => {
  const state = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 123);
  const snapshot = clone(state);

  const seat0 = actionsFor(state, 0);
  const seat1 = actionsFor(state, 1);
  assert.equal(seat0.length, 1);
  assert.equal(seat0[0].type, 'decide');
  assert.deepEqual(seat1, []);
  assert.ok(!JSON.stringify(seat1).includes('confirm_nemesis_draw'));
  assert.deepEqual(state, snapshot);

  seat0[0].args[1].accepted = false;
  assert.equal(actionsFor(state, 0)[0].args[1].accepted, true);
  expectCode(() => actionsFor(state, -1), 'INVALID_SEAT');
  expectCode(() => actionsFor(state, 2), 'INVALID_SEAT');
  expectCode(() => actionsFor(state, 1.5), 'INVALID_SEAT');

  const activeState = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  assert.equal(activeState.game.currentTurn, 'wave1_JIAN');
  const activeActions = actionsFor(activeState, 0);
  const otherActions = actionsFor(activeState, 1);
  assert.ok(activeActions.some((action) => action.type === 'play'));
  assert.ok(activeActions.some((action) => action.type === 'prep'));
  assert.ok(activeActions.some((action) => action.type === 'endTurn'));
  assert.deepEqual(otherActions, []);
  for (const cardId of activeState.game.players[0].hand) {
    assert.ok(!JSON.stringify(otherActions).includes(cardId));
  }

  const hiddenSetup = createMatch({ mages: ['jian', 'tressa'], nemesis: 'rageborne', difficulty: 'standard' }, 3);
  const hiddenSnapshot = clone(hiddenSetup);
  assert.equal(hiddenSetup.game.pendingDecision.kind, 'select_cards');
  assert.equal(hiddenSetup.game.pendingDecision.source, 'specific_deck');
  const hiddenOther = actionsFor(hiddenSetup, 0);
  const hiddenOwner = actionsFor(hiddenSetup, 1);
  assert.deepEqual(hiddenOther, []);
  assert.equal(hiddenOwner.length, 2);
  assert.ok(hiddenOwner.every((action) => action.type === 'decide'));
  assert.ok(hiddenOwner.every((action) => action.args[1].kind === 'select_cards'));
  assert.ok(!JSON.stringify(hiddenOther).includes('breach_stance'));
  assert.ok(!JSON.stringify(hiddenOther).includes('overload_stance'));
  expectCode(() => apply(hiddenSetup, 0, hiddenOwner[0]), 'ILLEGAL_ACTION');
  assert.deepEqual(hiddenSetup, hiddenSnapshot);
  const hiddenResolved = apply(hiddenSetup, 1, hiddenOwner[0]);
  assertReplay(hiddenResolved);
});

test('apply rejects illegal commands and internal operations without mutating state', () => {
  const base = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 123);
  const snapshot = clone(base);
  const decideAction = actionsFor(base, 0)[0];

  const internalTypes = [
    'startTurn', 'advanceNemesis', 'mageSetup', 'phase', 'draw', 'checkEnd', 'discard',
    'corruptions', 'finishCorruption', 'preppedEffects', 'inPlayEffects', 'discardPower',
    'developSupply', 'developZone', 'placeToken', 'firethorn', 'buySpecific', 'recall',
    'preppedCard', 'preppedSpell', 'inPlay',
  ];
  for (const type of internalTypes) {
    expectCode(() => apply(base, 0, { type, args: [] }), 'ILLEGAL_ACTION');
  }
  expectCode(() => apply(base, 1, decideAction), 'ILLEGAL_ACTION');
  expectCode(() => apply(base, 0, {
    type: 'decide',
    args: [base.game.pendingDecision.id, { kind: 'confirm_nemesis_draw', accepted: false }],
  }), 'ILLEGAL_ACTION');
  expectCode(() => apply(base, 0, {
    type: 'decide',
    args: ['wrong-decision', decideAction.args[1]],
  }), 'ILLEGAL_ACTION');
  expectCode(() => apply(base, 0, null), 'INVALID_COMMAND');
  expectCode(() => apply(base, 0, []), 'INVALID_COMMAND');
  expectCode(() => apply(base, 0, {}), 'INVALID_COMMAND');
  expectCode(() => apply(base, 0, { type: 'decide' }), 'INVALID_COMMAND');
  expectCode(() => apply(base, 0, { type: 'decide', args: 'nope' }), 'INVALID_COMMAND');
  expectCode(() => apply(base, 0, { type: 'decide', args: [], extra: true }), 'INVALID_COMMAND');
  expectCode(() => apply(base, 0, { type: 'decide', args: [undefined] }), 'INVALID_COMMAND');
  assert.deepEqual(base, snapshot);

  const active = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  const activeSnapshot = clone(active);
  const play = actionsFor(active, 0).find((action) => action.type === 'play');
  const playerId = active.seats[0].playerId;
  expectCode(() => apply(active, 1, play), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'play', args: [active.seats[1].playerId, 'crystal', 0] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'play', args: [playerId, play.args[1], 99] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'buy', args: [playerId, 0] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'charge', args: [playerId, 2] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'focus', args: [playerId, 3] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'open', args: [playerId, 1] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'prep', args: [playerId, 'spark', 3, 3] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(active, 0, { type: 'endTurn', args: [active.seats[1].playerId] }), 'ILLEGAL_ACTION');
  assert.deepEqual(active, activeSnapshot);

  const next = apply(active, 0, play);
  assert.notEqual(next, active);
  assert.deepEqual(active, activeSnapshot);
  assertReplay(next);
});

test('play, prep, buy, charge, focus and open commands update state and replay', () => {
  let state = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  const playerId = state.seats[0].playerId;
  for (let index = 0; index < 3; index += 1) {
    const play = actionsFor(state, 0).find((action) => action.type === 'play');
    assert.ok(play);
    const previous = clone(state);
    const next = apply(state, 0, play);
    assert.deepEqual(state, previous);
    assert.ok(next.history.steps.length > state.history.steps.length);
    state = next;
    assertReplay(state);
  }
  assert.equal(state.game.players[0].playedThisTurn.length, 3);
  assert.deepEqual(state.game.players[0].hand, ['spark', 'spark']);

  const prep = actionsFor(state, 0).find((action) => action.type === 'prep');
  assert.ok(prep);
  const breachIndex = prep.args[2];
  state = apply(state, 0, prep);
  assert.equal(prep.args[0], playerId);
  assert.equal(state.game.players[0].hand.length, 1);
  const prepped = state.game.players[0].breaches.find((breach) => breach.index === breachIndex);
  assert.ok(prepped.prepSpells.includes('spark'));
  assertReplay(state);

  const buy = actionsFor(state, 0).find((action) => action.type === 'buy');
  assert.ok(buy);
  const pileIndex = buy.args[1];
  const pileBefore = state.game.market.piles[pileIndex].remaining;
  const boughtCardId = state.game.market.piles[pileIndex].cardId;
  state = apply(state, 0, buy);
  assert.equal(state.game.market.piles[pileIndex].remaining, pileBefore - 1);
  assert.ok(state.game.players[0].discard.includes(boughtCardId));
  assertReplay(state);

  let charged = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  for (let index = 0; index < 3; index += 1) {
    charged = apply(charged, 0, actionsFor(charged, 0).find((action) => action.type === 'play'));
  }
  const charge = actionsFor(charged, 0).find((action) => action.type === 'charge');
  assert.ok(charge);
  charged = apply(charged, 0, charge);
  assert.equal(charged.game.players[0].charge, 1);
  assertReplay(charged);

  let focused = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  for (let index = 0; index < 3; index += 1) {
    focused = apply(focused, 0, actionsFor(focused, 0).find((action) => action.type === 'play'));
  }
  const focus = actionsFor(focused, 0).find((action) => action.type === 'focus');
  assert.ok(focus);
  const focusBreachIndex = focus.args[1];
  const focusCountBefore = focused.game.players[0].breaches
    .find((breach) => breach.index === focusBreachIndex).focusCount;
  focused = apply(focused, 0, focus);
  const focusBreach = focused.game.players[0].breaches.find((breach) => breach.index === focusBreachIndex);
  assert.equal(focusBreach.focusCount, focusCountBefore + 1);
  assert.equal(focusBreach.focusedThisTurn, true);
  assertReplay(focused);

  let opened = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 3);
  while (actionsFor(opened, 1).some((action) => action.type === 'play')) {
    opened = apply(opened, 1, actionsFor(opened, 1).find((action) => action.type === 'play'));
  }
  const open = actionsFor(opened, 1).find((action) => action.type === 'open');
  assert.ok(open);
  const openBreachIndex = open.args[1];
  opened = apply(opened, 1, open);
  const openedBreach = opened.game.players[1].breaches.find((breach) => breach.index === openBreachIndex);
  assert.equal(openedBreach.opened, true);
  assertReplay(opened);
});

test('real cross-turn play resolves nemesis flips, targets and casting with replay', () => {
  let state = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 123);
  assert.equal(state.game.pendingDecision.kind, 'confirm_nemesis_draw');
  const confirm = actionsFor(state, 0)[0];
  assert.equal(confirm.type, 'decide');
  assert.deepEqual(actionsFor(state, 1), []);
  state = apply(state, 0, confirm);
  assert.equal(state.game.currentTurn, state.seats[0].playerId);
  assert.equal(state.game.currentPhase, 'main');
  assert.equal(state.game.pendingDecision, null);
  assertReplay(state);

  for (let index = 0; index < 3; index += 1) {
    state = apply(state, 0, actionsFor(state, 0).find((action) => action.type === 'play'));
  }
  const prep = actionsFor(state, 0).find((action) => action.type === 'prep' && action.args[2] === 1);
  assert.ok(prep);
  state = apply(state, 0, prep);
  const endTurn = actionsFor(state, 0).find((action) => action.type === 'endTurn');
  assert.ok(endTurn);
  state = apply(state, 0, endTurn);
  assert.equal(state.game.pendingDecision.kind, 'confirm_nemesis_effect');
  assert.equal(state.game.currentTurn, 'nemesis');
  assert.deepEqual(actionsFor(state, 1), []);
  assertReplay(state);

  state = driveUntil(state, (current) =>
    current.game.currentTurn === state.seats[0].playerId &&
    current.game.currentPhase === 'casting' &&
    !current.game.pendingDecision &&
    engine.getCastableSpells(current.game, current.game.players[0].id).length > 0, 120);
  assert.equal(state.game.currentTurn, state.seats[0].playerId);
  assert.equal(state.game.currentPhase, 'casting');
  const castActions = actionsFor(state, 0);
  assert.ok(castActions.some((action) => action.type === 'cast'));
  assert.ok(castActions.some((action) => action.type === 'main'));
  assert.deepEqual(actionsFor(state, 1), []);
  assertReplay(state);

  const cast = castActions.find((action) => action.type === 'cast');
  const hpBefore = state.game.nemesis.hp;
  state = apply(state, 0, cast);
  assert.equal(state.game.pendingDecision.kind, 'select_damage_target');
  assert.ok(actionsFor(state, 0).every((action) => action.type === 'decide'));
  assert.deepEqual(actionsFor(state, 1), []);
  const targetChoice = actionsFor(state, 0).find((action) =>
    action.args[1].target && action.args[1].target.kind === 'nemesis');
  assert.ok(targetChoice);
  state = apply(state, 0, targetChoice);
  assert.equal(state.game.nemesis.hp, hpBefore - 1);
  assert.equal(state.game.currentPhase, 'main');
  assert.equal(state.game.pendingDecision, null);
  assertReplay(state);

  state = driveUntil(state, (current) =>
    current.game.currentTurn === state.seats[1].playerId &&
    current.game.currentPhase === 'main' &&
    !current.game.pendingDecision, 120);
  assert.equal(state.game.currentTurn, state.seats[1].playerId);
  assert.deepEqual(actionsFor(state, 0), []);
  const secondPlayerActions = actionsFor(state, 1);
  assert.ok(secondPlayerActions.some((action) => action.type === 'play'));
  assert.ok(secondPlayerActions.some((action) => action.type === 'endTurn'));
  const snapshot = clone(state);
  expectCode(() => apply(state, 0, secondPlayerActions[0]), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);
  state = apply(state, 1, secondPlayerActions[0]);
  assertReplay(state);
  assert.ok(state.history.steps.some((step) => step.actor === 'nemesis'));
});

test('wild turn decision belongs to one seat and hands play to the chosen Mage', () => {
  const state = createMatch({ mages: ['jian', 'brama', 'nook'], nemesis: 'rageborne', difficulty: 'standard' }, 9);
  assert.equal(state.game.pendingDecision.kind, 'select_player_target');
  assert.equal(state.game.pendingDecision.wildTurn, true);
  const ownerActions = actionsFor(state, 0);
  assert.equal(ownerActions.length, 3);
  assert.deepEqual(actionsFor(state, 1), []);
  assert.deepEqual(actionsFor(state, 2), []);
  const target = ownerActions.find((action) => action.args[1].target.playerId === state.seats[2].playerId);
  assert.ok(target);
  expectCode(() => apply(state, 1, target), 'ILLEGAL_ACTION');
  const next = apply(state, 0, target);
  assert.equal(next.game.currentTurn, state.seats[2].playerId);
  assert.equal(next.game.currentPhase, 'main');
  assert.equal(next.game.pendingDecision, null);
  assert.ok(actionsFor(next, 2).some((action) => action.type === 'endTurn'));
  assert.deepEqual(actionsFor(next, 0), []);
  assertReplay(next);
});

test('sub-board token damage targets are answerable by the owning seat and support divided damage', () => {
  const ownerId = 'wave1_JIAN';
  const base = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 456);
  const target = {
    kind: 'sub_board_token',
    id: 'sub-board:token-7',
    instanceId: 'token-7',
    tokenId: 'husk',
    regionId: 'h4',
    label: 'husk h4',
  };

  const choose = clone(base);
  choose.game.pendingDecision = {
    id: 'decision-sub-board-target',
    kind: 'select_damage_target',
    prompt: 'Choose a damage target',
    promptKey: 'engine.prompt.damageTarget',
    promptParams: { count: 1 },
    targets: [target],
  };
  choose.game.pendingEffect = {
    sourcePlayerId: ownerId,
    remainingEffects: [],
    awaiting: { kind: 'deal_damage', amount: 1, target: 'sub_board_token' },
  };
  const ownerActions = actionsFor(choose, 0);
  assert.deepEqual(ownerActions, [{
    type: 'decide',
    args: ['decision-sub-board-target', { kind: 'select_damage_target', target }],
  }]);
  assert.deepEqual(actionsFor(choose, 1), []);

  const allocate = clone(base);
  allocate.game.pendingDecision = {
    id: 'decision-sub-board-allocate',
    kind: 'allocate_divided_damage',
    prompt: 'Allocate damage',
    promptKey: 'engine.prompt.allocateDamage',
    promptParams: { count: 2 },
    targets: [target, {
      kind: 'sub_board_token',
      id: 'sub-board:token-8',
      instanceId: 'token-8',
      tokenId: 'husk',
      regionId: 'h5',
      label: 'husk h5',
    }],
    total: 2,
  };
  allocate.game.pendingEffect = {
    sourcePlayerId: ownerId,
    remainingEffects: [],
    awaiting: { kind: 'deal_damage_divided', amount: 2, target: 'sub_board_token' },
    dividedDamageAllocation: {
      total: 2,
      remaining: 1,
      target: 'sub_board_token',
      amounts: { 'sub-board:token-8': 1 },
    },
  };
  const allocationActions = actionsFor(allocate, 0);
  assert.deepEqual(allocationActions.map((action) => action.args[1]), [
    { kind: 'allocate_divided_damage', action: 'add', targetId: 'sub-board:token-7' },
    { kind: 'allocate_divided_damage', action: 'add', targetId: 'sub-board:token-8' },
    { kind: 'allocate_divided_damage', action: 'remove', targetId: 'sub-board:token-8' },
  ]);
  assert.deepEqual(actionsFor(allocate, 1), []);

  const project = require('./match.cjs').project;
  const view = project(choose, 0);
  assert.equal(view.choice.kind, 'select_damage_target');
  assert.equal(view.choice.promptKey, 'engine.prompt.damageTarget');
  assert.equal('targets' in view.choice, false);
  assert.equal(project(choose, 1).choice, undefined);
});

test('unsupported special decisions are rejected with a listed decision kind', () => {
  const base = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 123);
  for (const kind of ['unknown_special_decision']) {
    const state = clone(base);
    state.game.pendingDecision = {
      id: 'decision-special',
      prompt: 'Special decision',
      kind,
      cards: [],
      players: [],
      cards2: [],
    };
    const snapshot = clone(state);
    for (const seat of [0, 1]) {
      assert.throws(() => actionsFor(state, seat), (error) => {
        assert.equal(error.code, 'UNSUPPORTED_DECISION');
        assert.ok(error.message.includes(kind));
        assert.ok(error.message.includes('Supported kinds:'));
        assert.ok(error.unsupportedKinds.includes(kind));
        assert.ok(error.supportedKinds.includes('choose_one'));
        assert.ok(error.supportedKinds.includes('distribute_cards'));
        assert.ok(error.supportedKinds.includes('reorder_turn_order'));
        assert.ok(error.supportedKinds.includes('select_conjure_breach'));
        return true;
      });
    }
    expectCode(() => apply(state, 0, {
      type: 'decide',
      args: ['decision-special', { kind, order: [], choices: [] }],
    }), 'UNSUPPORTED_DECISION');
    assert.deepEqual(state, snapshot);
  }
});

test('select_conjure_breach belongs to the revealed card owner and supports skip with replay', () => {
  let state = createMatch({ mages: ['indira', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  for (let step = 0; step < 400 && !state.game.gameOver; step += 1) {
    if (state.game.pendingDecision && state.game.pendingDecision.kind === 'select_conjure_breach') break;
    const choices = allActions(state);
    const decisions = choices.filter(({ action }) => action.type === 'decide');
    let choice;
    if (decisions.length > 0) {
      const decision = state.game.pendingDecision;
      if (decision.kind === 'choose_one') {
        choice = decisions.find(({ action }) => action.args[1].optionId === 'conjure') || decisions[0];
      } else {
        choice = decisions[0];
      }
    } else {
      const playerFor = (seat) => state.game.players.find((player) => player.id === state.seats[seat].playerId);
      choice = choices.find(({ seat, action }) =>
        action.type === 'play' && playerFor(seat).hand[action.args[2]] === 'fused_opal')
        || choices.find(({ action }) => action.type === 'play')
        || choices.find(({ action }) => action.type === 'prep')
        || choices.find(({ action }) => action.type === 'focus')
        || choices.find(({ action }) => action.type === 'open')
        || choices.find(({ action }) => action.type === 'main')
        || choices.find(({ action }) => action.type === 'cast')
        || choices.find(({ action }) => action.type === 'endTurn')
        || choices[0];
    }
    assert.ok(choice, 'the real game needs a legal action before Conjure');
    state = apply(state, choice.seat, clone(choice.action));
  }
  const decision = state.game.pendingDecision;
  assert.equal(decision.kind, 'select_conjure_breach');
  const ownerId = state.game.pendingEffect.conjuredCard.playerId;
  const ownerSeat = state.seats.findIndex((seat) => seat.playerId === ownerId);
  assert.ok(ownerSeat >= 0);
  const ownerActions = actionsFor(state, ownerSeat);
  assert.equal(ownerActions.length, decision.candidates.length + 1);
  assert.ok(ownerActions.every((action) => action.type === 'decide' &&
    action.args[1].kind === 'select_conjure_breach'));
  assert.ok(ownerActions.some((action) => action.args[1].choice === null));
  for (const action of ownerActions) {
    if (action.args[1].choice !== null) {
      assert.ok(decision.candidates.some((candidate) =>
        candidate.playerId === action.args[1].choice.playerId &&
        candidate.breachIndex === action.args[1].choice.breachIndex));
    }
  }
  const otherSeat = ownerSeat === 0 ? 1 : 0;
  assert.deepEqual(actionsFor(state, otherSeat), []);
  assert.ok(!JSON.stringify(actionsFor(state, otherSeat)).includes(decision.cardId));
  const snapshot = clone(state);
  const skip = ownerActions.find((action) => action.args[1].choice === null);
  expectCode(() => apply(state, otherSeat, skip), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, ownerSeat, {
    type: 'decide',
    args: [decision.id, { kind: 'select_conjure_breach', choice: { playerId: ownerId, breachIndex: 99 } }],
  }), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);
  const next = apply(state, ownerSeat, skip);
  assert.equal(next.game.pendingDecision, null);
  assertReplay(next);

  const cross = clone(state);
  cross.game.pendingDecision = {
    id: 'conjure-cross',
    prompt: 'Ally conjures',
    kind: 'select_conjure_breach',
    cardId: 'spark',
    candidates: [{
      playerId: state.seats[1].playerId,
      breachIndex: 1,
      playerName: 'brama',
      focusCost: 2,
      focusCount: 0,
      focusToOpen: 2,
    }],
  };
  cross.game.pendingEffect.conjuredCard = {
    playerId: state.seats[1].playerId,
    cardId: 'spark',
    instanceId: 'conjure-instance',
  };
  const allyActions = actionsFor(cross, 1);
  assert.equal(allyActions.length, 2);
  assert.ok(allyActions.some((action) => action.args[1].choice === null));
  assert.ok(allyActions.some((action) => action.args[1].choice &&
    action.args[1].choice.playerId === state.seats[1].playerId));
  assert.deepEqual(actionsFor(cross, 0), []);
  assert.ok(!JSON.stringify(actionsFor(cross, 0)).includes('spark'));
});

test('reorder_turn_order owns the arranging player, enumerates permutations and replays', () => {
  let state = createMatch({ mages: ['xaxos', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  for (let step = 0; step < 500 && !state.game.gameOver; step += 1) {
    if (state.game.pendingDecision && state.game.pendingDecision.kind === 'reorder_turn_order') break;
    const choices = allActions(state);
    const decisions = choices.filter(({ action }) => action.type === 'decide');
    let choice;
    if (decisions.length > 0) {
      choice = decisions.find(({ action }) =>
        action.args[1].kind === 'choose_optional' && action.args[1].accepted === true) || decisions[0];
    } else {
      choice = choices.find(({ action }) => action.type === 'ability')
        || choices.find(({ action }) => action.type === 'play')
        || choices.find(({ action }) => action.type === 'charge')
        || choices.find(({ action }) => action.type === 'main')
        || choices.find(({ action }) => action.type === 'cast')
        || choices.find(({ action }) => action.type === 'endTurn')
        || choices[0];
    }
    assert.ok(choice, 'the real game needs a legal action before reordering');
    state = apply(state, choice.seat, clone(choice.action));
  }
  const decision = state.game.pendingDecision;
  assert.equal(decision.kind, 'reorder_turn_order');
  const ownerSeat = state.seats.findIndex((seat) =>
    seat.playerId === state.game.pendingEffect.sourcePlayerId);
  assert.ok(ownerSeat >= 0);
  const ownerActions = actionsFor(state, ownerSeat);
  let expectedPermutations = 1;
  for (let count = 2; count <= decision.cards.length; count += 1) expectedPermutations *= count;
  assert.equal(ownerActions.length, expectedPermutations);
  const indexes = decision.cards.map((card) => card.index);
  const seenOrders = new Set();
  for (const action of ownerActions) {
    assert.equal(action.type, 'decide');
    assert.equal(action.args[1].kind, 'reorder_turn_order');
    assert.equal(action.args[1].order.length, indexes.length);
    assert.equal(new Set(action.args[1].order).size, indexes.length);
    assert.ok(action.args[1].order.every((index) => indexes.includes(index)));
    seenOrders.add(action.args[1].order.join(','));
  }
  assert.equal(seenOrders.size, expectedPermutations);
  const otherSeat = ownerSeat === 0 ? 1 : 0;
  assert.deepEqual(actionsFor(state, otherSeat), []);
  const snapshot = clone(state);
  const reversed = ownerActions.find((action) =>
    action.args[1].order.join(',') === [...indexes].reverse().join(','));
  assert.ok(reversed);
  expectCode(() => apply(state, otherSeat, reversed), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, ownerSeat, {
    type: 'decide',
    args: [decision.id, { kind: 'reorder_turn_order', order: indexes.slice(0, -1) }],
  }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, ownerSeat, {
    type: 'decide',
    args: [decision.id, { kind: 'reorder_turn_order', order: [...indexes, indexes[0]] }],
  }), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);
  const next = apply(state, ownerSeat, reversed);
  assert.equal(next.game.pendingDecision, null);
  assert.deepEqual(next.game.turnOrderDeck, [...decision.cards].reverse().map((card) => card.cardId));
  assertReplay(next);

  const synthetic = clone(state);
  synthetic.game.pendingDecision = {
    id: 'reorder-cross',
    prompt: 'Reorder public deck',
    kind: 'reorder_turn_order',
    cards: [{ index: 0, cardId: 'a' }, { index: 1, cardId: 'b' }],
  };
  synthetic.game.pendingEffect = {
    ...synthetic.game.pendingEffect,
    sourcePlayerId: state.seats[1].playerId,
    effectPlayerId: state.seats[0].playerId,
  };
  assert.equal(actionsFor(synthetic, 1).length, 2);
  assert.deepEqual(actionsFor(synthetic, 0), []);

  const tooMany = clone(state);
  tooMany.game.pendingDecision = {
    id: 'reorder-too-many',
    prompt: 'Reorder too many',
    kind: 'reorder_turn_order',
    cards: Array.from({ length: 7 }, (_, index) => ({ index, cardId: `card-${index}` })),
  };
  assert.throws(() => actionsFor(tooMany, ownerSeat), (error) => {
    assert.equal(error.code, 'UNSUPPORTED_DECISION');
    assert.ok(error.unsupportedKinds.includes('reorder_turn_order'));
    return true;
  });
});

test('distribute_cards assigns every Vortex card to listed players and keeps details owner-only', () => {
  const base = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  const state = clone(base);
  const cards = [0, 1].map((index) => ({
    cardId: state.game.nemesis.strikeDeck[index],
    instanceId: state.game.nemesis.strikeDeckInstanceIds[index],
  }));
  const players = state.game.players.map((player) => player.id);
  state.game.pendingDecision = {
    id: 'distribute-1',
    prompt: 'Distribute cards',
    kind: 'distribute_cards',
    source: 'nemesis_specific_deck',
    destination: 'discard',
    cards,
    players,
  };
  state.game.pendingEffect = {
    remainingEffects: [],
    awaiting: {
      kind: 'distribute_nemesis_specific_deck_cards',
      amount: cards.length,
      selection: 'top',
      destination: 'discard',
    },
  };
  const ownerActions = actionsFor(state, 0);
  assert.equal(ownerActions.length, players.length ** cards.length);
  for (const action of ownerActions) {
    assert.equal(action.type, 'decide');
    assert.equal(action.args[1].kind, 'distribute_cards');
    const assignments = action.args[1].assignments;
    assert.equal(assignments.length, cards.length);
    assert.equal(new Set(assignments.map((item) => item.instanceId)).size, cards.length);
    assert.ok(assignments.every((item) =>
      cards.some((card) => card.instanceId === item.instanceId) && players.includes(item.playerId)));
  }
  assert.deepEqual(actionsFor(state, 1), []);
  assert.ok(!JSON.stringify(actionsFor(state, 1)).includes(cards[0].instanceId));
  const snapshot = clone(state);
  const chosen = ownerActions.find((action) =>
    action.args[1].assignments[0].playerId === players[1] &&
    action.args[1].assignments[1].playerId === players[0]);
  assert.ok(chosen);
  expectCode(() => apply(state, 1, chosen), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, 0, {
    type: 'decide',
    args: ['distribute-1', { kind: 'distribute_cards', assignments: [chosen.args[1].assignments[0]] }],
  }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, 0, {
    type: 'decide',
    args: ['distribute-1', {
      kind: 'distribute_cards',
      assignments: [
        chosen.args[1].assignments[0],
        { instanceId: cards[1].instanceId, playerId: 'missing-player' },
      ],
    }],
  }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, 0, {
    type: 'decide',
    args: ['distribute-1', {
      kind: 'distribute_cards',
      assignments: [chosen.args[1].assignments[0], chosen.args[1].assignments[0]],
    }],
  }), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);
  const next = apply(state, 0, chosen);
  assert.equal(next.game.pendingDecision, null);
  assert.ok(!next.game.nemesis.strikeDeckInstanceIds.includes(cards[0].instanceId));
  assert.ok(!next.game.nemesis.strikeDeckInstanceIds.includes(cards[1].instanceId));
  assert.ok(next.game.players[1].discard.includes(cards[0].cardId));
  assert.ok(next.game.players[0].discard.includes(cards[1].cardId));
  assert.ok(next.history.steps.length > state.history.steps.length);

  const tooMany = clone(state);
  tooMany.game.pendingDecision.cards = Array.from({ length: 10 }, (_, index) => ({
    cardId: 'spark',
    instanceId: `too-many-${index}`,
  }));
  assert.throws(() => actionsFor(tooMany, 0), (error) => {
    assert.equal(error.code, 'UNSUPPORTED_DECISION');
    assert.ok(error.unsupportedKinds.includes('distribute_cards'));
    return true;
  });
});

test('a full multi-round game stays replayable and exercises common decisions', () => {
  let state = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 123);
  const commandCounts = {};
  const decisionCounts = {};
  for (let step = 0; step < 400 && !state.game.gameOver; step += 1) {
    const choice = chooseAction(state);
    assert.ok(choice, 'full game needs a legal action');
    if (choice.action.type === 'decide') {
      const kind = state.game.pendingDecision.kind;
      decisionCounts[kind] = (decisionCounts[kind] || 0) + 1;
    }
    commandCounts[choice.action.type] = (commandCounts[choice.action.type] || 0) + 1;
    const next = apply(state, choice.seat, clone(choice.action));
    assert.notDeepEqual(next, state);
    state = next;
  }
  assert.equal(state.game.gameOver, true);
  assert.ok(state.history.steps.length > 100);
  assert.ok(commandCounts.play > 0);
  assert.ok(commandCounts.prep > 0);
  assert.ok(commandCounts.cast > 0);
  assert.ok(commandCounts.buy > 0);
  assert.ok(commandCounts.focus > 0);
  assert.ok(commandCounts.charge > 0);
  assert.ok(commandCounts.endTurn > 0);
  assert.ok(decisionCounts.confirm_nemesis_draw > 0);
  assert.ok(decisionCounts.confirm_nemesis_effect > 0);
  assert.ok(decisionCounts.choose_one > 0);
  assert.ok(decisionCounts.choose_optional > 0);
  assert.ok(decisionCounts.select_damage_target > 0);
  assert.ok(decisionCounts.select_player_target > 0);
  assert.ok(decisionCounts.select_cards > 0);
  assertReplay(state);
});

function pickDriveDecision(decisions) {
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
    if (kind === 'choose_one') {
      return matches.find(({ action }) => action.args[1].optionId === 'damage') || matches[0];
    }
    return matches[0];
  }
  return decisions[0];
}

function decisionSeatChoice(state) {
  const decisions = allActions(state).filter(({ action }) => action.type === 'decide');
  return decisions.length > 0 ? pickDriveDecision(decisions) : null;
}

function activeSeatOf(state) {
  return state.seats.findIndex((seat) => seat.playerId === state.game.currentTurn);
}

function activeMainActions(state) {
  const seat = activeSeatOf(state);
  if (seat < 0 || state.game.currentPhase !== 'main' || state.game.pendingDecision ||
    state.game.pendingEffect || state.game.gameOver) {
    return [];
  }
  return actionsFor(state, seat);
}

function driveChoice(state, chooser, predicate, maxSteps = 250) {
  let current = state;
  for (let step = 0; step < maxSteps && !current.game.gameOver; step += 1) {
    if (predicate(current)) return current;
    const choice = chooser(current);
    assert.ok(choice, `driveChoice needs a legal action before step ${step}`);
    const next = apply(current, choice.seat, clone(choice.action));
    assert.notDeepEqual(next, current);
    current = next;
  }
  assert.ok(predicate(current), 'driveChoice did not reach the requested state');
  return current;
}

function playableCard(action) {
  const card = data.getCard(action.args[1]);
  return card.type === 'gem' || card.type === 'relic' || card.type === 'treasure';
}

function createScenarioMatch(mages, nemesis, difficulty, seed, marketSetup) {
  const scenario = data.createMultiPlayerScenario([...mages], nemesis, difficulty, seed, marketSetup);
  const game = engine.createGame(scenario);
  const history = replay.beginReplay(game);
  const state = {
    game,
    history,
    seed,
    seatCount: mages.length,
    mages: [...mages],
    nemesis,
    difficulty,
    seats: game.players.map((player, seatIndex) => ({
      seatIndex,
      playerId: player.id,
      mageType: player.mageType,
    })),
  };
  const exec = (type, ...args) => replay.execute(state.game, state.history, type, ...args);
  exec('mageSetup');
  exec('startTurn');
  if (!state.game.pendingDecision && state.game.currentTurn && state.game.currentTurn !== 'nemesis' &&
    engine.getCastableSpells(state.game, state.game.currentTurn).length === 0) {
    exec('preppedEffects', state.game.currentTurn, 'casting_phase_end');
    exec('inPlayEffects', state.game.currentTurn, 'casting_phase_end');
    exec('phase', 'main');
    exec('preppedEffects', state.game.currentTurn, 'main_phase');
  }
  return state;
}

test('buySpecific is exposed only for an affordable revealed specific pile in the active main phase', () => {
  let state = createMatch({ mages: ['jian', 'brama'], nemesis: 'prince_of_gluttons', difficulty: 'standard' }, 0);
  const activeSeat = activeSeatOf(state);
  assert.equal(activeSeat, 1);
  assert.ok(!actionsFor(state, activeSeat).some((action) => action.type === 'buySpecific'));

  state = driveChoice(state, (current) => {
    const decision = decisionSeatChoice(current);
    if (decision) return decision;
    const seat = activeSeatOf(current);
    if (seat < 0) return null;
    const actions = actionsFor(current, seat);
    const play = actions.find((action) => action.type === 'play' && playableCard(action));
    if (play) return { seat, action: play };
    const endTurn = actions.find((action) => action.type === 'endTurn');
    return endTurn ? { seat, action: endTurn } : null;
  }, (current) => activeMainActions(current).some((action) => action.type === 'buySpecific'), 30);

  const actions = actionsFor(state, activeSeat);
  const buySpecific = actions.find((action) => action.type === 'buySpecific');
  assert.ok(buySpecific);
  const playerId = state.seats[activeSeat].playerId;
  assert.deepEqual(buySpecific, { type: 'buySpecific', args: [playerId] });
  assert.deepEqual(actionsFor(state, activeSeat === 0 ? 1 : 0), []);

  const otherSeat = activeSeat === 0 ? 1 : 0;
  const otherId = state.seats[otherSeat].playerId;
  const snapshot = clone(state);
  const topBefore = state.game.nemesis.strikeDeck[0];
  assert.equal(project(state, activeSeat).specificPurchase, topBefore);
  assert.equal('specificPurchase' in project(state, otherSeat), false);
  const nextTop = state.game.nemesis.strikeDeck[1];
  const topCard = data.getCard(topBefore);
  const spendType = topCard.type === 'gem' ? 'gem'
    : topCard.type === 'spell' ? 'spell'
    : topCard.type === 'relic' ? 'relic' : 'general';
  const aetherBefore = engine.getSpendableAether(state.game.players[activeSeat], spendType);
  expectCode(() => apply(state, otherSeat, buySpecific), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, { type: 'buySpecific', args: [otherId] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, { type: 'buySpecific', args: [playerId, 0] }), 'ILLEGAL_ACTION');
  const casting = clone(state);
  casting.game.currentPhase = 'casting';
  assert.ok(!actionsFor(casting, activeSeat).some((action) => action.type === 'buySpecific'));
  expectCode(() => apply(casting, activeSeat, buySpecific), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);

  const next = apply(state, activeSeat, buySpecific);
  assert.equal(next.game.nemesis.strikeDeck[0], nextTop);
  assert.ok(next.game.players[activeSeat].discard.includes(topBefore));
  assert.equal(engine.getSpendableAether(next.game.players[activeSeat], spendType),
    aetherBefore - topCard.cost);
  assert.ok(next.history.steps.some((step) => step.command.type === 'buySpecific'));
  assert.deepEqual(state, snapshot);
  assertReplay(next);

  const noSpecificPile = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  const rageSeat = activeSeatOf(noSpecificPile);
  const rageId = noSpecificPile.seats[rageSeat].playerId;
  assert.ok(!actionsFor(noSpecificPile, rageSeat).some((action) => action.type === 'buySpecific'));
  expectCode(() => apply(noSpecificPile, rageSeat, { type: 'buySpecific', args: [rageId] }), 'ILLEGAL_ACTION');
});

test('discardPower is exposed for payable Power cards and resolves into the real discard decision', () => {
  let state = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 2);
  state = driveChoice(state, (current) => {
    const decision = decisionSeatChoice(current);
    if (decision) return decision;
    const seat = activeSeatOf(current);
    if (seat < 0) return null;
    const actions = actionsFor(current, seat);
    const play = actions.find((action) => action.type === 'play' && playableCard(action));
    if (play) return { seat, action: play };
    for (const type of ['charge', 'buy', 'prep', 'main', 'cast', 'endTurn']) {
      const found = actions.find((action) => action.type === type);
      if (found) return { seat, action: found };
    }
    return actions.length > 0 ? { seat, action: actions[0] } : null;
  }, (current) => activeMainActions(current).some((action) => action.type === 'discardPower'), 200);

  const activeSeat = activeSeatOf(state);
  const playerId = state.seats[activeSeat].playerId;
  const actions = actionsFor(state, activeSeat);
  const discardPower = actions.find((action) => action.type === 'discardPower');
  assert.ok(discardPower);
  assert.equal(discardPower.args[0], playerId);
  const target = project(state, activeSeat).powerTargets.find(item => item.instanceId === discardPower.args[1]);
  assert.ok(target);
  assert.equal(state.game.nemesis.playArea[target.position - 1].cardId, target.cardId);
  assert.equal('powerTargets' in project(state, 1 - activeSeat), false);
  assert.ok(typeof discardPower.args[1] === 'string' && discardPower.args[1].length > 0);
  assert.ok(state.game.nemesis.playArea.some((card) =>
    card.instanceId === discardPower.args[1] && card.cardType === 'power'));
  assert.deepEqual(actionsFor(state, activeSeat === 0 ? 1 : 0), []);

  const otherSeat = activeSeat === 0 ? 1 : 0;
  const otherId = state.seats[otherSeat].playerId;
  const snapshot = clone(state);
  expectCode(() => apply(state, otherSeat, discardPower), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, { type: 'discardPower', args: [playerId, 'missing-instance'] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, { type: 'discardPower', args: [otherId, discardPower.args[1]] }), 'ILLEGAL_ACTION');
  const casting = clone(state);
  casting.game.currentPhase = 'casting';
  assert.ok(!actionsFor(casting, activeSeat).some((action) => action.type === 'discardPower'));
  expectCode(() => apply(casting, activeSeat, discardPower), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);

  const next = apply(state, activeSeat, discardPower);
  assert.ok(next.history.steps.some((step) => step.command.type === 'discardPower'));
  assert.ok(next.game.pendingNemesisDiscard);
  assert.equal(next.game.pendingNemesisDiscard.playerId, playerId);
  assert.equal(next.game.pendingNemesisDiscard.cardInstanceId, discardPower.args[1]);
  assert.ok(next.game.pendingDecision);
  assert.deepEqual(state, snapshot);
  assertReplay(next);
});


test('preppedCard exposes return-to-hand choices and replays the returned card', () => {
  const target = 'arcane_nexus';
  let state = createMatch({ mages: ['jian', 'brama'], nemesis: 'the_timeless', difficulty: 'standard' }, 0);
  state = driveChoice(state, (current) => {
    const decision = decisionSeatChoice(current);
    if (decision) return decision;
    const seat = activeSeatOf(current);
    if (seat < 0) return null;
    const actions = actionsFor(current, seat);
    const player = current.game.players[seat];
    if (player.hand.includes(target)) {
      const prep = actions.find((action) => action.type === 'prep' && action.args[1] === target);
      if (prep) return { seat, action: prep };
    }
    const pileIndex = current.game.market.piles.findIndex((pile) => pile.cardId === target);
    const buyTarget = actions.find((action) => action.type === 'buy' && action.args[1] === pileIndex);
    if (buyTarget) return { seat, action: buyTarget };
    const play = actions.find((action) => action.type === 'play' && playableCard(action));
    if (play) return { seat, action: play };
    const buy = actions.find((action) => action.type === 'buy');
    if (buy) return { seat, action: buy };
    for (const type of ['main', 'cast', 'endTurn']) {
      const found = actions.find((action) => action.type === type);
      if (found) return { seat, action: found };
    }
    return actions.length > 0 ? { seat, action: actions[0] } : null;
  }, (current) => activeMainActions(current).some((action) => action.type === 'preppedCard'), 200);

  const activeSeat = activeSeatOf(state);
  const playerId = state.seats[activeSeat].playerId;
  const actions = actionsFor(state, activeSeat);
  const preppedCard = actions.find((action) => action.type === 'preppedCard');
  assert.ok(preppedCard);
  assert.equal(preppedCard.args[0], playerId);
  const choice = preppedCard.args[1];
  assert.ok(choice && typeof choice === 'object');
  assert.equal(choice.zone, 'played_this_turn');
  assert.ok(state.game.players[activeSeat].playedThisTurn.includes(choice.cardId));
  assert.deepEqual(actionsFor(state, activeSeat === 0 ? 1 : 0), []);

  const otherSeat = activeSeat === 0 ? 1 : 0;
  const snapshot = clone(state);
  expectCode(() => apply(state, otherSeat, preppedCard), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, {
    type: 'preppedCard',
    args: [playerId, { ...choice, index: 99 }],
  }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, {
    type: 'preppedCard',
    args: [playerId, { ...choice, cardId: 'spark' }],
  }), 'ILLEGAL_ACTION');
  const casting = clone(state);
  casting.game.currentPhase = 'casting';
  assert.ok(!actionsFor(casting, activeSeat).some((action) => action.type === 'preppedCard'));
  expectCode(() => apply(casting, activeSeat, preppedCard), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);

  const handBefore = [...state.game.players[activeSeat].hand];
  const next = apply(state, activeSeat, preppedCard);
  assert.ok(next.game.players[activeSeat].hand.includes(choice.cardId));
  assert.equal(next.game.players[activeSeat].hand.length, handBefore.length + 1);
  assert.ok(next.history.steps.some((step) => step.command.type === 'preppedCard'));
  assert.deepEqual(state, snapshot);
  assertReplay(next);
});

test('preppedSpell exposes manual while-prepped actions and rejects wrong breaches or seats', () => {
  const slots = [
    'vriswood_amber', 'diamond_cluster', 'burning_opal',
    'flexing_dagger', 'bottled_vortex',
    'lava_tendril', 'essence_theft', 'oblivion_swell', 'arcane_nexus',
  ];
  const target = 'oblivion_swell';
  let state = createScenarioMatch(
    ['jian', 'brama'], 'the_timeless', 'standard', 0, { mode: 'manual', slots },
  );
  assertReplay(state);
  state = driveChoice(state, (current) => {
    const decision = decisionSeatChoice(current);
    if (decision) return decision;
    const seat = activeSeatOf(current);
    if (seat < 0) return null;
    const actions = actionsFor(current, seat);
    const player = current.game.players[seat];
    if (player.hand.includes(target)) {
      const prep = actions.find((action) => action.type === 'prep' && action.args[1] === target);
      if (prep) return { seat, action: prep };
    }
    const pileIndex = current.game.market.piles.findIndex((pile) => pile.cardId === target);
    const buyTarget = actions.find((action) => action.type === 'buy' && action.args[1] === pileIndex);
    if (buyTarget) return { seat, action: buyTarget };
    const play = actions.find((action) => action.type === 'play' && playableCard(action));
    if (play) return { seat, action: play };
    const upgrade = actions.find((action) => action.type === 'buy' && action.args[1] === 1);
    if (upgrade) return { seat, action: upgrade };
    if (actions.some((action) => action.type === 'main')) {
      return { seat, action: actions.find((action) => action.type === 'main') };
    }
    const endTurn = actions.find((action) => action.type === 'endTurn');
    if (endTurn) return { seat, action: endTurn };
    const cast = actions.find((action) => action.type === 'cast');
    if (cast) return { seat, action: cast };
    return actions.length > 0 ? { seat, action: actions[0] } : null;
  }, (current) => activeMainActions(current).some((action) => action.type === 'preppedSpell'), 200);

  const activeSeat = activeSeatOf(state);
  const playerId = state.seats[activeSeat].playerId;
  const actions = actionsFor(state, activeSeat);
  const preppedSpell = actions.find((action) => action.type === 'preppedSpell');
  assert.ok(preppedSpell);
  assert.equal(preppedSpell.args[0], playerId);
  const [, breachIndex, spellIndex] = preppedSpell.args;
  const breach = state.game.players[activeSeat].breaches.find((item) => item.index === breachIndex);
  assert.ok(breach);
  assert.equal(breach.prepSpells[spellIndex], target);
  assert.deepEqual(actionsFor(state, activeSeat === 0 ? 1 : 0), []);

  const otherSeat = activeSeat === 0 ? 1 : 0;
  const snapshot = clone(state);
  expectCode(() => apply(state, otherSeat, preppedSpell), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, {
    type: 'preppedSpell', args: [playerId, 99, spellIndex],
  }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, {
    type: 'preppedSpell', args: [playerId, breachIndex, 99],
  }), 'ILLEGAL_ACTION');
  const casting = clone(state);
  casting.game.currentPhase = 'casting';
  assert.ok(!actionsFor(casting, activeSeat).some((action) => action.type === 'preppedSpell'));
  expectCode(() => apply(casting, activeSeat, preppedSpell), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);

  const aetherBefore = engine.getSpendableAether(state.game.players[activeSeat], 'general');
  const next = apply(state, activeSeat, preppedSpell);
  assert.equal(next.game.pendingDecision, null);
  assert.equal(engine.getSpendableAether(next.game.players[activeSeat], 'general'), aetherBefore + 1);
  assert.ok(next.history.steps.some((step) => step.command.type === 'preppedSpell'));
  assert.deepEqual(state, snapshot);
  assertReplay(next);
});

test('inPlay is exposed for face-up manual Main Phase player cards and replays its activation', () => {
  let state = createMatch({ mages: ['tressa', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 0);
  assert.equal(state.game.pendingDecision.kind, 'select_cards');
  const setup = actionsFor(state, 0).find((action) =>
    action.type === 'decide' && action.args[1].choices &&
    action.args[1].choices.some((item) => item.cardId === 'breach_stance'));
  assert.ok(setup);
  state = apply(state, 0, setup);
  assertReplay(state);

  const activeSeat = activeSeatOf(state);
  assert.equal(activeSeat, 0);
  const playerId = state.seats[activeSeat].playerId;
  const actions = actionsFor(state, activeSeat);
  const inPlay = actions.find((action) => action.type === 'inPlay');
  assert.ok(inPlay);
  assert.deepEqual(inPlay, { type: 'inPlay', args: [playerId, 0] });
  assert.equal(state.game.players[activeSeat].playerCardsInPlay[0], 'breach_stance');
  assert.deepEqual(actionsFor(state, activeSeat === 0 ? 1 : 0), []);

  const otherSeat = activeSeat === 0 ? 1 : 0;
  const snapshot = clone(state);
  expectCode(() => apply(state, otherSeat, inPlay), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, { type: 'inPlay', args: [playerId, 99] }), 'ILLEGAL_ACTION');
  expectCode(() => apply(state, activeSeat, {
    type: 'inPlay', args: [state.seats[otherSeat].playerId, 0],
  }), 'ILLEGAL_ACTION');
  const casting = clone(state);
  casting.game.currentPhase = 'casting';
  assert.ok(!actionsFor(casting, activeSeat).some((action) => action.type === 'inPlay'));
  expectCode(() => apply(casting, activeSeat, inPlay), 'ILLEGAL_ACTION');
  assert.deepEqual(state, snapshot);

  const next = apply(state, activeSeat, inPlay);
  assert.equal(next.game.pendingDecision && next.game.pendingDecision.kind, 'choose_optional');
  assert.ok(next.history.steps.some((step) => step.command.type === 'inPlay'));
  assert.deepEqual(state, snapshot);
  assertReplay(next);
});
