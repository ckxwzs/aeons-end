'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RoomStore, RoomError } = require('./rooms.cjs');

function makeHarness(overrides = {}) {
  const calls = [];
  const apply = (state, seatIndex, command) => {
    calls.push({ state, seatIndex, command });
    if (command.type === 'inc') {
      return { count: state.count + command.by, log: [...state.log, seatIndex] };
    }
    if (command.type === 'boom') throw new Error('apply failed');
    return { ...state, log: [...state.log, seatIndex] };
  };
  const project = (state, seatIndex) => ({
    count: state.count,
    log: state.log.slice(),
    seat: seatIndex,
  });
  const store = new RoomStore({ apply, project, ...overrides });
  return { store, calls, apply, project };
}

function expectCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof RoomError);
    assert.equal(error.code, code);
    return true;
  });
}

function fullRoom(store, seatCount = 2, state = { count: 0, log: [] }) {
  const created = store.create({ seatCount, state });
  const seats = [created];
  for (let i = 1; i < seatCount; i += 1) seats.push(store.join(created.roomCode));
  return { roomCode: created.roomCode, seats };
}

test('create validates seat count and returns compact seat handle with view', () => {
  const { store } = makeHarness();
  expectCode(() => store.create({ seatCount: 1 }), 'INVALID_SEAT_COUNT');
  expectCode(() => store.create({ seatCount: 5 }), 'INVALID_SEAT_COUNT');
  expectCode(() => store.create({ seatCount: 2.5 }), 'INVALID_SEAT_COUNT');

  for (const seatCount of [2, 3, 4]) {
    const created = store.create({ seatCount, state: { count: 0, log: [] } });
    assert.match(created.roomCode, /^[A-Z2-9]{6}$/);
    assert.equal(created.seatIndex, 0);
    assert.equal(created.seq, 0);
    assert.ok(created.token.length >= 40);
    assert.ok(created.connectionId.length >= 20);
    assert.deepEqual(created.view, { count: 0, log: [], seat: 0 });
    assert.equal('state' in created, false);
  }
});

test('room codes and seat tokens are unique and high entropy', () => {
  const { store } = makeHarness();
  const codes = new Set();
  const tokens = new Set();
  for (let i = 0; i < 20; i += 1) {
    const room = store.create({ seatCount: 2, state: { count: 0, log: [] } });
    const joined = store.join(room.roomCode);
    codes.add(room.roomCode);
    tokens.add(room.token);
    tokens.add(joined.token);
    assert.notEqual(room.token, joined.token);
  }
  assert.equal(codes.size, 20);
  assert.equal(tokens.size, 40);
});

test('join fills empty seats and rejects when full', () => {
  const { store } = makeHarness();
  const created = store.create({ seatCount: 3, state: { count: 0, log: [] } });
  const second = store.join(created.roomCode);
  const third = store.join(created.roomCode);
  assert.equal(second.seatIndex, 1);
  assert.equal(third.seatIndex, 2);
  assert.equal(second.view.seat, 1);
  assert.equal(third.view.seat, 2);
  expectCode(() => store.join(created.roomCode), 'ROOM_FULL');
  expectCode(() => store.join('NOPE00'), 'ROOM_NOT_FOUND');
});

test('actions are rejected until all seats are filled', () => {
  const { store, calls } = makeHarness();
  const created = store.create({ seatCount: 3, state: { count: 0, log: [] } });
  const joined = store.join(created.roomCode);
  for (const seat of [created, joined]) {
    expectCode(
      () => store.act(created.roomCode, seat.seatIndex, {
        connectionId: seat.connectionId,
        requestId: 'r0',
        expectedSeq: 0,
        command: { type: 'inc', by: 1 },
      }),
      'NOT_FULL',
    );
  }
  assert.equal(calls.length, 0);
  store.join(created.roomCode);
  const result = store.act(created.roomCode, 0, {
    connectionId: created.connectionId,
    requestId: 'r0',
    expectedSeq: 0,
    command: { type: 'inc', by: 1 },
  });
  assert.equal(result.seq, 1);
  assert.equal(result.duplicate, false);
  assert.equal(result.view.count, 1);
});

