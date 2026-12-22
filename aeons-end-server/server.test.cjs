'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const WsClient = require('ws');
const { startServer } = require('./server.cjs');

function makeEngine() {
  const calls = { createMatch: [], apply: [] };
  const createMatch = (config) => {
    calls.createMatch.push(config);
    return {
      count: 0,
      log: [],
      secrets: config.mages.map((_, index) => `secret-${index}`),
      config: { mages: config.mages.slice(), nemesis: config.nemesis, difficulty: config.difficulty },
    };
  };
  const apply = (state, seatIndex, command) => {
    calls.apply.push({ state, seatIndex, command });
    if (command.type === 'inc') {
      return { ...state, count: state.count + command.by, log: [...state.log, seatIndex] };
    }
    if (command.type === 'boom') throw new Error('engine exploded');
    return { ...state, log: [...state.log, seatIndex] };
  };
  const project = (state, seatIndex) => ({
    count: state.count,
    log: state.log.slice(),
    seat: seatIndex,
    secret: state.secrets[seatIndex],
    mages: state.config.mages.slice(),
  });
  return { createMatch, apply, project, calls };
}

async function startFakeServer(t) {
  const engine = makeEngine();
  const handle = await startServer({
    port: 0,
    createMatch: engine.createMatch,
    apply: engine.apply,
    project: engine.project,
  });
  t.after(() => handle.close());
  return { handle, engine };
}

function createClient(url, options) {
  const ws = options ? new WsClient(url, options) : new WebSocket(url);
  const inbox = [];
  const waiters = [];
  const closeWaiters = [];
  let closedInfo = null;

  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', () => reject(new Error('websocket failed to open')), { once: true });
  });
  ws.addEventListener('error', () => {});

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

  ws.addEventListener('close', (event) => {
    closedInfo = { code: event.code, reason: event.reason };
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(`socket closed before message: ${closedInfo.code}`));
    }
    for (const resolve of closeWaiters.splice(0)) resolve(closedInfo);
  });

  function next(predicate = () => true, timeoutMs = 2000) {
    const index = inbox.findIndex(predicate);
    if (index !== -1) return Promise.resolve(inbox.splice(index, 1)[0]);
    if (closedInfo) return Promise.reject(new Error(`socket closed: ${closedInfo.code}`));
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const position = waiters.indexOf(waiter);
        if (position !== -1) waiters.splice(position, 1);
        reject(new Error('timed out waiting for message'));
      }, timeoutMs);
      waiters.push(waiter);
    });
  }

  function send(message) {
    ws.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  function waitClose(timeoutMs = 2000) {
    if (closedInfo) return Promise.resolve(closedInfo);
    return new Promise((resolve, reject) => {
      let timer;
      const entry = (info) => {
        clearTimeout(timer);
        resolve(info);
      };
      timer = setTimeout(() => {
        const position = closeWaiters.indexOf(entry);
        if (position !== -1) closeWaiters.splice(position, 1);
        reject(new Error('timed out waiting for close'));
      }, timeoutMs);
      closeWaiters.push(entry);
    });
  }

  function close() {
    if (closedInfo) return Promise.resolve(closedInfo);
    try {
      ws.close();
    } catch (error) {
      return waitClose();
    }
    return waitClose();
  }

  function pending() {
    return inbox.slice();
  }

  return { ws, opened, next, send, waitClose, close, pending };
}

async function connect(url, options) {
  const client = createClient(url, options);
  await client.opened;
  return client;
}

