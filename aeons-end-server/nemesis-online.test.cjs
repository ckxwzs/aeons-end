'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const match = require('./match.cjs');
const engine = require('../aeons-end-engine/dist/engine.js');
const data = require('../aeons-end-engine/dist/data.js');
const replay = require('../aeons-end-engine/dist/engine/replay.js');
const { projectBoard } = require('./projection.cjs');
const { startServer } = require('./server.cjs');

const NEMESIS_CASES = [
  { nemesis: 'rageborne', mages: ['jian', 'brama'], expansions: ['aeons_end'], counters: { fury: 1 } },
  { nemesis: 'prince_of_gluttons', mages: ['jian', 'brama'], expansions: ['aeons_end'] },
  { nemesis: 'carapace_queen', mages: ['jian', 'brama'], expansions: ['aeons_end'] },
  { nemesis: 'crooked_mask', mages: ['nook', 'indira'], expansions: ['beyond_the_breach'] },
  {
    nemesis: 'horde_crone', mages: ['nym', 'reeve'], expansions: ['aeons_end', 'the_depths'],
  },
  {
    nemesis: 'blight_lord', mages: ['malastar', 'brama'], expansions: ['aeons_end', 'the_nameless'],
  },
  {
    nemesis: 'wayward_one', mages: ['malastar', 'brama'], expansions: ['aeons_end', 'the_nameless'],
  },
  { nemesis: 'oracle_of_filth', mages: ['nook', 'indira'], expansions: ['beyond_the_breach'] },
  { nemesis: 'twice_dead_prophet', mages: ['nook', 'indira'], expansions: ['beyond_the_breach'], counters: { nemesis: 2 } },
  { nemesis: 'the_terror_in_brass', mages: ['nook', 'indira'], expansions: ['beyond_the_breach'] },
  {
    nemesis: 'the_timeless', mages: ['inco', 'qu'], expansions: ['beyond_the_breach', 'the_surface'],
    counters: { nemesis: 0 },
  },
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeMatch(spec, seed = 7, difficulty = 'standard') {
  return match.createMatch({
    mages: spec.mages, nemesis: spec.nemesis, difficulty, expansions: spec.expansions,
  }, seed);
}

function findAction(actions, predicate) {
  const found = actions.find(predicate);
  assert.ok(found, 'expected legal action must exist');
  return found;
}

test('nemesis projections expose public counters and pile counts without leaking hidden zones', () => {
  for (const spec of NEMESIS_CASES) {
    const state = makeMatch(spec);
    const game = state.game;
    const player = game.players[0];
    player.bonusAether = 0;
    player.aetherTokens = 0;
    player.conditionalAetherEarned = {};
    player.regularAetherSpent = 0;
    player.condAetherSpent = {};

    player.hand = ['SECRET_OWN_HAND'];
    game.players[1].hand = ['SECRET_OTHER_HAND'];
    player.deck = ['SECRET_OWN_DECK'];
    player.discard = ['SECRET_OWN_DISCARD'];
    player.specificDeck = ['SECRET_OWN_SPECIFIC'];
    game.nemesis.deck = ['SECRET_NEMESIS_DECK'];
    game.turnOrderDeck = ['SECRET_TURN_DECK'];
    game.turnOrderDiscard = ['SECRET_TURN_DISCARD'];
    game.nemesis.corruptionDeck = spec.nemesis === 'crooked_mask' ? ['SECRET_CORRUPTION'] : undefined;
    game.nemesis.strikeDeck = ['SECRET_STRIKE_CARD'];
    game.nemesis.strikeDiscard = ['SECRET_STRIKE_DISCARD'];

    const seat0 = projectBoard(game, 0);
    const seat1 = projectBoard(game, 1);
    const text0 = JSON.stringify(seat0);
    const text1 = JSON.stringify(seat1);
    for (const secret of [
      'SECRET_OWN_DECK', 'SECRET_OWN_DISCARD', 'SECRET_OWN_SPECIFIC',
      'SECRET_NEMESIS_DECK', 'SECRET_TURN_DECK', 'SECRET_TURN_DISCARD',
      'SECRET_CORRUPTION', 'SECRET_STRIKE_CARD', 'SECRET_STRIKE_DISCARD',
    ]) {
      assert.equal(text0.includes(secret), false, `${spec.nemesis} seat 0 leaked ${secret}`);
      assert.equal(text1.includes(secret), false, `${spec.nemesis} seat 1 leaked ${secret}`);
    }
    assert.equal(text0.includes('SECRET_OWN_HAND'), true, 'own hand stays visible to its seat');
    assert.equal(text0.includes('SECRET_OTHER_HAND'), false);
    assert.equal(text1.includes('SECRET_OTHER_HAND'), true);
    assert.equal(text1.includes('SECRET_OWN_HAND'), false);

    if (spec.counters) assert.deepEqual(seat0.nemesis.counters, spec.counters);
    else assert.equal(seat0.nemesis.counters, undefined);

    if (spec.nemesis === 'carapace_queen' || spec.nemesis === 'wayward_one') {
      assert.equal(seat0.nemesis.specificDeckCount, undefined);
    } else {
      assert.equal(seat0.nemesis.specificDeckCount, 1, `${spec.nemesis} public pile count`);
      assert.equal(text0.includes(seat0.nemesis.specificDeckCount), true);
    }
    if (spec.nemesis === 'horde_crone' || spec.nemesis === 'the_timeless') {
      assert.equal(seat0.nemesis.specificDiscardCount, 1);
    } else {
      assert.equal(seat0.nemesis.specificDiscardCount, undefined);
    }
    if (spec.nemesis === 'crooked_mask') {
      assert.equal(seat0.nemesis.corruptionDeckCount, 1);
    } else {
      assert.equal(seat0.nemesis.corruptionDeckCount, undefined);
    }
  }
});

test('public face-up attached and set-aside Nemesis cards stay visible in projection', () => {
  const state = makeMatch(NEMESIS_CASES.find((spec) => spec.nemesis === 'twice_dead_prophet'));
  state.game.nemesis.playArea = [{
    cardId: 'prophecy_of_fire',
    cardType: 'power',
    placedAt: 4,
    instanceId: 'SECRET_PLAY_INSTANCE',
    powerTokens: 3,
    underCards: ['deathless_return'],
    underCardInstanceIds: ['SECRET_UNDER_INSTANCE'],
  }];
  state.game.nemesis.setAsideCards = [{
    cardId: 'beyond_time_and_space',
    cardType: 'power',
    placedAt: 5,
    instanceId: 'SECRET_SET_ASIDE_INSTANCE',
    powerTokens: 0,
  }];
  const view = projectBoard(state.game, 0);
  assert.deepEqual(view.nemesis.playArea, [{
    cardId: 'prophecy_of_fire',
    position: 4,
    lifeTokens: 0,
    powerTokens: 3,
    underCards: ['deathless_return'],
  }]);
  assert.deepEqual(view.nemesis.setAsideCards, [{
    cardId: 'beyond_time_and_space',
    position: 5,
    lifeTokens: 0,
    powerTokens: 0,
  }]);
  assert.equal(JSON.stringify(view).includes('SECRET_'), false);
});

function queenHuskSplitState() {
  const state = makeMatch(NEMESIS_CASES.find((spec) => spec.nemesis === 'carapace_queen'));
  const game = state.game;
  game.pendingDecision = null;
  game.pendingEffect = null;
  game.nemesisResolution = null;
  const player = game.players[0];
  game.currentTurn = player.id;
  game.currentPhase = 'casting';
  game.nemesis.subBoardTokens = [
    { instanceId: 'queen-husk-1', tokenId: 'husk', regionId: 'h1', lifeTokens: 1, maxLifeTokens: 1 },
    { instanceId: 'queen-husk-2', tokenId: 'husk', regionId: 'h2', lifeTokens: 1, maxLifeTokens: 1 },
    { instanceId: 'queen-husk-3', tokenId: 'husk', regionId: 'h3', lifeTokens: 1, maxLifeTokens: 1 },
  ];
  const promptParams = { amount: 2, cost: 1, token: 'husk' };
  const awaiting = {
    kind: 'choose_optional',
    prompt: 'Suffer 1 damage to distribute the damage among husks?',
    promptKey: 'engine.queen.distributeHuskDamage.prompt',
    promptParams,
    effects: [{ kind: 'distribute_sub_board_token_damage', playerId: player.id, amount: 2 }],
  };
  game.pendingDecision = {
    id: 'queen-optional-split',
    kind: 'choose_optional',
    prompt: awaiting.prompt,
    promptKey: awaiting.promptKey,
    promptParams,
    accept: { id: 'accept', label: 'Yes', labelKey: 'engine.option.yes' },
    skip: { id: 'skip', label: 'No', labelKey: 'engine.option.no' },
  };
  game.pendingEffect = {
    sourcePlayerId: player.id,
    effectPlayerId: player.id,
    sourceCardId: 'lava_tendril',
    remainingEffects: [],
    awaiting,
  };
  return state;
}

test('Carapace Queen husk split and divided damage allocation are authoritative and projected', () => {
  let state = queenHuskSplitState();
  const playerId = state.game.players[0].id;
  const before = match.project(state, 0);
  assert.deepEqual(before.choice, {
    kind: 'choose_optional',
    promptKey: 'engine.queen.distributeHuskDamage.prompt',
    promptParams: { amount: 2, cost: 1, token: 'husk' },
  });
  assert.equal(match.project(state, 1).choice, undefined);
  assert.ok(match.project(state, 1).actions.length === 0);

  const accept = findAction(before.actions, (action) =>
    action.type === 'decide' && action.args[1].kind === 'choose_optional' && action.args[1].accepted === true);
  state = match.apply(state, 0, clone(accept));
  const split = match.project(state, 0);
  assert.equal(split.choice.kind, 'allocate_divided_damage');
  assert.equal(split.choice.total, 2);
  assert.equal(split.choice.remaining, 0);
  assert.deepEqual(split.choice.targets.map((target) => ({
    id: target.id, tokenId: target.tokenId, regionId: target.regionId, amount: target.amount,
  })), [
    { id: 'sub-board:queen-husk-1', tokenId: 'husk', regionId: 'h1', amount: 1 },
    { id: 'sub-board:queen-husk-2', tokenId: 'husk', regionId: 'h2', amount: 1 },
    { id: 'sub-board:queen-husk-3', tokenId: 'husk', regionId: 'h3', amount: 0 },
  ]);
  assert.equal(state.game.players[0].hp, 9, 'accepting the split costs 1 life');
  assert.equal(match.project(state, 1).choice, undefined);

  const remove = findAction(split.actions, (action) =>
    action.type === 'decide' && action.args[1].action === 'remove' &&
    action.args[1].targetId === 'sub-board:queen-husk-1');
  state = match.apply(state, 0, clone(remove));
  const afterRemove = match.project(state, 0);
  assert.equal(afterRemove.choice.remaining, 1);
  const add = findAction(afterRemove.actions, (action) =>
    action.type === 'decide' && action.args[1].action === 'add' &&
    action.args[1].targetId === 'sub-board:queen-husk-3');
  state = match.apply(state, 0, clone(add));
  const afterAdd = match.project(state, 0);
  assert.equal(afterAdd.choice.remaining, 0);
  const confirm = findAction(afterAdd.actions, (action) =>
    action.type === 'decide' && action.args[1].action === 'confirm');
  state = match.apply(state, 0, clone(confirm));

  assert.equal(state.game.pendingDecision, null);
  assert.equal(state.game.pendingEffect, null);
  assert.deepEqual(state.game.nemesis.subBoardTokens.map((token) => token.regionId), ['h1']);
  assert.equal(state.game.players[0].hp, 9);
  assert.equal(match.project(state, 0).choice, undefined);
  assert.ok(state.game.currentTurn === playerId);
});

test('Crooked Mask Corruption selection is owner-only, replayable and projects the next prompt', () => {
  const state = makeMatch(NEMESIS_CASES.find((spec) => spec.nemesis === 'crooked_mask'));
  const game = state.game;
  game.pendingDecision = null;
  game.pendingEffect = null;
  game.nemesisResolution = null;
  const player = game.players[0];
  game.currentTurn = player.id;
  game.currentPhase = 'casting';
  player.hand = ['blind_abandon_btb', ...player.hand.slice(0, 4)];
  game.pendingDecision = {
    id: 'corruption-choice',
    kind: 'select_cards',
    source: 'hand',
    candidates: [{
      playerId: player.id,
      zone: 'hand',
      index: 0,
      cardId: 'blind_abandon_btb',
      cardName: 'Blind Abandon (Beyond the Breach)',
    }],
    min: 1,
    max: 1,
    prompt: 'Choose a Corruption in hand to resolve before Casting',
    promptKey: 'engine.prompt.resolveCorruptionBeforeCasting',
  };
  game.pendingEffect = {
    sourcePlayerId: player.id,
    effectPlayerId: player.id,
    remainingEffects: [],
    awaiting: { kind: 'resolve_corruptions', timing: 'turn_start' },
  };
  const view = match.project(state, 0);
  assert.equal(view.choice.kind, 'select_cards');
  assert.equal(view.choice.promptKey, 'engine.prompt.resolveCorruptionBeforeCasting');
  assert.equal(match.project(state, 1).choice, undefined);
  const decide = findAction(view.actions, (action) => action.type === 'decide');
  const next = match.apply(state, 0, clone(decide));
  assert.equal(next.game.players[0].hand.includes('blind_abandon_btb'), false);
  assert.equal(next.game.players[0].hp, 9);
  assert.equal(next.game.pendingDecision.kind, 'choose_optional');
  assert.equal(next.game.pendingEffect.awaiting.promptKey, 'engine.wave9.blindAbandonBtb.prompt');
  const nextView = match.project(next, 0);
  assert.equal(nextView.choice.kind, 'choose_optional');
  assert.equal(nextView.choice.promptKey, 'engine.wave9.blindAbandonBtb.prompt');
  assert.equal(match.project(next, 1).choice, undefined);
});

function wrapGameState(game, mages, nemesis, difficulty) {
  return {
    game,
    history: replay.beginReplay(game),
    seed: game.seed,
    seatCount: game.players.length,
    mages: [...mages],
    nemesis,
    difficulty,
    seats: game.players.map((player, seatIndex) => ({
      seatIndex,
      playerId: player.id,
      mageType: player.mageType,
    })),
  };
}

function resolveSetupAndConfirm(game) {
  while (game.pendingDecision) {
    const decision = game.pendingDecision;
    if (decision.kind === 'select_setup_supply_replacement') {
      engine.resolvePendingDecision(game, decision.id, {
        kind: decision.kind, choice: decision.candidates[0],
      });
    } else if (decision.kind === 'confirm_nemesis_draw' ||
      decision.kind === 'confirm_nemesis_effect' || decision.kind === 'await_card_motions') {
      engine.resolvePendingDecision(game, decision.id, { kind: decision.kind, accepted: true });
    } else if (decision.kind === 'select_player_target') {
      engine.resolvePendingDecision(game, decision.id, {
        kind: decision.kind, target: decision.targets[0],
      });
    } else {
      throw new Error(`Unexpected setup decision: ${decision.kind}`);
    }
  }
}

function oracleVortexState(seed = 44) {
  const mages = ['jian', 'brama'];
  const game = engine.createGame(
    data.createMultiPlayerScenario(mages, 'oracle_of_filth', 'standard', seed));
  resolveSetupAndConfirm(game);
  game.nemesis.playArea = [{
    cardId: 'foretold_terrors', cardType: 'power', placedAt: 1,
    instanceId: 'foretold:expunge', powerTokens: 1,
  }];
  game.nemesis.strikeDeck = ['atomized_ash', 'chromia_sphere', 'wave9_crystal', 'spark'];
  game.nemesis.strikeDeckInstanceIds = undefined;
  game.nemesis.deck = ['bubbling_anachro'];
  game.nemesis.deckInstanceIds = undefined;
  game.currentTurn = 'nemesis';
  game.currentPhase = 'nemesis_main';
  for (let step = 0; step < 40; step += 1) {
    const decision = game.pendingDecision;
    if (decision && decision.kind === 'select_cards' && decision.reorderable) break;
    if (decision) {
      if (decision.kind === 'confirm_nemesis_effect') {
        engine.resolvePendingDecision(game, decision.id, {
          kind: 'confirm_nemesis_effect', accepted: true,
        });
      } else if (decision.kind === 'select_player_target') {
        engine.resolvePendingDecision(game, decision.id, {
          kind: 'select_player_target', target: decision.targets[0],
        });
      } else {
        throw new Error(`Unexpected Oracle decision: ${decision.kind}`);
      }
      continue;
    }
    engine.advanceNemesisTurn(game);
  }
  const state = wrapGameState(game, mages, 'oracle_of_filth', 'standard');
  return { state, mages };
}

test('Oracle Vortex ordering exposes masked order actions, replays both players in order and hides faces', () => {
  const { state } = oracleVortexState();
  const decision = state.game.pendingDecision;
  assert.equal(decision.kind, 'select_cards');
  assert.equal(decision.reorderable, true);
  assert.equal(decision.min, 0);
  assert.equal(decision.max, 0);
  assert.equal(decision.candidates.length, 2);
  const owner = state.game.players[0];
  const originalInstanceIds = owner.deckInstanceIds.slice(0, 2);

  const ownerView = match.project(state, 0);
  assert.deepEqual(ownerView.choice, {
    kind: 'select_cards',
    promptKey: 'engine.wave9.oracleOfFilth.orderVortexCards',
    promptParams: { mage: 'jian' },
    reorderable: true,
  });
  const decides = ownerView.actions.filter((action) => action.type === 'decide');
  assert.equal(decides.length, 2, 'Both face-down orderings are legal actions');
  for (const decide of decides) {
    const answer = decide.args[1];
    assert.equal(answer.kind, 'select_cards');
    assert.deepEqual(answer.choices, []);
    assert.equal(answer.order.length, 2);
    for (const choice of answer.order) {
      assert.deepEqual(choice, { zone: 'deck', index: choice.index, cardId: 'unknown' });
    }
  }
  const seatOneView = match.project(state, 1);
  assert.equal(seatOneView.choice, undefined);
  assert.equal(seatOneView.actions.length, 0, 'The non-owner receives no order actions');
  const ownerText = JSON.stringify(ownerView);
  const otherText = JSON.stringify(seatOneView);
  for (const candidate of decision.candidates) {
    if (!state.game.market.piles.some((pile) => pile.cardId === candidate.cardId) &&
      !state.game.players[1].hand.includes(candidate.cardId)) {
      assert.equal(otherText.includes(candidate.cardId), false,
        `Other seat must not see face-down card ${candidate.cardId}`);
    }
    assert.equal(ownerText.includes(`"cardName":"${candidate.cardName}"`), false,
      'Face-down order actions do not carry card names');
  }

  const reversedMasked = decides.find((action) => action.args[1].order[0].index === 1);
  assert.ok(reversedMasked, 'A reversed order legal action must be exposed');
  assert.throws(() => match.apply(state, 1, clone(reversedMasked)),
    (error) => error.code === 'ILLEGAL_ACTION');
  const afterFirst = match.apply(state, 0, clone(reversedMasked));
  assert.equal(afterFirst.game.players[0].deck[0], decision.candidates[1].cardId);
  assert.equal(afterFirst.game.players[0].deck[1], decision.candidates[0].cardId);
  assert.deepEqual(afterFirst.game.players[0].deckInstanceIds.slice(0, 2),
    [originalInstanceIds[1], originalInstanceIds[0]]);
  const second = afterFirst.game.pendingDecision;
  assert.equal(second.kind, 'select_cards');
  assert.equal(second.reorderable, true);
  assert.equal(match.project(afterFirst, 0).actions.length, 0);
  const secondSeatView = match.project(afterFirst, 1);
  assert.equal(secondSeatView.choice.reorderable, true);
  const secondDecides = secondSeatView.actions.filter((action) => action.type === 'decide');
  assert.equal(secondDecides.length, 2, 'The second Mage chooses their own order');
  const reversedSecond = secondDecides.find((action) => action.args[1].order[0].index === 1);
  const afterSecond = match.apply(afterFirst, 1, clone(reversedSecond));
  assert.equal(afterSecond.game.players[1].deck[0], second.candidates[1].cardId);
  assert.equal(afterSecond.game.players[1].deck[1], second.candidates[0].cardId);
});

test('Oracle Vortex order commands ignore submitted face data so hidden cards cannot be probed', () => {
  const { state } = oracleVortexState();
  const decision = state.game.pendingDecision;
  const masked = match.project(state, 0).actions
    .find((action) => action.type === 'decide' && action.args[1].order[0].index === 1);
  const candidate = decision.candidates.find((item) => item.index === masked.args[1].order[0].index);
  const guessedRight = clone(masked);
  guessedRight.args[1].order[0] = clone(candidate);
  const guessedWrong = clone(masked);
  guessedWrong.args[1].order[0] = { ...clone(candidate), cardId: 'wrong_guess', cardName: 'Wrong Guess' };
  const baseline = match.apply(state, 0, clone(masked));
  for (const command of [guessedRight, guessedWrong]) {
    const next = match.apply(state, 0, clone(command));
    assert.deepEqual(next.game.players[0].deck.slice(0, 2), baseline.game.players[0].deck.slice(0, 2));
    assert.deepEqual(next.game.players[0].deckInstanceIds.slice(0, 2),
      baseline.game.players[0].deckInstanceIds.slice(0, 2));
  }
});

function openSocket(url) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const index = waiters.findIndex((waiter) => waiter.predicate(message));
    if (index !== -1) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      inbox.push(message);
    }
  });
  ws.addEventListener('error', () => {});
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', () => reject(new Error('websocket failed to open')), { once: true });
  });
  function next(predicate, timeoutMs = 3000) {
    const index = inbox.findIndex(predicate);
    if (index !== -1) return Promise.resolve(inbox.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const position = waiters.indexOf(waiter);
        if (position !== -1) waiters.splice(position, 1);
        reject(new Error('timed out waiting for websocket message'));
      }, timeoutMs);
      waiters.push(waiter);
    });
  }
  return {
    ws,
    opened,
    next,
    send: (message) => ws.send(JSON.stringify(message)),
  };
}

