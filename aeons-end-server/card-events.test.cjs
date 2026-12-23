'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const match = require('./match.cjs');
const { projectCardEvents } = require('./projection.cjs');
const { RoomStore } = require('./rooms.cjs');
const { SEED, CONFIG, chooseAction } = require('./full-match-strategy.cjs');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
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

function hiddenCardIds(game, seat) {
  const ids = new Set();
  const add = (zone) => {
    if (!Array.isArray(zone)) return;
    for (const cardId of zone) {
      if (typeof cardId === 'string') ids.add(cardId);
    }
  };
  for (let index = 0; index < game.players.length; index += 1) {
    const player = game.players[index];
    add(player.deck);
    add(player.swapZone);
    add(player.specificDeck);
    for (const breach of player.breaches ?? []) {
      const spells = breach.prepSpells ?? [];
      const faceDown = breach.preppedSpellFaceDown ?? [];
      for (let spell = 0; spell < spells.length; spell += 1) {
        if (faceDown[spell] === true) ids.add(spells[spell]);
      }
    }
  }
  add(game.nemesis?.deck);
  add(game.turnOrderDeck);
  add(game.turnOrderDiscard);
  return ids;
}

test('per-seat event projection keeps hidden copies as backs and never exposes identity', () => {
  const state = match.createMatch(CONFIG, 111);
  const game = state.game;
  const [seatZero, seatOne] = state.seats.map((seat) => seat.playerId);
  game.players[0].breaches[0].preppedSpellInstanceIds = ['inst-face-down'];
  game.players[0].breaches[0].preppedSpellFaceDown = [true];
  const rawEvents = [
    {
      kind: 'move', reason: 'play', instanceId: 'inst-play', cardId: 'crystal',
      source: { zoneId: `player:${seatZero}:hand`, zone: 'hand', ownerId: seatZero, index: 0 },
      destination: { zoneId: `player:${seatZero}:played_this_turn`, zone: 'played_this_turn', ownerId: seatZero, index: 0 },
    },
    {
      kind: 'move', reason: 'draw', instanceId: 'inst-secret-own', cardId: 'SECRET_OWN_DRAW',
      source: { zoneId: `player:${seatZero}:deck`, zone: 'deck', ownerId: seatZero, index: 0 },
      destination: { zoneId: `player:${seatZero}:hand`, zone: 'hand', ownerId: seatZero, index: 0 },
    },
    {
      kind: 'move', reason: 'draw', instanceId: 'inst-secret-other', cardId: 'SECRET_OTHER_DRAW',
      source: { zoneId: `player:${seatOne}:deck`, zone: 'deck', ownerId: seatOne, index: 0 },
      destination: { zoneId: `player:${seatOne}:hand`, zone: 'hand', ownerId: seatOne, index: 0 },
    },
    {
      kind: 'move', reason: 'discard', instanceId: 'inst-discard', cardId: 'SECRET_DISCARD',
      source: { zoneId: `player:${seatOne}:hand`, zone: 'hand', ownerId: seatOne, index: 0 },
      destination: { zoneId: `player:${seatOne}:discard`, zone: 'discard', ownerId: seatOne, index: 0 },
    },
    {
      kind: 'move', reason: 'prep_spell', instanceId: 'inst-face-down', cardId: 'SECRET_FACEDOWN',
      source: { zoneId: `player:${seatZero}:hand`, zone: 'hand', ownerId: seatZero, index: 0 },
      destination: { zoneId: `player:${seatZero}:breach:1`, zone: 'breach', ownerId: seatZero, index: 0 },
    },
    {
      kind: 'destroy', reason: 'destroy', instanceId: 'inst-secret-deck', cardId: 'SECRET_DECK_DESTROY',
      source: { zoneId: `player:${seatOne}:deck`, zone: 'deck', ownerId: seatOne, index: 0 },
    },
    {
      kind: 'destroy', reason: 'destroy', instanceId: 'inst-public-destroy', cardId: 'spark',
      source: { zoneId: `player:${seatZero}:played_this_turn`, zone: 'played_this_turn', ownerId: seatZero, index: 0 },
    },
  ];
  const batch = { seq: 7, actorSeat: 0, events: rawEvents, feedback: { health: [], charge: [] } };
  const seat0 = projectCardEvents(game, batch, 0, [
    { players: [{ id: seatZero, hand: ['crystal'] }], breaches: [{ preppedSpells: ['unknown'] }] },
  ]);
  const seat1 = projectCardEvents(game, batch, 1, [
    { players: [{ id: seatZero, playedThisTurn: ['crystal'] }], breaches: [{ preppedSpells: ['unknown'] }] },
  ]);

  assert.equal(seat0.seq, 7);
  assert.equal(seat0.actorSeat, 0);
  assert.deepEqual(seat0.events.map((event) => event.seq), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(seat0.events[0].cardId, 'crystal');
  assert.equal(seat0.events[1].cardId, 'SECRET_OWN_DRAW');
  assert.equal(seat0.events[2].cardId, 'SECRET_OTHER_DRAW');
  assert.equal(seat0.events[3].cardId, 'SECRET_DISCARD');
  assert.equal(seat0.events[4].hidden, true);
  assert.equal('cardId' in seat0.events[4], false);
  assert.equal(seat0.events[5].hidden, true);
  assert.equal('cardId' in seat0.events[5], false);
  assert.equal(seat0.events[6].cardId, 'spark');

  assert.equal(seat1.events[0].cardId, 'crystal');
  assert.equal(seat1.events[1].cardId, 'SECRET_OWN_DRAW');
  assert.equal(seat1.events[2].cardId, 'SECRET_OTHER_DRAW');
  assert.equal(seat1.events[3].cardId, 'SECRET_DISCARD');
  assert.equal(seat1.events[4].hidden, true);
  assert.equal('cardId' in seat1.events[4], false);
  assert.equal(seat1.events[5].hidden, true);
  assert.equal('cardId' in seat1.events[5], false);
  assert.equal(seat1.events[6].cardId, 'spark');
  const seat0Text = JSON.stringify(seat0);
  const seat1Text = JSON.stringify(seat1);
  for (const shared of ['SECRET_OWN_DRAW', 'SECRET_OTHER_DRAW', 'SECRET_DISCARD']) {
    assert.equal(seat0Text.includes(shared), true, `seat 0 should see ${shared}`);
    assert.equal(seat1Text.includes(shared), true, `seat 1 should see ${shared}`);
  }
  for (const secret of ['SECRET_FACEDOWN', 'SECRET_DECK_DESTROY']) {
    assert.equal(seat0Text.includes(secret), false, `seat 0 leaked ${secret}`);
    assert.equal(seat1Text.includes(secret), false, `seat 1 leaked ${secret}`);
  }
  for (const view of [seat0, seat1]) {
    const text = JSON.stringify(view);
    assert.equal(text.includes('instanceId'), false);
    for (const event of view.events) {
      if (event.hidden === true) assert.equal('cardId' in event, false);
    }
  }
});

test('apply records movement facts once per action', () => {
  const initial = match.createMatch(CONFIG, 111);
  assert.equal(match.project(initial, 0).cardEvents, undefined);

  let state = initial;
  let play = null;
  for (let seat = 0; seat < 2 && !play; seat += 1) {
    const action = match.project(state, seat).actions.find((item) => item.type === 'play');
    if (action) play = { seat, action };
  }
  assert.ok(play);
  state = match.apply(state, play.seat, play.action);
  const direct = match.project(state, play.seat);
  assert.equal(direct.cardEvents.seq, 1);
  assert.ok(direct.cardEvents.events.length >= 1);
  assert.equal(direct.cardEvents.events[0].reason, 'play');
  assert.equal(direct.cardEvents.events[0].cardId, play.action.args[1]);
  assert.equal(direct.cardEvents.actorSeat, play.seat);
  assert.deepEqual(
    direct.cardEvents.events.map((event) => event.seq),
    direct.cardEvents.events.map((_, index) => index + 1),
  );
  assert.equal(Array.isArray(direct.cardEvents.feedback), true);
});

test('room action events use the room action sequence even when the match started mid-game', () => {
  let state = match.createMatch(CONFIG, 111);
  let applied = 0;
  for (let step = 0; step < 4; step += 1) {
    const views = [0, 1].map((seat) => match.project(state, seat));
    const choice = chooseAction(views);
    if (!choice) break;
    state = match.apply(state, choice.seat, clone(choice.action));
    applied += 1;
  }
  assert.ok(applied > 0);
  assert.ok(state.actionSeq >= applied);
  const store = new RoomStore({ apply: match.apply, project: match.project });
  const created = store.create({ seatCount: 2, state });
  const joined = store.join(created.roomCode);
  assert.equal(created.seq, 0);
  assert.equal('cardEvents' in created.view, false);

  const views = [created, joined].map((seat) =>
    store.snapshot(created.roomCode, seat.seatIndex, seat.connectionId).view);
  const choice = chooseAction(views);
  assert.ok(choice);
  const command = clone(choice.action);
  const actor = choice.seat === 0 ? created : joined;
  const result = store.act(created.roomCode, actor.seatIndex, {
    connectionId: actor.connectionId,
    requestId: 'room-seq-test',
    expectedSeq: 0,
    command,
  });
  assert.equal(result.seq, 1);
  assert.equal(result.view.cardEvents.seq, 1);
  const other = choice.seat === 0 ? joined : created;
  const snapshot = store.snapshot(created.roomCode, other.seatIndex, other.connectionId);
  assert.equal(snapshot.seq, 1);
  assert.equal(snapshot.view.cardEvents.seq, 1);

  const duplicate = store.act(created.roomCode, actor.seatIndex, {
    connectionId: actor.connectionId,
    requestId: 'room-seq-test',
    expectedSeq: 0,
    command,
  });
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.seq, 1);
  assert.equal(duplicate.view.cardEvents.seq, 1);
});