test('act applies command with seat index, increments seq and returns only actor view', () => {
  const { store, calls } = makeHarness();
  const { roomCode, seats } = fullRoom(store);
  const command = { type: 'inc', by: 5, nested: { b: 2, a: 1 } };
  const first = store.act(roomCode, 1, {
    connectionId: seats[1].connectionId,
    requestId: 'm1',
    expectedSeq: 0,
    command,
  });
  assert.equal(first.seq, 1);
  assert.equal(first.duplicate, false);
  assert.deepEqual(first.view, { count: 5, log: [1], seat: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].seatIndex, 1);
  assert.equal(calls[0].command, command);
  assert.equal(calls[0].state.count, 0);
  assert.equal('state' in first, false);
  assert.equal('token' in first, false);

  const second = store.act(roomCode, 0, {
    connectionId: seats[0].connectionId,
    requestId: 'm1',
    expectedSeq: 1,
    command: { type: 'inc', by: 2 },
  });
  assert.equal(second.seq, 2);
  assert.deepEqual(second.view, { count: 7, log: [1, 0], seat: 0 });
});

test('stale expectedSeq is rejected without applying or advancing', () => {
  const { store, calls } = makeHarness();
  const { roomCode, seats } = fullRoom(store);
  store.act(roomCode, 0, {
    connectionId: seats[0].connectionId,
    requestId: 'a',
    expectedSeq: 0,
    command: { type: 'inc', by: 1 },
  });
  const before = calls.length;
  expectCode(
    () => store.act(roomCode, 1, {
      connectionId: seats[1].connectionId,
      requestId: 'b',
      expectedSeq: 0,
      command: { type: 'inc', by: 1 },
    }),
    'STALE_SEQ',
  );
  expectCode(
    () => store.act(roomCode, 1, {
      connectionId: seats[1].connectionId,
      requestId: 'c',
      expectedSeq: 2,
      command: { type: 'inc', by: 1 },
    }),
    'STALE_SEQ',
  );
  assert.equal(calls.length, before);
  const snapshot = store.snapshot(roomCode, 0, seats[0].connectionId);
  assert.equal(snapshot.seq, 1);
});

test('requestId dedupes per seat: same command returns original seq, different command rejected', () => {
  const { store, calls } = makeHarness();
  const { roomCode, seats } = fullRoom(store);
  const command = { type: 'inc', by: 3 };
  const original = store.act(roomCode, 0, {
    connectionId: seats[0].connectionId,
    requestId: 'req-1',
    expectedSeq: 0,
    command,
  });
  assert.equal(original.seq, 1);

  // Next action advances the room; a retry with the old payload still returns seq 1.
  store.act(roomCode, 1, {
    connectionId: seats[1].connectionId,
    requestId: 'req-2',
    expectedSeq: 1,
    command: { type: 'inc', by: 1 },
  });
  const before = calls.length;
  const retry = store.act(roomCode, 0, {
    connectionId: seats[0].connectionId,
    requestId: 'req-1',
    expectedSeq: 0,
    command: { type: 'inc', by: 3, extra: undefined },
  });
  assert.equal(retry.seq, 1);
  assert.equal(retry.duplicate, true);
  assert.deepEqual(retry.view, { count: 4, log: [0, 1], seat: 0 });
  assert.equal(calls.length, before);

  expectCode(
    () => store.act(roomCode, 0, {
      connectionId: seats[0].connectionId,
      requestId: 'req-1',
      expectedSeq: 0,
      command: { type: 'inc', by: 4 },
    }),
    'REQUEST_CONFLICT',
  );

  // Same requestId on another seat is independent.
  const otherSeat = store.act(roomCode, 1, {
    connectionId: seats[1].connectionId,
    requestId: 'req-1',
    expectedSeq: 2,
    command: { type: 'inc', by: 2 },
  });
  assert.equal(otherSeat.seq, 3);
  assert.equal(otherSeat.duplicate, false);
  assert.equal(calls.length, before + 1);
});