function rawUpgradeStatus(port, origin, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    let settled = false;
    let data = '';
    const finish = (value, error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    socket.setTimeout(2000, () => finish(null, new Error('raw upgrade timeout')));
    socket.on('error', (error) => finish(null, error));
    socket.on('close', () => {
      if (!settled) finish(null, new Error('connection closed before response'));
    });
    socket.on('connect', () => {
      const headers = [
        `GET ${options.path || '/'} HTTP/1.1`,
        `Host: ${options.host || `127.0.0.1:${port}`}`,
        'Connection: Upgrade',
        'Upgrade: websocket',
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: MDEyMzQ1Njc4OWFiY2RlZg==',
      ];
      if (origin !== undefined && origin !== null) headers.push(`Origin: ${origin}`);
      headers.push('', '');
      socket.write(headers.join('\r\n'));
    });
    socket.on('data', (chunk) => {
      data += chunk.toString('latin1');
      const end = data.indexOf('\r\n');
      if (end === -1) return;
      const statusLine = data.slice(0, end);
      const match = /^HTTP\/1\.[01] (\d{3})/.exec(statusLine);
      if (!match) finish(null, new Error(`bad status line: ${statusLine}`));
      else finish(Number(match[1]));
    });
  });
}

function validConfig(seatCount = 2) {
  const mages = Array.from({ length: seatCount }, (_, index) => `mage-${index}`);
  return { mages, nemesis: 'nemesis-1', difficulty: 'standard' };
}

async function createRoom(handle, seatCount = 2) {
  const client = await connect(handle.url);
  client.send({ type: 'create', config: validConfig(seatCount) });
  const joined = await client.next((message) => message.type === 'joined');
  const state = await client.next((message) => message.type === 'state');
  return { client, joined, state };
}

async function joinRoom(handle, roomCode, existing = []) {
  const client = await connect(handle.url);
  client.send({ type: 'join', roomCode });
  const joined = await client.next((message) => message.type === 'joined');
  const state = await client.next((message) => message.type === 'state');
  const broadcasts = [];
  for (const other of existing) {
    broadcasts.push(await other.next((message) => message.type === 'state'));
  }
  return { client, joined, state, broadcasts };
}

test('startServer exposes loopback address and validates injected engine', async (t) => {
  const engine = makeEngine();
  await assert.rejects(() => startServer({ port: 0 }), TypeError);
  await assert.rejects(
    () => startServer({ port: 0, createMatch: engine.createMatch, apply: engine.apply, project: null }),
    TypeError,
  );
  await assert.rejects(
    () => startServer({
      port: 0,
      host: '0.0.0.0',
      createMatch: engine.createMatch,
      apply: engine.apply,
      project: engine.project,
    }),
    TypeError,
  );
  const { handle } = await startFakeServer(t);
  assert.equal(handle.host, '127.0.0.1');
  assert.match(handle.url, /^ws:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(handle.port > 0);
});

test('create and join reply joined and broadcast per-seat state', async (t) => {
  const { handle, engine } = await startFakeServer(t);
  const first = await connect(handle.url);
  t.after(() => first.close());
  first.send({ type: 'create', config: validConfig(3) });

  const joined0 = await first.next((message) => message.type === 'joined');
  assert.match(joined0.roomCode, /^[A-Z2-9]{6}$/);
  assert.equal(joined0.seatIndex, 0);
  assert.equal(typeof joined0.token, 'string');
  assert.ok(joined0.token.length >= 40);
  const state0 = await first.next((message) => message.type === 'state');
  assert.equal(state0.roomCode, joined0.roomCode);
  assert.equal(state0.seatIndex, 0);
  assert.equal(state0.seq, 0);
  assert.deepEqual(state0.connected, [0]);
  assert.deepEqual(state0.view, {
    count: 0,
    log: [],
    seat: 0,
    secret: 'secret-0',
    mages: ['mage-0', 'mage-1', 'mage-2'],
  });
  assert.equal('state' in state0, false);
  assert.equal(JSON.stringify(state0).includes(joined0.token), false);
  assert.deepEqual(engine.calls.createMatch, [validConfig(3)]);

  const second = await connect(handle.url);
  t.after(() => second.close());
  second.send({ type: 'join', roomCode: joined0.roomCode });
  const joined1 = await second.next((message) => message.type === 'joined');
  assert.equal(joined1.roomCode, joined0.roomCode);
  assert.equal(joined1.seatIndex, 1);
  assert.notEqual(joined1.token, joined0.token);
  const state1 = await second.next((message) => message.type === 'state');
  const broadcast0 = await first.next((message) => message.type === 'state');
  for (const state of [state1, broadcast0]) {
    assert.equal(state.roomCode, joined0.roomCode);
    assert.equal(state.seq, 0);
    assert.deepEqual(state.connected, [0, 1]);
  }
  assert.equal(state1.seatIndex, 1);
  assert.equal(state1.view.seat, 1);
  assert.equal(state1.view.secret, 'secret-1');
  assert.equal(broadcast0.seatIndex, 0);
  assert.equal(broadcast0.view.seat, 0);
  assert.equal(broadcast0.view.secret, 'secret-0');
  assert.equal(JSON.stringify(state1).includes(joined0.token), false);
  assert.equal(JSON.stringify(broadcast0).includes(joined1.token), false);

  const third = await connect(handle.url);
  t.after(() => third.close());
  third.send({ type: 'join', roomCode: joined0.roomCode });
  const joined2 = await third.next((message) => message.type === 'joined');
  assert.equal(joined2.seatIndex, 2);
  const state2 = await third.next((message) => message.type === 'state');
  const broadcast1 = await first.next((message) => message.type === 'state');
  const broadcast2 = await second.next((message) => message.type === 'state');
  for (const state of [state2, broadcast1, broadcast2]) {
    assert.deepEqual(state.connected, [0, 1, 2]);
  }
  assert.equal(state2.view.seat, 2);
  assert.equal(state2.view.secret, 'secret-2');

  const fourth = await connect(handle.url);
  t.after(() => fourth.close());
  fourth.send({ type: 'join', roomCode: joined0.roomCode });
  assert.deepEqual(await fourth.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'ROOM_FULL',
  });
});