test('Oracle Vortex reorder submits a different masked order over WebSocket and passes turn to the second seat', async (t) => {
  const prepared = oracleVortexState().state;
  const handle = await startServer({
    port: 0,
    createMatch: () => clone(prepared),
    apply: match.apply,
    project: match.project,
  });
  t.after(() => handle.close());
  const first = openSocket(handle.url);
  const second = openSocket(handle.url);
  try {
    await Promise.all([first.opened, second.opened]);
    first.send({
      type: 'create',
      config: { mages: ['jian', 'brama'], nemesis: 'oracle_of_filth', difficulty: 'standard' },
    });
    const joined = await first.next((message) => message.type === 'joined');
    second.send({ type: 'join', roomCode: joined.roomCode });
    await second.next((message) => message.type === 'joined');
    const readyFirst = await first.next((message) =>
      message.type === 'state' && message.seq === 0 && message.connected?.length === 2);
    const readySecond = await second.next((message) =>
      message.type === 'state' && message.seq === 0 && message.connected?.length === 2);

    assert.equal(readyFirst.view.choice.reorderable, true);
    const decides = readyFirst.view.actions.filter((action) => action.type === 'decide');
    assert.equal(decides.length, 2);
    const reversed = decides.find((action) => action.args[1].order[0].index === 1);
    assert.ok(reversed);
    assert.equal(reversed.args[1].order.every((choice) => choice.cardId === 'unknown'), true);
    assert.equal(readySecond.view.choice, undefined);
    assert.equal(readySecond.view.actions.some((action) => action.type === 'decide'), false);

    first.send({ type: 'act', requestId: 'oracle-1', expectedSeq: 0, command: reversed });
    const ack = await first.next((message) => message.type === 'ack' && message.requestId === 'oracle-1');
    assert.equal(ack.seq, 1);
    const nextFirst = await first.next((message) => message.type === 'state' && message.seq === 1);
    const nextSecond = await second.next((message) => message.type === 'state' && message.seq === 1);
    assert.equal(nextFirst.view.choice, undefined);
    assert.equal(nextFirst.view.actions.some((action) => action.type === 'decide'), false);
    assert.equal(nextSecond.view.choice.reorderable, true);
    const nextDecides = nextSecond.view.actions.filter((action) => action.type === 'decide');
    assert.equal(nextDecides.length, 2);
    assert.equal(nextDecides.every((action) =>
      action.args[1].order.every((choice) => choice.cardId === 'unknown')), true);
  } finally {
    first.ws.close();
    second.ws.close();
  }
});