test('canonical command fingerprint ignores key order but detects value changes', () => {
  const { store, calls } = makeHarness();
  const { roomCode, seats } = fullRoom(store);
  store.act(roomCode, 0, {
    connectionId: seats[0].connectionId,
    requestId: 'k1',
    expectedSeq: 0,
    command: { type: 'inc', by: 1, meta: { x: 1, y: 2 } },
  });
  const before = calls.length;
  const retry = store.act(roomCode, 0, {
    connectionId: seats[0].connectionId,
    requestId: 'k1',
    expectedSeq: 0,
    command: { meta: { y: 2, x: 1 }, by: 1, type: 'inc' },
  });
  assert.equal(retry.duplicate, true);
  assert.equal(calls.length, before);
  expectCode(
    () => store.act(roomCode, 0, {
      connectionId: seats[0].connectionId,
      requestId: 'k1',
      expectedSeq: 0,
      command: { type: 'inc', by: 1, meta: { x: 1, y: 3 } },
    }),
    'REQUEST_CONFLICT',
  );
});

test('failed apply leaves seq and requestId unconsumed', () => {
  const { store } = makeHarness();
  const { roomCode, seats } = fullRoom(store);
  assert.throws(
    () => store.act(roomCode, 0, {
      connectionId: seats[0].connectionId,
      requestId: 'r1',
      expectedSeq: 0,
      command: { type: 'boom' },
    }),
    /apply failed/,
  );
  const snapshot = store.snapshot(roomCode, 0, seats[0].connectionId);
  assert.equal(snapshot.seq, 0);
  const ok = store.act(roomCode, 0, {
    connectionId: seats[0].connectionId,
    requestId: 'r1',
    expectedSeq: 0,
    command: { type: 'inc', by: 2 },
  });
  assert.equal(ok.seq, 1);
  assert.equal(ok.view.count, 2);
});

test('disconnect keeps the seat and blocks actions until reconnect', () => {
  const { store } = makeHarness();
  const { roomCode, seats } = fullRoom(store);
  assert.deepEqual(store.disconnect(roomCode, 0, seats[0].connectionId), {
    seatIndex: 0,
    connected: false,
  });
  expectCode(() => store.join(roomCode), 'ROOM_FULL');
  expectCode(
    () => store.act(roomCode, 0, {
      connectionId: seats[0].connectionId,
      requestId: 'x',
      expectedSeq: 0,
      command: { type: 'inc', by: 1 },
    }),
    'STALE_CONNECTION',
  );
  expectCode(() => store.snapshot(roomCode, 0, seats[0].connectionId), 'STALE_CONNECTION');
  expectCode(() => store.disconnect(roomCode, 0, seats[0].connectionId), 'STALE_CONNECTION');
  expectCode(() => store.reconnect(roomCode, 'wrong-token'), 'INVALID_TOKEN');

  const reconnected = store.reconnect(roomCode, seats[0].token);
  assert.equal(reconnected.seatIndex, 0);
  assert.equal(reconnected.seq, 0);
  assert.notEqual(reconnected.connectionId, seats[0].connectionId);
  assert.deepEqual(reconnected.view, { count: 0, log: [], seat: 0 });
  assert.equal('token' in reconnected, false);

  expectCode(
    () => store.act(roomCode, 0, {
      connectionId: seats[0].connectionId,
      requestId: 'x',
      expectedSeq: 0,
      command: { type: 'inc', by: 1 },
    }),
    'STALE_CONNECTION',
  );
  const result = store.act(roomCode, 0, {
    connectionId: reconnected.connectionId,
    requestId: 'x',
    expectedSeq: 0,
    command: { type: 'inc', by: 1 },
  });
  assert.equal(result.seq, 1);
  assert.equal(result.view.count, 1);
});