test('act acks, applies with seat index, broadcasts state, dedupes and rejects stale actions', async (t) => {
  const { handle, engine } = await startFakeServer(t);
  const created = await createRoom(handle, 2);
  t.after(() => created.client.close());
  const roomCode = created.joined.roomCode;

  const joined = await joinRoom(handle, roomCode, [created.client]);
  t.after(() => joined.client.close());
  const first = created.client;
  const second = joined.client;

  first.send({ type: 'act', requestId: 'a1', expectedSeq: 0, command: { type: 'inc', by: 3 } });
  assert.deepEqual(await first.next((message) => message.type === 'ack'), {
    type: 'ack',
    requestId: 'a1',
    seq: 1,
  });
  const stateA0 = await first.next((message) => message.type === 'state');
  const stateA1 = await second.next((message) => message.type === 'state');
  for (const state of [stateA0, stateA1]) {
    assert.equal(state.seq, 1);
    assert.deepEqual(state.connected, [0, 1]);
    assert.equal(state.view.count, 3);
    assert.deepEqual(state.view.log, [0]);
  }
  assert.equal(stateA0.seatIndex, 0);
  assert.equal(stateA0.view.seat, 0);
  assert.equal(stateA1.seatIndex, 1);
  assert.equal(stateA1.view.seat, 1);
  assert.equal(engine.calls.apply.length, 1);
  assert.equal(engine.calls.apply[0].seatIndex, 0);
  assert.deepEqual(engine.calls.apply[0].command, { type: 'inc', by: 3 });

  second.send({ type: 'act', requestId: 'b1', expectedSeq: 0, command: { type: 'inc', by: 9 } });
  assert.deepEqual(await second.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'STALE_SEQ',
  });
  assert.equal(engine.calls.apply.length, 1);

  second.send({ type: 'act', requestId: 'b2', expectedSeq: 1, command: { type: 'inc', by: 2 } });
  assert.deepEqual(await second.next((message) => message.type === 'ack'), {
    type: 'ack',
    requestId: 'b2',
    seq: 2,
  });
  const stateB0 = await first.next((message) => message.type === 'state');
  const stateB1 = await second.next((message) => message.type === 'state');
  assert.equal(stateB0.seq, 2);
  assert.equal(stateB1.seq, 2);
  assert.equal(stateB0.view.count, 5);
  assert.deepEqual(stateB0.view.log, [0, 1]);
  assert.equal(stateB0.view.seat, 0);
  assert.equal(stateB1.view.seat, 1);

  first.send({ type: 'act', requestId: 'a1', expectedSeq: 0, command: { type: 'inc', by: 3 } });
  assert.deepEqual(await first.next((message) => message.type === 'ack'), {
    type: 'ack',
    requestId: 'a1',
    seq: 1,
  });
  assert.equal(engine.calls.apply.length, 2);

  first.send({ type: 'act', requestId: 'a3', expectedSeq: 2, command: { type: 'inc', by: 1 } });
  assert.deepEqual(await first.next((message) => message.type === 'ack'), {
    type: 'ack',
    requestId: 'a3',
    seq: 3,
  });
  const stateC0 = await first.next((message) => message.type === 'state');
  const stateC1 = await second.next((message) => message.type === 'state');
  assert.equal(stateC0.seq, 3);
  assert.equal(stateC1.seq, 3);
  assert.equal(stateC0.view.count, 6);
  assert.deepEqual(stateC0.view.log, [0, 1, 0]);
  assert.equal(engine.calls.apply.length, 3);

  first.send({ type: 'act', requestId: 'a1', expectedSeq: 0, command: { type: 'inc', by: 4 } });
  assert.deepEqual(await first.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'REQUEST_CONFLICT',
  });

  first.send({ type: 'act', requestId: 'a4', expectedSeq: 3, command: { type: 'boom' } });
  assert.deepEqual(await first.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'INTERNAL_ERROR',
  });

  first.send({ type: 'act', requestId: 'a5', expectedSeq: 3, command: { type: 'inc', by: 4 } });
  assert.deepEqual(await first.next((message) => message.type === 'ack'), {
    type: 'ack',
    requestId: 'a5',
    seq: 4,
  });
  const stateD0 = await first.next((message) => message.type === 'state');
  const stateD1 = await second.next((message) => message.type === 'state');
  assert.equal(stateD0.seq, 4);
  assert.equal(stateD1.seq, 4);
  assert.equal(stateD0.view.count, 10);
  assert.equal(engine.calls.apply.length, 5);
});