test('reorderable reveal-for-discard selections expose choices and order and return kept cards', () => {
  const spec = NEMESIS_CASES.find((item) => item.nemesis === 'rageborne');
  const state = makeMatch(spec, 7);
  const owner = state.game.players[0];
  owner.deck = ['spark', 'crystal', 'jade'];
  owner.deckInstanceIds = ['reveal:0', 'reveal:1', 'reveal:2'];
  state.game.cardInstanceStates = {
    ...(state.game.cardInstanceStates ?? {}),
    'reveal:0': { cardId: 'spark', revealed: true },
    'reveal:1': { cardId: 'crystal', revealed: true },
    'reveal:2': { cardId: 'jade', revealed: true },
  };
  state.game.currentTurn = owner.id;
  state.game.currentPhase = 'main';
  state.game.nemesisResolution = null;
  state.game.pendingDecision = {
    id: 'reveal-reorder',
    kind: 'select_cards',
    source: 'deck',
    candidates: owner.deck.map((cardId, index) => ({
      zone: 'deck', index, cardId, cardName: data.getCard(cardId).name,
    })),
    min: 0,
    max: 3,
    reorderable: true,
    promptKey: 'engine.mageChoice.revealForDiscard.reorderPrompt',
    promptParams: { amount: 3 },
  };
  state.game.pendingEffect = {
    sourcePlayerId: owner.id,
    effectPlayerId: owner.id,
    remainingEffects: [],
    awaiting: { kind: 'reveal_top_cards_for_discard', amount: 3, reorderRemaining: true },
  };
  const view = match.project(state, 0);
  assert.equal(view.choice.reorderable, true);
  const decides = view.actions.filter((action) => action.type === 'decide');
  assert.equal(decides.length, 48, 'Eight selections times six orders are legal');
  const chosen = decides.find((action) => {
    const answer = action.args[1];
    return answer.choices.length === 1 && answer.choices[0].cardId === 'spark' &&
      answer.order.map((choice) => choice.cardId).join(',') === 'jade,spark,crystal';
  });
  assert.ok(chosen, 'A selection with a custom kept-card order must be legal');
  const next = match.apply(state, 0, clone(chosen));
  assert.deepEqual(next.game.players[0].deck.slice(0, 2), ['jade', 'crystal']);
  assert.equal(next.game.players[0].discard[0], 'spark');
});