test('a full online match event stream stays contiguous and never leaks hidden cards', () => {
  let state = match.createMatch(CONFIG, SEED);
  const feedbackKinds = new Set();
  const eventKinds = new Set();
  let hiddenEvents = 0;
  let seq = 0;
  for (let step = 0; step < 120 && !state.game.gameOver; step += 1) {
    const views = [0, 1].map((seat) => match.project(state, seat));
    const choice = chooseAction(views);
    if (!choice) break;
    state = match.apply(state, choice.seat, clone(choice.action));
    seq += 1;
    for (let seat = 0; seat < 2; seat += 1) {
      const view = match.project(state, seat, { seq });
      const batch = view.cardEvents;
      assert.ok(batch, `missing event batch at seq ${seq}`);
      assert.equal(batch.seq, seq);
      const { cardEvents, ...publicView } = view;
      const visible = collectStrings(publicView);
      const hidden = hiddenCardIds(state.game, seat);
      let previous = 0;
      for (const event of batch.events) {
        assert.equal(event.seq, previous + 1, 'event sequences must be contiguous');
        previous = event.seq;
        eventKinds.add(event.kind);
        if (event.hidden === true) {
          hiddenEvents += 1;
          assert.equal('cardId' in event, false);
        } else if (event.cardId !== undefined) {
          assert.equal(
            hidden.has(event.cardId) && !visible.has(event.cardId),
            false,
            `seat ${seat} leaked hidden card ${event.cardId} at seq ${seq}`,
          );
        }
        assert.equal('instanceId' in event, false);
        assert.equal('eventId' in event, false);
        assert.equal('transactionId' in event, false);
      }
      for (const item of batch.feedback) feedbackKinds.add(item.kind);
    }
  }
  assert.ok(seq > 30, `expected a long match stream, got ${seq}`);
  assert.ok(hiddenEvents > 0, 'expected at least one redacted hidden card event');
  assert.ok(eventKinds.has('move'));
  assert.ok(feedbackKinds.has('damage') || feedbackKinds.has('charge'));
});