test('create config whitelist, malformed messages and room errors are rejected with codes', async (t) => {
  const { handle, engine } = await startFakeServer(t);
  const client = await connect(handle.url);
  t.after(() => client.close());

  const errors = [
    [{ type: 'create', config: { ...validConfig(2), extra: true } }, 'INVALID_CONFIG'],
    [{ type: 'create', config: { mages: ['mage-0'], nemesis: 'n', difficulty: 'standard' } }, 'INVALID_SEAT_COUNT'],
    [{ type: 'create', config: { mages: ['0', '1', '2', '3', '4'], nemesis: 'n', difficulty: 'standard' } }, 'INVALID_SEAT_COUNT'],
    [{ type: 'create', config: { mages: ['mage-0', ''], nemesis: 'n', difficulty: 'standard' } }, 'INVALID_CONFIG'],
    [{ type: 'create', config: { mages: ['mage-0', 'mage-1'], nemesis: '', difficulty: 'standard' } }, 'INVALID_CONFIG'],
    [{ type: 'create', config: { mages: ['mage-0', 'mage-1'], nemesis: 'n' } }, 'INVALID_CONFIG'],
    [{ type: 'create', config: null }, 'INVALID_CONFIG'],
    [{ type: 'act', requestId: 'r1', expectedSeq: 0, command: {} }, 'NOT_IN_ROOM'],
    [{ type: 'join', roomCode: 'NOPE00' }, 'ROOM_NOT_FOUND'],
    [{ type: 'reconnect', roomCode: 'NOPE00', token: 'token' }, 'ROOM_NOT_FOUND'],
    [{ type: 'unknown' }, 'INVALID_MESSAGE'],
    ['{not json', 'INVALID_MESSAGE'],
    [null, 'INVALID_MESSAGE'],
  ];
  for (const [message, code] of errors) {
    client.send(message);
    assert.deepEqual(await client.next((reply) => reply.type === 'error'), { type: 'error', code });
  }
  assert.equal(engine.calls.createMatch.length, 0);

  client.send({ type: 'create', config: validConfig(2) });
  const joined = await client.next((message) => message.type === 'joined');
  await client.next((message) => message.type === 'state');
  client.send({ type: 'create', config: validConfig(2) });
  assert.deepEqual(await client.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'ALREADY_IN_ROOM',
  });
  client.send({ type: 'join', roomCode: joined.roomCode });
  assert.deepEqual(await client.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'ALREADY_IN_ROOM',
  });
  client.send({ type: 'reconnect', roomCode: joined.roomCode, token: joined.token });
  assert.deepEqual(await client.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'ALREADY_IN_ROOM',
  });

  const other = await connect(handle.url);
  t.after(() => other.close());
  other.send({ type: 'reconnect', roomCode: joined.roomCode, token: 'wrong-token' });
  assert.deepEqual(await other.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'INVALID_TOKEN',
  });
});