test('Afflict in three-player online matches asks twice, excludes the first recipient and hides hands', () => {
  const mages = ['jian', 'brama', 'xaxos'];
  const game = engine.createGame(
    data.createMultiPlayerScenario(mages, 'crooked_mask', 'standard', 99));
  game.pendingDecision = null;
  game.pendingEffect = null;
  game.nemesisResolution = null;
  game.currentTurn = 'nemesis';
  game.currentPhase = 'nemesis_draw';
  game.nemesis.nemesisTurnNumber = 1;
  game.nemesis.deck = ['afflict_crooked_mask_btb', 'crystal'];
  game.nemesis.deckInstanceIds = undefined;
  for (let step = 0; step < 40; step += 1) {
    const decision = game.pendingDecision;
    if (decision && decision.kind === 'select_player_target') break;
    if (decision) {
      assert.equal(decision.kind, 'confirm_nemesis_draw');
      engine.resolvePendingDecision(game, decision.id, {
        kind: 'confirm_nemesis_draw', accepted: true,
      });
      continue;
    }
    engine.advanceNemesisTurn(game);
  }
  let state = wrapGameState(game, mages, 'crooked_mask', 'standard');
  const first = match.project(state, 0);
  assert.equal(first.choice.promptKey, 'engine.prompt.chooseDifferentPlayerToGainCorruption');
  assert.deepEqual(first.choice.promptParams, { current: 1, total: 2 });
  const firstDecides = first.actions.filter((action) => action.type === 'decide');
  assert.equal(firstDecides.length, 3, 'Every player is offered for the first choice');
  assert.equal(match.project(state, 1).actions.length, 0);
  assert.equal(match.project(state, 2).actions.length, 0);
  assert.equal('hand' in match.project(state, 1).players[0], false);
  assert.ok(Array.isArray(match.project(state, 0).players[0].hand));
  assert.equal(JSON.stringify(match.project(state, 1)).includes(
    JSON.stringify(state.game.players[0].hand)), false, 'Other seats keep hidden hands');

  const chosenFirst = firstDecides.find((action) =>
    action.args[1].target.playerId === state.game.players[1].id);
  state = match.apply(state, 0, clone(chosenFirst));
  const secondView = match.project(state, 0);
  assert.equal(secondView.choice.promptKey, 'engine.prompt.chooseDifferentPlayerToGainCorruption');
  assert.deepEqual(secondView.choice.promptParams, { current: 2, total: 2 });
  const secondDecides = secondView.actions.filter((action) => action.type === 'decide');
  assert.equal(secondDecides.length, 2, 'The already chosen Mage is excluded');
  assert.equal(secondDecides.some((action) =>
    action.args[1].target.playerId === state.game.players[1].id), false);
  assert.equal(match.project(state, 1).actions.length, 0);
  assert.throws(() => match.apply(state, 0, {
    type: 'decide',
    args: [state.game.pendingDecision.id, {
      kind: 'select_player_target',
      target: { kind: 'player', playerId: state.game.players[1].id },
    }],
  }), (error) => error.code === 'ILLEGAL_ACTION');

  const chosenSecond = secondDecides.find((action) =>
    action.args[1].target.playerId === state.game.players[2].id);
  state = match.apply(state, 0, clone(chosenSecond));
  const corruptionIds = state.game.players[1].deck.slice(0, 2);
  assert.equal(corruptionIds.every((cardId) => data.getCard(cardId).type === 'corruption'), true);
  assert.equal(state.game.players[1].deckInstanceIds.slice(0, 2)
    .every((instanceId) => state.game.cardInstanceStates[instanceId]?.revealed === false), true);
  assert.equal(state.game.players[2].deck.slice(0, 2)
    .every((cardId) => data.getCard(cardId).type === 'corruption'), true);
  assert.equal(state.game.players[0].deck.some((cardId) => data.getCard(cardId).type === 'corruption'), false,
    'The unchosen Mage receives no Corruption');
  for (const seat of [0, 2]) {
    assert.equal(JSON.stringify(match.project(state, seat)).includes(corruptionIds[0]), false,
      'Placed Corruption cards stay hidden in deck projections');
  }
});

