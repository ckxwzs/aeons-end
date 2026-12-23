'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./server.cjs');
const match = require('./match.cjs');

const SEED = 111;
const CONFIG = { mages: ['lash', 'mist'], nemesis: 'rageborne', difficulty: 'standard' };

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createClient(url) {
  const ws = new WebSocket(url);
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

async function connect(url) {
  const client = createClient(url);
  await client.opened;
  return client;
}

function assertHiddenState(message, expectedSeat, tokens) {
  assert.equal(message.type, 'state');
  assert.equal(message.seatIndex, expectedSeat);
  assert.equal(typeof message.seq, 'number');
  assert.equal('state' in message, false);
  const view = message.view;
  assert.ok(view && typeof view === 'object');
  assert.ok(Array.isArray(view.actions), 'view must include actions array');
  for (const action of view.actions) {
    assert.equal(typeof action.type, 'string');
    assert.ok('args' in action, 'each action must expose args');
  }
  assert.equal(Array.isArray(view.players), true);
  view.players.forEach((player, index) => {
    assert.equal(Array.isArray(player.hand), true, `seat ${expectedSeat} hand visibility for player ${index}`);
    assert.equal(Array.isArray(player.discard), true, `seat ${expectedSeat} discard visibility for player ${index}`);
  });
  const text = JSON.stringify(message);
  for (const token of tokens) {
    assert.equal(text.includes(token), false, 'seat token leaked in state message');
  }
}

function pickAction(actions) {
  const preferred = actions.find((action) => /play|cast|spell/i.test(action.type));
  return preferred ?? actions[0];
}

test('two real websocket clients play a seeded match with hidden info, turn guard, dedupe and reconnect', async (t) => {
  const handle = await startServer({
    port: 0,
    createMatch: (config) => match.createMatch(config, SEED),
    apply: match.apply,
    project: match.project,
  });
  const clients = [];
  t.after(async () => {
    for (const client of clients) {
      try {
        await client.close();
      } catch (error) {
        // Socket already closed.
      }
    }
    await handle.close();
  });

  const first = await connect(handle.url);
  clients.push(first);
  first.send({ type: 'create', config: CONFIG });
  const joined0 = await first.next((message) => message.type === 'joined');
  const initial0 = await first.next((message) => message.type === 'state');
  assert.equal(joined0.seatIndex, 0);
  assert.equal(typeof joined0.token, 'string');
  assert.equal(joined0.token.length >= 40, true);
  assert.equal(initial0.seq, 0);
  assert.deepEqual(initial0.connected, [0]);

  const second = await connect(handle.url);
  clients.push(second);
  second.send({ type: 'join', roomCode: joined0.roomCode });
  const joined1 = await second.next((message) => message.type === 'joined');
  const initial1 = await second.next((message) => message.type === 'state');
  const broadcast0 = await first.next((message) => message.type === 'state');
  assert.equal(joined1.roomCode, joined0.roomCode);
  assert.equal(joined1.seatIndex, 1);
  assert.notEqual(joined1.token, joined0.token);
  const tokens = [joined0.token, joined1.token];

  for (const [state, seat] of [[initial0, 0], [initial1, 1], [broadcast0, 0]]) {
    assert.equal(state.roomCode, joined0.roomCode);
    assert.equal(state.seq, 0);
    assert.deepEqual(state.connected, state === initial0 ? [0] : [0, 1]);
    assertHiddenState(state, seat, tokens);
  }
  assert.equal(Array.isArray(initial0.view.players[1].hand), true);
  assert.equal(Array.isArray(initial0.view.players[0].hand), true);
  assert.equal(Array.isArray(initial1.view.players[0].hand), true);
  assert.equal(Array.isArray(initial1.view.players[1].hand), true);
  assert.deepEqual(initial0.view.players[1].hand, initial1.view.players[1].hand);
  assert.deepEqual(initial0.view.players[0].hand, initial1.view.players[0].hand);
  assert.equal(Array.isArray(initial0.view.players[0].discard), true);
  assert.equal(Array.isArray(initial1.view.players[1].discard), true);

  let seq = 0;
  const latest = [initial0.view, initial1.view];

  function updateLatest(seat, senderState, receiverState) {
    if (seat === 0) {
      latest[0] = senderState.view;
      latest[1] = receiverState.view;
    } else {
      latest[1] = senderState.view;
      latest[0] = receiverState.view;
    }
  }

  async function act(seat, action, requestId) {
    const sender = seat === 0 ? first : second;
    const receiver = seat === 0 ? second : first;
    const expectedSeq = seq;
    const command = JSON.parse(JSON.stringify(action));
    sender.send({ type: 'act', requestId, expectedSeq, command });
    const reply = await sender.next((message) => message.type === 'ack' || message.type === 'error');
    assert.equal(reply.type, 'ack', `action ${action.type} rejected: ${JSON.stringify(reply)}`);
    assert.equal(reply.requestId, requestId);
    assert.equal(reply.seq, expectedSeq + 1);
    const senderState = await sender.next((message) => message.type === 'state');
    const receiverState = await receiver.next((message) => message.type === 'state');
    assert.equal(senderState.seq, expectedSeq + 1);
    assert.equal(receiverState.seq, expectedSeq + 1);
    for (const [state, stateSeat] of [[senderState, seat], [receiverState, 1 - seat]]) {
      assert.deepEqual(state.connected, [0, 1]);
      assertHiddenState(state, stateSeat, tokens);
    }
    seq = expectedSeq + 1;
    updateLatest(seat, senderState, receiverState);
    return { seat, action, requestId, expectedSeq, command, seq: expectedSeq + 1, states: [senderState, receiverState] };
  }

  function currentTurnSeat() {
    return [0, 1].find((seat) => latest[seat].currentTurn === latest[seat].players[seat].id);
  }

  function chooseAction() {
    const turnSeat = currentTurnSeat();
    if (turnSeat !== undefined && latest[turnSeat].actions.length > 0) {
      return { seat: turnSeat, action: pickAction(latest[turnSeat].actions) };
    }
    for (const seat of [0, 1]) {
      if (latest[seat].actions.length > 0) return { seat, action: pickAction(latest[seat].actions) };
    }
    return null;
  }

  const initialTurn = latest[0].currentTurn;
  const initialPhase = latest[0].currentPhase;
  const seenActionTypes = new Set();
  let sawPlayedCard = false;
  let active = (() => {
    const turnSeat = currentTurnSeat();
    if (turnSeat === undefined || latest[turnSeat].actions.length === 0) return undefined;
    return turnSeat;
  })();

  for (let step = 0; step < 120 && active === undefined; step += 1) {
    const choice = chooseAction();
    assert.ok(choice, `no available actions at seq ${seq}`);
    seenActionTypes.add(choice.action.type);
    await act(choice.seat, choice.action, `setup-${step}`);
    for (const view of latest) {
      if (view.players.some((player) => player.playedThisTurn.length > 0)) sawPlayedCard = true;
    }
    active = currentTurnSeat();
  }
  assert.notEqual(active, undefined, 'game did not reach a player turn');
  assert.ok(latest[active].actions.length > 0, 'current seat must have actions');

  const inactive = 1 - active;
  const probeAction = pickAction(latest[active].actions);
  const seqBeforeProbe = seq;
  const inactiveClient = inactive === 0 ? first : second;
  inactiveClient.send({
    type: 'act',
    requestId: 'off-turn-1',
    expectedSeq: seqBeforeProbe,
    command: JSON.parse(JSON.stringify(probeAction)),
  });
  const rejected = await inactiveClient.next((message) => message.type === 'ack' || message.type === 'error');
  assert.equal(rejected.type, 'error', 'non-current seat action must be rejected');
  assert.equal(typeof rejected.code, 'string');
  await delay(60);
  for (const client of [first, second]) {
    assert.equal(client.pending().some((message) => message.type === 'state'), false);
  }
  assert.equal(seq, seqBeforeProbe);

  let last = await act(active, probeAction, 'active-1');
  seenActionTypes.add(probeAction.type);
  if (latest.some((view) => view.players.some((player) => player.playedThisTurn.length > 0))) {
    sawPlayedCard = true;
  }

  for (let step = 0; step < 6; step += 1) {
    const choice = chooseAction();
    assert.ok(choice, `no available actions at seq ${seq}`);
    seenActionTypes.add(choice.action.type);
    last = await act(choice.seat, choice.action, `progress-${step}`);
    for (const view of latest) {
      if (view.players.some((player) => player.playedThisTurn.length > 0)) sawPlayedCard = true;
    }
  }

  assert.ok(seq >= 7, `expected several applied actions, got seq ${seq}`);
  const finalTurn = latest[0].currentTurn;
  const finalPhase = latest[0].currentPhase;
  const progressed = sawPlayedCard
    || seenActionTypes.size > 1
    || finalTurn !== initialTurn
    || finalPhase !== initialPhase
    || [...seenActionTypes].some((type) => /play|cast|spell|end|advance|turn|phase/i.test(type));
  assert.equal(progressed, true, 'actions did not visibly play cards or advance the game');

  const lastClient = last.seat === 0 ? first : second;
  lastClient.send({
    type: 'act',
    requestId: last.requestId,
    expectedSeq: last.expectedSeq,
    command: last.command,
  });
  const duplicateAck = await lastClient.next((message) => message.type === 'ack' || message.type === 'error');
  assert.equal(duplicateAck.type, 'ack');
  assert.equal(duplicateAck.requestId, last.requestId);
  assert.equal(duplicateAck.seq, last.seq);
  await delay(60);
  for (const client of [first, second]) {
    assert.equal(client.pending().some((message) => message.type === 'state'), false);
  }
  const choiceAfterDuplicate = chooseAction();
  assert.ok(choiceAfterDuplicate, 'no action available after duplicate request');
  const seqAfterDuplicate = seq;
  await act(choiceAfterDuplicate.seat, choiceAfterDuplicate.action, 'after-duplicate');
  assert.equal(seq, seqAfterDuplicate + 1);

  const lastSeq = seq;
  const lastSeat1View = structuredClone(latest[1]);
  await second.close();
  const disconnected = await first.next((message) => message.type === 'state');
  assert.equal(disconnected.seatIndex, 0);
  assert.equal(disconnected.seq, lastSeq);
  assert.deepEqual(disconnected.connected, [0]);
  assertHiddenState(disconnected, 0, tokens);

  const returning = await connect(handle.url);
  clients.push(returning);
  returning.send({ type: 'reconnect', roomCode: joined0.roomCode, token: joined1.token });
  const rejoined = await returning.next((message) => message.type === 'joined');
  assert.equal(rejoined.roomCode, joined0.roomCode);
  assert.equal(rejoined.seatIndex, 1);
  assert.equal(rejoined.token, joined1.token);
  const returningState = await returning.next((message) => message.type === 'state');
  const ownerState = await first.next((message) => message.type === 'state');
  assert.equal(returningState.seatIndex, 1);
  assert.equal(returningState.seq, lastSeq);
  assert.deepEqual(returningState.connected, [0, 1]);
  assert.deepEqual(returningState.view, lastSeat1View);
  assertHiddenState(returningState, 1, tokens);
  assert.equal(ownerState.seatIndex, 0);
  assert.equal(ownerState.seq, lastSeq);
  assert.deepEqual(ownerState.connected, [0, 1]);
  assertHiddenState(ownerState, 0, tokens);

  for (const client of clients) {
    await client.close();
  }
  await handle.close();
});