test('oversized messages close the connection without creating a room', async (t) => {
  const { handle, engine } = await startFakeServer(t);
  const client = await connect(handle.url);
  t.after(() => client.close());
  client.send('x'.repeat(70 * 1024));
  const closed = await client.waitClose();
  assert.equal(closed.code, 1009);
  assert.equal(engine.calls.createMatch.length, 0);

  const healthy = await connect(handle.url);
  t.after(() => healthy.close());
  healthy.send({ type: 'create', config: validConfig(2) });
  const joined = await healthy.next((message) => message.type === 'joined');
  assert.equal(joined.seatIndex, 0);
});

test('browser origins are restricted to loopback hosts', async (t) => {
  const { handle } = await startFakeServer(t);
  assert.equal(await rawUpgradeStatus(handle.port, 'http://evil.example'), 403);
  assert.equal(await rawUpgradeStatus(handle.port, 'http://localhost.evil.example'), 403);
  assert.equal(await rawUpgradeStatus(handle.port, 'http://127.0.0.1.evil.example:8080'), 403);
  assert.equal(await rawUpgradeStatus(handle.port, 'null'), 403);
  assert.equal(await rawUpgradeStatus(handle.port, 'file://localhost'), 403);
  assert.equal(await rawUpgradeStatus(handle.port, 'http://localhost:5173'), 101);
  assert.equal(await rawUpgradeStatus(handle.port, 'http://127.0.0.1:8080'), 101);
  assert.equal(await rawUpgradeStatus(handle.port, 'https://[::1]:8443'), 101);
});

test('reconnect replaces and closes the old socket, which stops receiving state', async (t) => {
  const { handle } = await startFakeServer(t);
  const created = await createRoom(handle, 2);
  const oldOwner = created.client;
  t.after(() => oldOwner.close());
  const roomCode = created.joined.roomCode;
  const joined = await joinRoom(handle, roomCode, [oldOwner]);
  t.after(() => joined.client.close());
  const other = joined.client;

  const replacement = await connect(handle.url);
  t.after(() => replacement.close());
  replacement.send({ type: 'reconnect', roomCode, token: created.joined.token });
  const rejoined = await replacement.next((message) => message.type === 'joined');
  assert.deepEqual(
    { type: rejoined.type, roomCode: rejoined.roomCode, seatIndex: rejoined.seatIndex, token: rejoined.token },
    { type: 'joined', roomCode, seatIndex: 0, token: created.joined.token },
  );
  const newState = await replacement.next((message) => message.type === 'state');
  const otherState = await other.next((message) => message.type === 'state');
  assert.equal(newState.seatIndex, 0);
  assert.deepEqual(newState.connected, [0, 1]);
  assert.equal(otherState.seatIndex, 1);
  assert.deepEqual(otherState.connected, [0, 1]);

  const oldClosed = await oldOwner.waitClose();
  assert.equal(oldClosed.code, 4001);

  other.send({ type: 'act', requestId: 'x1', expectedSeq: 0, command: { type: 'inc', by: 1 } });
  assert.deepEqual(await other.next((message) => message.type === 'ack'), {
    type: 'ack',
    requestId: 'x1',
    seq: 1,
  });
  const replacementState = await replacement.next((message) => message.type === 'state');
  assert.equal(replacementState.seq, 1);
  assert.equal(replacementState.seatIndex, 0);
  assert.equal(replacementState.view.seat, 0);
  assert.equal(replacementState.view.count, 1);
  assert.equal(oldOwner.pending().some((message) => message.type === 'state' && message.seq === 1), false);
});