test('event redaction shares revealed content and hides face-down or unknown zones', () => {
  const state = match.createMatch(CONFIG, 111);
  const game = state.game;
  const [seatZero, seatOne] = state.seats.map((seat) => seat.playerId);
  const supplyCardId = game.market.piles[0].cardId;
  assert.ok(supplyCardId);
  const rawEvents = [
    {
      kind: 'move', reason: 'effect', instanceId: 'inst-corruption',
      cardId: supplyCardId,
      source: { zoneId: `player:${seatOne}:hand`, zone: 'hand', ownerId: seatOne, index: 0 },
      destination: { zoneId: `temporary:corruption:${seatOne}`, zone: 'temporary', ownerId: seatOne, index: 0 },
    },
    {
      kind: 'move', reason: 'reveal', instanceId: 'inst-reorder',
      cardId: supplyCardId,
      source: { zoneId: `player:${seatOne}:deck`, zone: 'deck', ownerId: seatOne, index: 0 },
      destination: { zoneId: `temporary:deck_reveal:${seatOne}`, zone: 'temporary', ownerId: seatOne, index: 0 },
    },
    {
      kind: 'move', reason: 'prep_spell', instanceId: 'inst-missing-breach',
      cardId: supplyCardId,
      source: { zoneId: `player:${seatOne}:hand`, zone: 'hand', ownerId: seatOne, index: 0 },
      destination: { zoneId: `player:${seatOne}:breach:1`, zone: 'breach', ownerId: seatOne, index: 0 },
    },
    {
      kind: 'create', reason: 'gain', instanceId: 'inst-buy', cardId: supplyCardId,
      source: { zoneId: 'supply', zone: 'supply', ownerId: null, index: 0 },
      destination: { zoneId: `player:${seatZero}:discard`, zone: 'discard', ownerId: seatZero, index: 0 },
    },
    {
      kind: 'move', reason: 'discard_cost', instanceId: 'inst-discard-hand', cardId: 'crystal',
      source: { zoneId: `player:${seatZero}:hand`, zone: 'hand', ownerId: seatZero, index: 0 },
      destination: { zoneId: `player:${seatZero}:discard`, zone: 'discard', ownerId: seatZero, index: 0 },
    },
  ];
  const batch = { seq: 3, actorSeat: 1, events: rawEvents, feedback: { health: [], charge: [] } };
  const seat0 = projectCardEvents(game, batch, 0);
  const seat1 = projectCardEvents(game, batch, 1);

  assert.equal(seat0.events[0].cardId, supplyCardId);
  assert.equal(seat1.events[0].cardId, supplyCardId);
  assert.equal(seat0.events[1].cardId, supplyCardId);
  assert.equal(seat1.events[1].cardId, supplyCardId);
  for (const view of [seat0, seat1]) {
    assert.equal(view.events[2].hidden, true);
    assert.equal('cardId' in view.events[2], false);
    assert.equal(view.events[3].cardId, supplyCardId);
    assert.equal(view.events[4].cardId, 'crystal');
  }
});