test('same-cost Devour online exposes every tied pile and devours only the chosen pile', () => {
  const mages = ['jian', 'brama'];
  const marketSetup = {
    mode: 'manual',
    slots: [
      'burning_opal', 'searing_ruby', 'diamond_cluster',
      'blasting_staff', 'mages_talisman',
      'planar_insight', 'arcane_nexus', 'chaos_arc', 'wildfire_whip',
    ],
  };
  const stateFor = () => {
    const game = engine.createGame(data.createMultiPlayerScenario(
      mages, 'prince_of_gluttons', 'standard', 551, marketSetup));
    game.pendingDecision = null;
    game.pendingEffect = null;
    game.nemesisResolution = null;
    game.currentTurn = 'nemesis';
    game.currentPhase = 'nemesis_draw';
    game.nemesis.nemesisTurnNumber = 1;
    game.nemesis.deck = ['gorge', 'crystal'];
    game.nemesis.deckInstanceIds = undefined;
    for (let step = 0; step < 40; step += 1) {
      const decision = game.pendingDecision;
      if (decision && decision.kind === 'select_market_pile') break;
      if (decision) {
        if (decision.kind === 'confirm_nemesis_draw' || decision.kind === 'confirm_nemesis_effect' ||
          decision.kind === 'await_card_motions') {
          engine.resolvePendingDecision(game, decision.id, { kind: decision.kind, accepted: true });
        } else {
          throw new Error(`Unexpected Devour decision: ${decision.kind}`);
        }
        continue;
      }
      engine.advanceNemesisTurn(game);
    }
    return wrapGameState(game, mages, 'prince_of_gluttons', 'standard');
  };

  for (const chosenCardId of ['searing_ruby', 'diamond_cluster']) {
    const state = stateFor();
    const decision = state.game.pendingDecision;
    assert.equal(decision.kind, 'select_market_pile');
    assert.deepEqual(decision.candidates.map((candidate) => candidate.cardId).sort(),
      ['diamond_cluster', 'searing_ruby']);
    const view = match.project(state, 0);
    const decides = view.actions.filter((action) => action.type === 'decide');
    assert.equal(decides.length, 2, 'Both tied supply piles are legal choices');
    assert.equal(decides.some((action) =>
      action.args[1].choice.cardId === 'burning_opal'), false,
      'A more expensive pile cannot be chosen for the tied Devour');
    assert.equal(match.project(state, 1).actions.length, 0);
    const chosen = decides.find((action) => action.args[1].choice.cardId === chosenCardId);
    const otherCardId = chosenCardId === 'searing_ruby' ? 'diamond_cluster' : 'searing_ruby';
    const next = match.apply(state, 0, clone(chosen));
    const pileOf = (cardId) => next.game.market.piles.find((pile) => pile.cardId === cardId);
    assert.equal(pileOf(chosenCardId).remaining, 4, 'The chosen tied pile loses two cards');
    assert.equal(pileOf(otherCardId).remaining, 6, 'The other tied pile is untouched');
    assert.equal(next.game.nemesis.strikeDeck[0], chosenCardId);
  }
});

test('Prince of Gluttons Devour setup choices project through the market and update the public pile count', () => {
  const spec = NEMESIS_CASES.find((item) => item.nemesis === 'prince_of_gluttons');
  const state = makeMatch(spec, 7, 'increased');
  const view = match.project(state, 0);
  assert.equal(view.choice.kind, 'select_setup_devour_pile');
  assert.equal(view.choice.promptKey, 'engine.prompt.devourSupply');
  assert.equal(view.choice.promptParams.count, 9);
  assert.equal(match.project(state, 1).choice, undefined);
  assert.equal(view.nemesis.specificDeckCount, state.game.nemesis.strikeDeck.length);
  const decide = view.actions.find((action) =>
    action.type === 'decide' && action.args[1].kind === 'select_setup_devour_pile');
  assert.ok(decide, 'a Devour setup pile choice must be exposed');
  const next = match.apply(state, 0, clone(decide));
  const nextView = match.project(next, 0);
  assert.equal(nextView.choice.promptParams.count, 8);
  assert.equal(nextView.nemesis.specificDeckCount, view.nemesis.specificDeckCount + 1);
});