test('disconnect and reconnect broadcast connected seat changes', async (t) => {
  const { handle } = await startFakeServer(t);
  const created = await createRoom(handle, 2);
  t.after(() => created.client.close());
  const owner = created.client;
  const roomCode = created.joined.roomCode;
  const joined = await joinRoom(handle, roomCode, [owner]);
  const token = joined.joined.token;

  await joined.client.close();
  const disconnected = await owner.next((message) => message.type === 'state');
  assert.equal(disconnected.seq, 0);
  assert.equal(disconnected.seatIndex, 0);
  assert.deepEqual(disconnected.connected, [0]);

  const returning = await connect(handle.url);
  t.after(() => returning.close());
  returning.send({ type: 'reconnect', roomCode, token });
  const rejoined = await returning.next((message) => message.type === 'joined');
  assert.equal(rejoined.roomCode, roomCode);
  assert.equal(rejoined.seatIndex, 1);
  assert.equal(rejoined.token, token);
  const returningState = await returning.next((message) => message.type === 'state');
  const ownerState = await owner.next((message) => message.type === 'state');
  assert.deepEqual(returningState.connected, [0, 1]);
  assert.deepEqual(ownerState.connected, [0, 1]);
  assert.equal(returningState.seatIndex, 1);
  assert.equal(returningState.view.seat, 1);
  assert.equal(ownerState.seatIndex, 0);
  assert.equal(ownerState.view.seat, 0);
});

test('version handshake reports the server version and rejects mismatched clients', async (t) => {
  const { handle, engine } = await startFakeServer(t);
  const matching = await connect(handle.url);
  t.after(() => matching.close());
  matching.send({ type: 'create', config: validConfig(2), clientVersion: 'preview-15' });
  const joined = await matching.next((message) => message.type === 'joined');
  assert.equal(joined.version, 'preview-15');
  assert.equal(handle.version, 'preview-15');

  const mismatched = await connect(handle.url);
  t.after(() => mismatched.close());
  mismatched.send({ type: 'create', config: validConfig(2), clientVersion: 'preview-12' });
  assert.deepEqual(await mismatched.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });
  assert.equal(engine.calls.createMatch.length, 1);

  const legacy = await connect(handle.url);
  t.after(() => legacy.close());
  legacy.send({ type: 'create', config: validConfig(2) });
  const legacyJoined = await legacy.next((message) => message.type === 'joined');
  assert.equal(legacyJoined.version, 'preview-15');
});