test('reconnect replaces the previous connection even while connected', () => {
  const { store } = makeHarness();
  const { roomCode, seats } = fullRoom(store);
  const first = store.reconnect(roomCode, seats[1].token);
  const second = store.reconnect(roomCode, seats[1].token);
  assert.notEqual(first.connectionId, second.connectionId);
  expectCode(() => store.snapshot(roomCode, 1, first.connectionId), 'STALE_CONNECTION');
  expectCode(
    () => store.act(roomCode, 1, {
      connectionId: first.connectionId,
      requestId: 'p',
      expectedSeq: 0,
      command: { type: 'inc', by: 1 },
    }),
    'STALE_CONNECTION',
  );
  const snapshot = store.snapshot(roomCode, 1, second.connectionId);
  assert.equal(snapshot.seq, 0);
  assert.equal(snapshot.view.seat, 1);
  assert.deepEqual(snapshot.seats, [
    { occupied: true, connected: true },
    { occupied: true, connected: true },
  ]);
});

test('snapshot and action responses never expose tokens, other seats, or full state', () => {
  const { store } = makeHarness();
  const created = store.create({ seatCount: 3, state: { count: 0, log: [] } });
  const joined = store.join(created.roomCode);
  const snapshot = store.snapshot(created.roomCode, 0, created.connectionId);
  const createdOut = JSON.stringify(created);
  const joinedOut = JSON.stringify(joined);
  const snapshotOut = JSON.stringify(snapshot);
  assert.equal(createdOut.includes(joined.token), false);
  assert.equal(joinedOut.includes(created.token), false);
  assert.equal(snapshotOut.includes(created.token), false);
  assert.equal(snapshotOut.includes(joined.token), false);
  assert.equal(snapshotOut.includes(created.connectionId), false);
  assert.equal('state' in snapshot, false);
  assert.deepEqual(snapshot.seats, [
    { occupied: true, connected: true },
    { occupied: true, connected: true },
    { occupied: false, connected: false },
  ]);
  assert.deepEqual(snapshot.view, { count: 0, log: [], seat: 0 });
});

test('rooms are isolated and options are validated', () => {
  assert.throws(() => new RoomStore({}), TypeError);
  assert.throws(() => new RoomStore({ apply: () => ({}), project: null }), TypeError);
  const { store } = makeHarness();
  const a = fullRoom(store);
  const b = fullRoom(store);
  assert.notEqual(a.roomCode, b.roomCode);
  store.act(a.roomCode, 0, {
    connectionId: a.seats[0].connectionId,
    requestId: 'r',
    expectedSeq: 0,
    command: { type: 'inc', by: 9 },
  });
  const snapshotB = store.snapshot(b.roomCode, 0, b.seats[0].connectionId);
  assert.equal(snapshotB.seq, 0);
  assert.equal(snapshotB.view.count, 0);
  // Room A token cannot reconnect to room B.
  expectCode(() => store.reconnect(b.roomCode, a.seats[0].token), 'INVALID_TOKEN');
  expectCode(() => store.act(a.roomCode, 9, {
    connectionId: a.seats[0].connectionId,
    requestId: 'r2',
    expectedSeq: 1,
    command: {},
  }), 'INVALID_SEAT');
  expectCode(
    () => store.act(a.roomCode, 1, {
      connectionId: a.seats[1].connectionId,
      requestId: '',
      expectedSeq: 1,
      command: {},
    }),
    'INVALID_REQUEST',
  );
  expectCode(
    () => store.act(a.roomCode, 1, {
      connectionId: a.seats[1].connectionId,
      requestId: 'r3',
      expectedSeq: 1,
      command: undefined,
    }),
    'INVALID_COMMAND',
  );
});
