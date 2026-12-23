'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const match = require('./match.cjs');
const { projectBoard, projectCardEvents } = require('./projection.cjs');
const { RoomStore } = require('./rooms.cjs');
const { chooseAction } = require('./full-match-strategy.cjs');

const MAGES = {
  2: ['jian', 'brama'],
  3: ['jian', 'brama', 'lash'],
  4: ['jian', 'brama', 'lash', 'mist'],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function settleToMain(seatCount, seed = 123) {
  let state = match.createMatch({
    mages: MAGES[seatCount],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, seed);
  for (let step = 0; step < 30; step += 1) {
    if (state.game.currentPhase === 'main' && !state.game.pendingDecision) return state;
    const views = state.game.players.map((_, seat) => match.project(state, seat));
    const choice = chooseAction(views);
    assert.ok(choice, `no action while settling ${seatCount}-seat setup`);
    state = match.apply(state, choice.seat, clone(choice.action));
  }
  assert.fail(`could not settle ${seatCount}-seat match to main phase`);
}

function activeSeat(state) {
  const seat = state.seats.findIndex((entry) => entry.playerId === state.game.currentTurn);
  assert.ok(seat >= 0);
  return seat;
}

function collectStrings(value, out = new Set()) {
  if (typeof value === 'string') {
    out.add(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return out;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

function walkKeys(value, visit) {
  if (Array.isArray(value)) {
    for (const item of value) walkKeys(item, visit);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) visit(key);
  for (const item of Object.values(value)) walkKeys(item, visit);
}

function addToZone(zone, cardIds) {
  return Array.isArray(zone) ? [...cardIds, ...zone] : [...cardIds];
}

function injectHiddenState(state) {
  const game = state.game;
  game.players[0].deck = addToZone(game.players[0].deck, ['SECRET_UNKNOWN_DECK']);
  game.players[0].deckInstanceIds = undefined;
  game.players[0].specificDeck = ['SECRET_SPECIFIC_DECK'];
  game.players[1].specificDeck = ['SECRET_OTHER_SPECIFIC_DECK'];
  game.nemesis.deck = addToZone(game.nemesis.deck, ['SECRET_NEMESIS_DECK']);
  game.nemesis.discard = addToZone(game.nemesis.discard, ['SECRET_NEMESIS_DISCARD']);
  game.nemesis.strikeDeck = ['SECRET_STRIKE_DECK'];
  game.nemesis.strikeDiscard = ['SECRET_STRIKE_DISCARD'];
  game.nemesis.corruptionDeck = ['SECRET_CORRUPTION_DECK'];
  game.turnOrderDeck = ['SECRET_TURN_ORDER_DECK'];
  game.turnOrderDiscard = ['SECRET_TURN_ORDER_DISCARD'];
  game.log = ['SECRET_LOG'];
  game.history = [{ action: 'SECRET_HISTORY' }];
  game.scenario.marker = 'SECRET_SCENARIO';
  game.pendingDecision = { id: 'SECRET_PENDING_DECISION', kind: 'choose_one', options: [] };
  game.pendingEffect = { id: 'SECRET_PENDING_EFFECT' };
  game.cardInstanceStates = {
    ...(game.cardInstanceStates || {}),
    SECRET_INSTANCE: { cardId: 'SECRET_INSTANCE_CARD', revealed: true },
  };
  const breach = game.players[0].breaches[0];
  breach.prepSpells = ['spark', 'immolate'];
  breach.preppedSpellFaceDown = [false, true];
  breach.prepSpellPartnerBreach = [null, null];
}

function assertNoHiddenPayload(value, label) {
  const text = JSON.stringify(value);
  for (const secret of [
    'SECRET_UNKNOWN_DECK', 'SECRET_SPECIFIC_DECK', 'SECRET_OTHER_SPECIFIC_DECK',
    'SECRET_NEMESIS_DECK', 'SECRET_NEMESIS_DISCARD', 'SECRET_STRIKE_DECK',
    'SECRET_STRIKE_DISCARD', 'SECRET_CORRUPTION_DECK', 'SECRET_TURN_ORDER_DECK',
    'SECRET_TURN_ORDER_DISCARD', 'SECRET_LOG', 'SECRET_HISTORY', 'SECRET_SCENARIO',
    'SECRET_PENDING_DECISION', 'SECRET_PENDING_EFFECT', 'SECRET_INSTANCE',
    'SECRET_INSTANCE_CARD', 'immolate',
  ]) {
    assert.equal(text.includes(secret), false, `${label} leaked ${secret}`);
  }
  const keys = new Set();
  walkKeys(value, (key) => keys.add(key));
  for (const forbidden of [
    'seed', 'rngState', 'scenario', 'pendingDecision', 'pendingEffect', 'deck',
    'deckInstanceIds', 'handInstanceIds', 'discardInstanceIds', 'specificDeck',
    'swapZone', 'log', 'history', 'state', 'preppedSpellFaceDown',
    'instanceId', 'token', 'seatToken', 'connectionId', 'cardInstanceStates',
  ]) {
    assert.equal(keys.has(forbidden), false, `${label} exposed forbidden key ${forbidden}`);
  }
}

function assertPublicPlayerView(view, game, label) {
  assert.equal(view.players.length, game.players.length);
  for (let index = 0; index < game.players.length; index += 1) {
    const expected = game.players[index];
    const projected = view.players[index];
    assert.deepEqual(projected.hand, expected.hand, `${label} player ${index} hand`);
    assert.deepEqual(projected.discard, expected.discard, `${label} player ${index} ordered discard`);
    assert.equal(projected.handCount, expected.hand.length, `${label} player ${index} handCount`);
    assert.equal(projected.discardCount, expected.discard.length, `${label} player ${index} discardCount`);
    assert.deepEqual(projected.playedThisTurn, expected.playedThisTurn, `${label} player ${index} playedThisTurn`);
    assert.equal(projected.hp, expected.hp, `${label} player ${index} hp`);
    assert.equal(projected.charges, expected.charge, `${label} player ${index} charges`);
    assert.equal(projected.exhausted, expected.exhausted, `${label} player ${index} exhausted`);
    assert.equal(typeof projected.aether, 'number', `${label} player ${index} aether`);
    assert.equal(projected.breaches.length, expected.breaches.length, `${label} player ${index} breach count`);
  }
}

function findAction(state, seat, type) {
  const view = match.project(state, seat);
  return view.actions.find((action) => action.type === type);
}

function roomSessions(store, roomCode, seatCount, initial) {
  const sessions = [{ seatIndex: 0, token: initial.token, connectionId: initial.connectionId }];
  for (let seatIndex = 1; seatIndex < seatCount; seatIndex += 1) {
    const joined = store.join(roomCode);
    assert.equal(joined.seatIndex, seatIndex);
    sessions.push({ seatIndex, token: joined.token, connectionId: joined.connectionId });
  }
  return sessions;
}

test('2/3/4-seat snapshots share all hands, ordered discards, resources and revealed zones', () => {
  for (const seatCount of [2, 3, 4]) {
    const state = settleToMain(seatCount);
    const game = state.game;
    game.players[0].discard = ['crystal', 'spark'];
    game.players[1].discard = ['spark', 'crystal', 'jade'];
    game.players[0].charge = 2;
    game.players[0].hp = 9;
    game.players[0].exhausted = true;
    game.players[1].charge = 1;
    game.players[1].playedThisTurn = ['spark', 'crystal'];
    game.players[1].playerCardsInPlay = ['jade'];
    game.players[0].breaches[0].opened = true;
    game.players[0].breaches[0].prepSpells = ['spark', 'immolate'];
    game.players[0].breaches[0].preppedSpellFaceDown = [false, true];

    for (let seat = 0; seat < seatCount; seat += 1) {
      const view = match.project(state, seat);
      assertPublicPlayerView(view, game, `${seatCount}p seat ${seat}`);
      assert.deepEqual(view.players[0].breaches[0].preppedSpells, ['spark', 'unknown']);
      assert.equal(view.players[0].breaches[0].status, 'open');
      assert.equal(view.players[1].breaches.length, game.players[1].breaches.length);
      assertNoHiddenPayload(view, `${seatCount}p seat ${seat} snapshot`);
      assert.equal(JSON.stringify(view).includes('immolate'), false);
    }
  }
});

test('snapshot hides nemesis/turn-order/unknown-deck/internal state for 2/3/4 seats', () => {
  for (const seatCount of [2, 3, 4]) {
    const state = settleToMain(seatCount);
    injectHiddenState(state);
    for (let seat = 0; seat < seatCount; seat += 1) {
      const board = projectBoard(state.game, seat);
      assertNoHiddenPayload(board, `${seatCount}p seat ${seat} board`);
      assert.equal(JSON.stringify(board).includes('immolate'), false);
    }
    // The injected pending decision cannot be projected as an action; remove it
    // only after checking the board whitelist so match-level projects stay valid.
    delete state.game.pendingDecision;
    delete state.game.pendingEffect;
    for (let seat = 0; seat < seatCount; seat += 1) {
      const view = match.project(state, seat);
      assertPublicPlayerView(view, state.game, `${seatCount}p match seat ${seat}`);
      assertNoHiddenPayload(view, `${seatCount}p seat ${seat} match`);
    }
  }
});

test('event increments expose hand/discard/revealed temporary cards to every seat and hide secret zones', () => {
  const state = settleToMain(3);
  const game = state.game;
  const [seat0, seat1, seat2] = state.seats.map((seat) => seat.playerId);
  game.players[0].breaches[0].preppedSpellInstanceIds = ['inst-face'];
  game.players[0].breaches[0].prepSpells = ['SECRET_FACEDOWN'];
  game.players[0].breaches[0].preppedSpellFaceDown = [true];
  const rawEvents = [
    {
      kind: 'move', reason: 'draw', instanceId: 'inst-draw-hand', cardId: 'crystal',
      source: { zoneId: `player:${seat1}:deck`, zone: 'deck', ownerId: seat1, index: 0 },
      destination: { zoneId: `player:${seat1}:hand`, zone: 'hand', ownerId: seat1, index: 0 },
    },
    {
      kind: 'move', reason: 'discard_cost', instanceId: 'inst-hand-discard', cardId: 'spark',
      source: { zoneId: `player:${seat1}:hand`, zone: 'hand', ownerId: seat1, index: 0 },
      destination: { zoneId: `player:${seat1}:discard`, zone: 'discard', ownerId: seat1, index: 0 },
    },
    {
      kind: 'temporary', reason: 'reveal', instanceId: 'inst-temp-reveal', cardId: 'immolate',
      source: { zoneId: `player:${seat1}:deck`, zone: 'deck', ownerId: seat1, index: 0 },
      destination: {
        zoneId: `temporary:deck_reveal:${seat1}`, zone: 'temporary', ownerId: seat1, index: 0,
      },
    },
    {
      kind: 'move', reason: 'prep_spell', instanceId: 'inst-face', cardId: 'SECRET_FACEDOWN',
      source: { zoneId: `player:${seat0}:hand`, zone: 'hand', ownerId: seat0, index: 0 },
      destination: { zoneId: `player:${seat0}:breach:1`, zone: 'breach', ownerId: seat0, index: 0 },
    },
    {
      kind: 'move', reason: 'return', instanceId: 'inst-return-deck', cardId: 'SECRET_RETURN_TO_DECK',
      source: { zoneId: `player:${seat1}:hand`, zone: 'hand', ownerId: seat1, index: 0 },
      destination: { zoneId: `player:${seat1}:deck`, zone: 'deck', ownerId: seat1, index: 0 },
    },
    {
      kind: 'move', reason: 'nemesis_turn', instanceId: 'inst-nemesis', cardId: 'SECRET_NEMESIS_MOVE',
      source: { zoneId: 'nemesis:deck', zone: 'nemesis_deck', ownerId: 'nemesis', index: 0 },
      destination: { zoneId: 'nemesis:discard', zone: 'nemesis_discard', ownerId: 'nemesis', index: 0 },
    },
    {
      kind: 'move', reason: 'draw', instanceId: 'inst-turn-order', cardId: 'SECRET_TURN_ORDER',
      source: { zoneId: 'turn_order_deck', zone: 'turn_order_deck', ownerId: null, index: 0 },
      destination: { zoneId: 'turn_order_temporary', zone: 'turn_order_temporary', ownerId: null, index: 0 },
    },
    {
      kind: 'move', reason: 'play', instanceId: 'inst-play', cardId: 'crystal',
      source: { zoneId: `player:${seat2}:hand`, zone: 'hand', ownerId: seat2, index: 0 },
      destination: { zoneId: `player:${seat2}:played_this_turn`, zone: 'played_this_turn', ownerId: seat2, index: 0 },
    },
  ];
  const batch = { seq: 9, actorSeat: 1, events: rawEvents, feedback: { health: [], charge: [] } };
  for (let seat = 0; seat < 3; seat += 1) {
    const projected = projectCardEvents(game, batch, seat);
    assert.deepEqual(projected.events.map((event) => event.seq), [1, 2, 3, 4, 5, 6, 7, 8]);
    for (const index of [0, 1, 2, 7]) {
      assert.equal(projected.events[index].cardId, rawEvents[index].cardId,
        `seat ${seat} event ${index + 1} must share revealed identity`);
      assert.equal(projected.events[index].hidden, undefined);
    }
    for (const index of [3, 4, 5, 6]) {
      assert.equal(projected.events[index].hidden, true, `seat ${seat} event ${index + 1} must be hidden`);
      assert.equal('cardId' in projected.events[index], false);
    }
    const text = JSON.stringify(projected);
    for (const secret of ['SECRET_FACEDOWN', 'SECRET_RETURN_TO_DECK', 'SECRET_NEMESIS_MOVE', 'SECRET_TURN_ORDER']) {
      assert.equal(text.includes(secret), false, `seat ${seat} leaked ${secret}`);
    }
    assert.equal(text.includes('instanceId'), false);
  }
});

function runRoomFlow(seatCount) {
  const state = settleToMain(seatCount);
  const store = new RoomStore({ apply: match.apply, project: match.project });
  const created = store.create({ seatCount, state });
  const sessions = roomSessions(store, created.roomCode, seatCount, created);
  const roomCode = created.roomCode;
  const actorSeat = activeSeat(state);
  const actor = sessions[actorSeat];
  const other = sessions[(actorSeat + 1) % seatCount];

  const initialSnapshots = sessions.map((session) =>
    store.snapshot(roomCode, session.seatIndex, session.connectionId));
  for (let seat = 0; seat < seatCount; seat += 1) {
    assert.equal(initialSnapshots[seat].seq, 0);
    for (const token of sessions.map((session) => session.token)) {
      assert.equal(JSON.stringify(initialSnapshots[seat]).includes(token), false,
        `${seatCount}p initial snapshot leaked seat token`);
    }
    for (const session of sessions) {
      assert.equal(JSON.stringify(initialSnapshots[seat]).includes(session.connectionId), false,
        `${seatCount}p initial snapshot leaked connection id`);
    }
  }

  const activeView = match.project(state, actorSeat);
  const firstAction = activeView.actions.find((action) => action.type === 'play')
    || activeView.actions.find((action) => action.type === 'prep')
    || activeView.actions[0];
  assert.ok(firstAction);
  const beforeUnauthorized = clone(state);
  assert.throws(() => match.apply(state, other.seatIndex, clone(firstAction)), { code: 'ILLEGAL_ACTION' });
  assert.deepEqual(state, beforeUnauthorized);
  assert.throws(() => store.act(roomCode, other.seatIndex, {
    connectionId: other.connectionId,
    requestId: `unauthorized-${seatCount}`,
    expectedSeq: 0,
    command: clone(firstAction),
  }), { code: 'ILLEGAL_ACTION' });
  assert.equal(store.snapshot(roomCode, other.seatIndex, other.connectionId).seq, 0);

  let shadow = state;
  let seq = 0;
  const latestSnapshots = new Map();
  function applyStep(selectAction, expectLabel) {
    const choices = sessions
      .map((session) => {
        const view = match.project(shadow, session.seatIndex);
        const action = selectAction(view.actions);
        return action ? { session, action } : null;
      })
      .filter(Boolean);
    assert.ok(choices.length > 0, `${seatCount}p no action for ${expectLabel}`);
    const { session, action } = choices[0];
    const result = store.act(roomCode, session.seatIndex, {
      connectionId: session.connectionId,
      requestId: `${seatCount}-${expectLabel}-${seq + 1}`,
      expectedSeq: seq,
      command: clone(action),
    });
    assert.equal(result.duplicate, false);
    assert.equal(result.seq, seq + 1);
    shadow = match.apply(shadow, session.seatIndex, clone(action));
    seq += 1;
    for (const current of sessions) {
      const snapshot = store.snapshot(roomCode, current.seatIndex, current.connectionId);
      assert.equal(snapshot.seq, seq);
      assert.deepEqual(snapshot.view, match.project(shadow, current.seatIndex, { seq }));
      assertPublicPlayerView(snapshot.view, shadow.game, `${seatCount}p seq ${seq} seat ${current.seatIndex}`);
      assert.ok(snapshot.view.cardEvents, `${seatCount}p missing cardEvents at seq ${seq}`);
      assert.equal(snapshot.view.cardEvents.seq, seq);
      latestSnapshots.set(current.seatIndex, snapshot);
    }
    return { session, action, shadow, result };
  }

  const played = applyStep((actions) => actions.find((action) => action.type === 'play'), 'play');
  const playedCardId = played.action.args[1];
  assert.ok(playedCardId);
  for (const snapshot of latestSnapshots.values()) {
    const event = snapshot.view.cardEvents.events.find((item) =>
      item.cardId === playedCardId && item.destination?.zone === 'played_this_turn');
    assert.ok(event, `${seatCount}p play event missing shared card identity`);
  }

  const prepped = applyStep((actions) => actions.find((action) => action.type === 'prep'), 'prep');
  const preppedCardId = prepped.action.args[1];
  assert.ok(preppedCardId);
  for (const snapshot of latestSnapshots.values()) {
    const event = snapshot.view.cardEvents.events.find((item) =>
      item.cardId === preppedCardId && item.destination?.zone === 'breach');
    assert.ok(event, `${seatCount}p prep event missing shared card identity`);
    assert.equal(snapshot.view.cardEvents.events.some((item) => item.reason === 'prep_spell' && item.hidden === true), false);
  }

  for (let step = 0; step < 8; step += 1) {
    const choice = sessions
      .map((session) => {
        const view = match.project(shadow, session.seatIndex);
        const action = view.actions.find((item) => item.type === 'play')
          || view.actions.find((item) => item.type === 'buy');
        return action ? { session, action } : null;
      })
      .filter(Boolean)[0];
    if (!choice) break;
    if (choice.action.type === 'buy') {
      const pileIndex = choice.action.args[1];
      const bought = applyStep((actions) => actions.find((action) => action.type === 'buy'), 'buy');
      const boughtCardId = bought.shadow.game.market.piles[pileIndex].cardId;
      assert.ok(boughtCardId);
      assert.equal(bought.shadow.game.players[actorSeat].discard[0], boughtCardId,
        'bought card must enter the public discard top');
      for (const snapshot of latestSnapshots.values()) {
        const event = snapshot.view.cardEvents.events.find((item) =>
          item.cardId === boughtCardId && item.destination?.zone === 'discard');
        assert.ok(event, `${seatCount}p buy event missing discard card identity`);
        assert.ok(Array.isArray(snapshot.view.players[actorSeat].discard));
      }
      break;
    }
    applyStep((actions) => actions.find((action) => action.type === 'play'), 'play');
  }

  for (const session of sessions) {
    const before = latestSnapshots.get(session.seatIndex);
    assert.ok(before, `${seatCount}p missing snapshot before reconnect`);
    const reconnected = store.reconnect(roomCode, session.token);
    assert.equal(reconnected.seatIndex, session.seatIndex);
    assert.deepEqual(reconnected.view, before.view, `${seatCount}p reconnect view differs from snapshot`);
    assert.equal(JSON.stringify(reconnected.view).includes(session.token), false);
    assert.equal(JSON.stringify(reconnected.view).includes(session.connectionId), false);
    for (const otherSession of sessions) {
      assert.equal(JSON.stringify(reconnected.view).includes(otherSession.token), false);
      assert.equal(JSON.stringify(reconnected.view).includes(otherSession.connectionId), false);
    }
  }
}

test('2-seat room shares actions/events and keeps reconnect identical with unauthorized command rejection', () => {
  runRoomFlow(2);
});

test('3-seat room shares actions/events and keeps reconnect identical with unauthorized command rejection', () => {
  runRoomFlow(3);
});

test('4-seat room shares actions/events and keeps reconnect identical with unauthorized command rejection', () => {
  runRoomFlow(4);
});