test('non-loopback proxy requires clientVersion and rejects before creating a room', async (t) => {
  const engine = makeEngine();
  const host = '192.168.50.10:5372';
  const origin = 'http://192.168.50.10:5372';
  const handle = await startServer({
    port: 0,
    createMatch: engine.createMatch,
    apply: engine.apply,
    project: engine.project,
    version: 'preview-13',
    allowedOrigins: [origin],
    allowedHosts: [host],
  });
  t.after(() => handle.close());

  const missing = await connect(handle.url, { origin, headers: { host } });
  t.after(() => missing.close());
  missing.send({ type: 'create', config: validConfig(2) });
  assert.deepEqual(await missing.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });
  assert.equal(engine.calls.createMatch.length, 0);

  const mismatched = await connect(handle.url, { origin, headers: { host } });
  t.after(() => mismatched.close());
  mismatched.send({ type: 'create', config: validConfig(2), clientVersion: 'preview-12' });
  assert.deepEqual(await mismatched.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });
  assert.equal(engine.calls.createMatch.length, 0);

  const matching = await connect(handle.url, { origin, headers: { host } });
  t.after(() => matching.close());
  matching.send({ type: 'create', config: validConfig(2), clientVersion: 'preview-13' });
  const joined = await matching.next((message) => message.type === 'joined');
  assert.equal(joined.version, 'preview-13');
  await matching.next((message) => message.type === 'state');
  assert.equal(engine.calls.createMatch.length, 1);
});

test('explicit cross-origin policy allows only the exact HTTPS pages origin and host pair', async (t) => {
  const engine = makeEngine();
  const tailscaleHost = 'demo.tail1234.ts.net';
  const pagesOrigin = 'https://ckxwzs.github.io';
  const handle = await startServer({
    port: 0,
    createMatch: engine.createMatch,
    apply: engine.apply,
    project: engine.project,
    version: 'preview-13',
    allowedOrigins: [`https://${tailscaleHost}`],
    allowedHosts: [tailscaleHost, `${tailscaleHost}:443`],
    crossOriginPolicy: {
      origin: pagesOrigin,
      hosts: [tailscaleHost, `${tailscaleHost}:443`],
    },
  });
  t.after(() => handle.close());

  assert.equal(await rawUpgradeStatus(handle.port, pagesOrigin, { host: tailscaleHost }), 101);
  assert.equal(
    await rawUpgradeStatus(handle.port, pagesOrigin, { host: `${tailscaleHost}:443`, path: '/ws' }),
    101,
  );
  assert.equal(await rawUpgradeStatus(handle.port, `https://${tailscaleHost}`, { host: tailscaleHost }), 101);
  assert.equal(await rawUpgradeStatus(handle.port, pagesOrigin, { host: tailscaleHost, path: '/other' }), 404);

  for (const origin of [
    'http://ckxwzs.github.io',
    'https://ckxwzs.github.io.evil.example',
    'https://other.github.io',
    'https://ckxwzs.github.io/path',
    'https://ckxwzs.github.io:8443',
    null,
  ]) {
    assert.equal(await rawUpgradeStatus(handle.port, origin, { host: tailscaleHost }), 403);
  }
  assert.equal(
    await rawUpgradeStatus(handle.port, pagesOrigin, { host: `${tailscaleHost}.evil.example` }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, pagesOrigin, { host: `127.0.0.1:${handle.port}` }),
    403,
  );

  const missing = await connect(handle.url, { origin: pagesOrigin, headers: { host: tailscaleHost } });
  t.after(() => missing.close());
  missing.send({ type: 'create', config: validConfig(2) });
  assert.deepEqual(await missing.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'VERSION_MISMATCH',
  });
  assert.equal(engine.calls.createMatch.length, 0);

  const matching = await connect(handle.url, { origin: pagesOrigin, headers: { host: tailscaleHost } });
  t.after(() => matching.close());
  matching.send({ type: 'create', config: validConfig(2), clientVersion: 'preview-13' });
  const joined = await matching.next((message) => message.type === 'joined');
  assert.equal(joined.version, 'preview-13');
  await matching.next((message) => message.type === 'state');
  assert.equal(engine.calls.createMatch.length, 1);

  await assert.rejects(
    () => startServer({
      port: 0,
      createMatch: engine.createMatch,
      apply: engine.apply,
      project: engine.project,
      crossOriginPolicy: { origin: 'http://ckxwzs.github.io', hosts: [tailscaleHost] },
    }),
    TypeError,
  );
  await assert.rejects(
    () => startServer({
      port: 0,
      createMatch: engine.createMatch,
      apply: engine.apply,
      project: engine.project,
      crossOriginPolicy: { origin: pagesOrigin, hosts: ['*'] },
    }),
    TypeError,
  );
});

test('application ping receives pong', async (t) => {
  const { handle } = await startFakeServer(t);
  const client = await connect(handle.url);
  t.after(() => client.close());
  client.send({ type: 'ping', t: 42 });
  assert.deepEqual(await client.next((message) => message.type === 'pong'), { type: 'pong', t: 42 });
});

test('server heartbeat terminates unresponsive sockets and marks the seat offline', async (t) => {
  const engine = makeEngine();
  const handle = await startServer({
    port: 0,
    createMatch: engine.createMatch,
    apply: engine.apply,
    project: engine.project,
    heartbeatIntervalMs: 40,
  });
  t.after(() => handle.close());
  const owner = await connect(handle.url);
  t.after(() => owner.close());
  owner.send({ type: 'create', config: validConfig(2) });
  const joined = await owner.next((message) => message.type === 'joined');
  await owner.next((message) => message.type === 'state');

  const silent = new WsClient(handle.url, { autoPong: false });
  t.after(() => {
    try {
      silent.terminate();
    } catch (error) {
      // Already closed.
    }
  });
  await new Promise((resolve, reject) => {
    silent.once('open', resolve);
    silent.once('error', reject);
  });
  silent.send(JSON.stringify({ type: 'join', roomCode: joined.roomCode }));
  const withBoth = await owner.next((message) => message.type === 'state' && message.connected.length === 2);
  assert.deepEqual(withBoth.connected, [0, 1]);

  const offline = await owner.next((message) => message.type === 'state' && message.connected.length === 1, 2000);
  assert.deepEqual(offline.connected, [0]);
});

test('configured host and origin allowlists require exact matches', async (t) => {
  const engine = makeEngine();
  const handle = await startServer({
    port: 0,
    createMatch: engine.createMatch,
    apply: engine.apply,
    project: engine.project,
    allowedOrigins: ['http://192.168.50.10:5362', 'https://demo.tail1234.ts.net'],
    allowedHosts: [
      '192.168.50.10:5362',
      'demo.tail1234.ts.net',
      'demo.tail1234.ts.net:443',
    ],
  });
  t.after(() => handle.close());

  assert.equal(
    await rawUpgradeStatus(handle.port, 'http://192.168.50.10:5362', { host: '192.168.50.10:5362' }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'http://192.168.50.10:5362', { host: '192.168.50.10:5362', path: '/ws' }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'https://demo.tail1234.ts.net', { host: 'demo.tail1234.ts.net' }),
    101,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'https://demo.tail1234.ts.net', { host: 'demo.tail1234.ts.net:443' }),
    101,
  );

  assert.equal(
    await rawUpgradeStatus(handle.port, 'http://192.168.50.11:5362', { host: '192.168.50.10:5362' }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'http://192.168.50.10:5362.evil.example', { host: '192.168.50.10:5362' }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'http://127.0.0.1:5362', { host: '127.0.0.1:5362' }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'http://192.168.50.10:5362', { host: '192.168.50.10:5363' }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'https://demo.tail1234.ts.net', { host: 'demo.tail1234.ts.net.evil.example' }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, null, { host: '192.168.50.10:5362' }),
    403,
  );
  assert.equal(
    await rawUpgradeStatus(handle.port, 'http://192.168.50.10:5362', { host: '192.168.50.10:5362', path: '/other' }),
    404,
  );
});

test('default server rejects non-loopback Host headers', async (t) => {
  const { handle } = await startFakeServer(t);
  assert.equal(await rawUpgradeStatus(handle.port, 'http://localhost:5173', { host: 'evil.example' }), 403);
  assert.equal(await rawUpgradeStatus(handle.port, 'http://localhost:5173'), 101);
});
