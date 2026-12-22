'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./server.cjs');
const match = require('./match.cjs');
const { CONFIG, MAX_STEPS, chooseAction } = require('./full-match-strategy.cjs');

const MATCH_SEED = 1;

const FORBIDDEN_VIEW_KEYS = new Set([
  'seed', 'rngState', 'scenario', 'pendingDecision', 'pendingEffect',
  'deck', 'discard', 'preppedSpellFaceDown', 'log', 'history', 'state',
]);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createClient(url) {
  const ws = new WebSocket(url);
  const inbox = [];
  const all = [];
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
    all.push(message);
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

  function next(predicate = () => true, timeoutMs = 3000) {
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

  function waitClose(timeoutMs = 3000) {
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

  return { ws, opened, next, send, waitClose, close, pending, all };
}

async function connect(url) {
  const client = createClient(url);
  await client.opened;
  return client;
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

function collectStrings(value, out) {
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

function hiddenCardIds(state, seat) {
  const game = state.game;
  const ids = new Set();
  const addZone = (zone) => {
    if (!Array.isArray(zone)) return;
    for (const item of zone) {
      if (typeof item === 'string') ids.add(item);
    }
  };
  for (let index = 0; index < game.players.length; index += 1) {
    const player = game.players[index];
    if (index !== seat) addZone(player.hand);
    addZone(player.deck);
    addZone(player.discard);
    addZone(player.swapZone);
    addZone(player.specificDeck);
    addZone(player.playerCardsInPlay);
    for (const breach of player.breaches ?? []) {
      const spells = breach.prepSpells ?? [];
      const faceDown = breach.preppedSpellFaceDown ?? [];
      for (let spellIndex = 0; spellIndex < spells.length; spellIndex += 1) {
        if (faceDown[spellIndex] === true) ids.add(spells[spellIndex]);
      }
    }
  }
  addZone(game.nemesis?.deck);
  addZone(game.turnOrderDeck);
  addZone(game.turnOrderDiscard);
  return ids;
}

function assertHiddenState(message, seat, state, stats) {
  const view = message.view;
  const expected = match.project(state, seat);
  assert.deepEqual(view, expected, `seat ${seat} view must match authority projection at seq ${message.seq}`);

  assert.equal('state' in message, false);
  assert.equal('history' in message, false);
  assert.equal('token' in message, false);

  const visible = collectStrings(expected, new Set());
  const actual = collectStrings(view, new Set());
  for (const cardId of hiddenCardIds(state, seat)) {
    if (visible.has(cardId)) continue;
    assert.equal(
      actual.has(cardId),
      false,
      `seat ${seat} leaked hidden card ${cardId} at seq ${message.seq}`,
    );
    stats.hiddenCardsChecked += 1;
  }

  const seenKeys = new Set();
  walkKeys(view, (key) => seenKeys.add(key));
  for (const key of seenKeys) {
    assert.equal(FORBIDDEN_VIEW_KEYS.has(key), false, `view exposed forbidden key ${key}`);
  }

  const handOwners = view.players.filter((player) => 'hand' in player).map((player) => player.id);
  assert.deepEqual(handOwners, [state.seats[seat].playerId], 'only the receiving seat may see a hand');
  view.players.forEach((player, index) => {
    if (index === seat) {
      assert.deepEqual(player.hand, state.game.players[index].hand);
      return;
    }
    assert.equal(player.handCount, state.game.players[index].hand.length);
    if (state.game.players[index].hand.length > 0) {
      stats.opponentHandsHidden += 1;
      const serializedHand = JSON.stringify(state.game.players[index].hand);
      assert.equal(JSON.stringify(message).includes(`"hand":${serializedHand}`), false,
        'opponent hand array must not be serialized in the message');
    }
  });

  for (let index = 0; index < state.game.players.length; index += 1) {
    const breaches = state.game.players[index].breaches ?? [];
    for (let breachIndex = 0; breachIndex < breaches.length; breachIndex += 1) {
      const spells = breaches[breachIndex].prepSpells ?? [];
      const faceDown = breaches[breachIndex].preppedSpellFaceDown ?? [];
      const projected = view.players[index].breaches[breachIndex];
      if (!projected) continue;
      for (let spellIndex = 0; spellIndex < spells.length; spellIndex += 1) {
        const shown = projected.preppedSpells[spellIndex];
        if (faceDown[spellIndex] === true) {
          assert.equal(shown, 'unknown', 'face-down prepped spell must be hidden');
        } else {
          assert.equal(shown, spells[spellIndex]);
        }
      }
    }
  }
}

test('two websocket clients play the seeded full match to game over with consistent seq and hidden cards', async (t) => {
  const handle = await startServer({
    port: 0,
    ...match,
    createMatch: (config) => match.createMatch(config, MATCH_SEED),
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
  assert.ok(joined0.token.length >= 40);

  const second = await connect(handle.url);
  clients.push(second);
  second.send({ type: 'join', roomCode: joined0.roomCode });
  const joined1 = await second.next((message) => message.type === 'joined');
  const initial1 = await second.next((message) => message.type === 'state');
  const broadcast0 = await first.next((message) => message.type === 'state');
  assert.equal(joined1.roomCode, joined0.roomCode);
  assert.equal(joined1.seatIndex, 1);

  const roomCode = joined0.roomCode;
  const tokens = [joined0.token, joined1.token];
  assert.equal(initial0.roomCode, roomCode);
  assert.equal(initial1.roomCode, roomCode);
  assert.equal(broadcast0.roomCode, roomCode);
  assert.equal(initial0.seq, 0);
  assert.equal(initial1.seq, 0);
  assert.equal(broadcast0.seq, 0);
  assert.deepEqual(initial0.connected, [0]);
  assert.deepEqual(initial1.connected, [0, 1]);
  assert.deepEqual(broadcast0.connected, [0, 1]);

  let shadow = match.createMatch(CONFIG, MATCH_SEED);
  const stats = { hiddenCardsChecked: 0, opponentHandsHidden: 0 };
  assert.equal(initial0.seatIndex, 0);
  assert.equal(initial1.seatIndex, 1);
  assert.equal(broadcast0.seatIndex, 0);
  assertHiddenState(initial0, 0, shadow, stats);
  assertHiddenState(broadcast0, 0, shadow, stats);
  assertHiddenState(initial1, 1, shadow, stats);
  for (const [message, seat] of [[initial0, 0], [broadcast0, 0], [initial1, 1]]) {
    for (const token of tokens) {
      assert.equal(JSON.stringify(message).includes(token), false, 'seat token leaked in state message');
    }
  }

  let seq = 0;
  const latest = [broadcast0.view, initial1.view];
  let lastCommand = null;

  async function act(seat, action, requestId) {
    const sender = seat === 0 ? first : second;
    const receiver = seat === 0 ? second : first;
    const expectedSeq = seq;
    const command = JSON.parse(JSON.stringify(action));
    sender.send({ type: 'act', requestId, expectedSeq, command });

    const reply = await sender.next((message) => message.type === 'ack' || message.type === 'error');
    assert.equal(reply.type, 'ack', `action ${action.type} at ${requestId} rejected: ${JSON.stringify(reply)}`);
    assert.equal(reply.requestId, requestId);
    assert.equal(reply.seq, expectedSeq + 1);

    const nextShadow = match.apply(shadow, seat, command);
    const senderState = await sender.next((message) => message.type === 'state');
    const receiverState = await receiver.next((message) => message.type === 'state');
    for (const [message, messageSeat] of [[senderState, seat], [receiverState, 1 - seat]]) {
      assert.equal(message.type, 'state');
      assert.equal(message.roomCode, roomCode);
      assert.equal(message.seatIndex, messageSeat);
      assert.equal(message.seq, expectedSeq + 1, 'broadcast seq must match the acknowledged seq');
      assert.deepEqual(message.connected, [0, 1]);
      assertHiddenState(message, messageSeat, nextShadow, stats);
    }

    seq = expectedSeq + 1;
    shadow = nextShadow;
    lastCommand = command;
    latest[0] = senderState.seatIndex === 0 ? senderState.view : receiverState.view;
    latest[1] = senderState.seatIndex === 1 ? senderState.view : receiverState.view;
    assert.equal(latest[0].gameOver, latest[1].gameOver, 'gameOver must stay synchronized');
  }

  let steps = 0;
  while (steps < MAX_STEPS && !latest[0].gameOver) {
    const choice = chooseAction(latest);
    assert.ok(choice, `no legal action available at seq ${seq}`);
    await act(choice.seat, choice.action, `act-${steps}`);
    steps += 1;
  }

  assert.equal(latest[0].gameOver, true, 'seeded match should reach game over');
  assert.equal(latest[1].gameOver, true, 'both seats must see game over');
  assert.equal(shadow.game.gameOver, true);
  assert.ok(['players', 'nemesis'].includes(shadow.game.winner));
  for (const view of latest) assert.equal(view.winner, shadow.game.winner);
  assert.ok(steps < MAX_STEPS, `game ended within ${MAX_STEPS} steps (${steps})`);
  assert.ok(steps > 100, `full match should be long (${steps} steps)`);
  assert.deepEqual(latest[0].actions, [], 'game over must clear actions for seat 0');
  assert.deepEqual(latest[1].actions, [], 'game over must clear actions for seat 1');
  assert.equal(latest[0].currentPhase, latest[1].currentPhase);
  assert.equal(latest[0].currentTurn, latest[1].currentTurn);
  assert.equal(latest[0].graveholdHp, latest[1].graveholdHp);
  assert.equal(stats.hiddenCardsChecked > 0, true, 'hidden cards should be checked');
  assert.equal(stats.opponentHandsHidden > 0, true, 'opponent hands should be hidden during the match');

  const probeClient = first;
  probeClient.send({
    type: 'act',
    requestId: 'post-game-1',
    expectedSeq: seq,
    command: lastCommand,
  });
  const probeReply = await probeClient.next((message) => message.type === 'ack' || message.type === 'error');
  assert.equal(probeReply.type, 'error', 'actions must be rejected after game over');
  assert.equal(probeReply.code, 'ILLEGAL_ACTION');
  await delay(60);
  assert.equal(first.pending().some((message) => message.type === 'state'), false);
  assert.equal(second.pending().some((message) => message.type === 'state'), false);

  const expectedSeqs = Array.from({ length: seq }, (_, index) => index + 1);
  const firstStates = first.all.filter((message) => message.type === 'state');
  const secondStates = second.all.filter((message) => message.type === 'state');
  assert.deepEqual(firstStates.map((message) => message.seq), [0, 0, ...expectedSeqs]);
  assert.deepEqual(secondStates.map((message) => message.seq), [0, ...expectedSeqs]);
  assert.deepEqual(
    firstStates.slice(1).map((message) => message.seq),
    secondStates.map((message) => message.seq),
    'both seats must receive the same broadcast seq sequence',
  );
  for (const message of [...firstStates, ...secondStates]) {
    assert.equal(message.roomCode, roomCode);
    assert.equal(typeof message.seq, 'number');
    for (const token of tokens) {
      assert.equal(JSON.stringify(message).includes(token), false, 'seat token leaked in state message');
    }
  }
  assert.deepEqual(firstStates[0].connected, [0]);
  for (const message of [...firstStates.slice(1), ...secondStates]) {
    assert.deepEqual(message.connected, [0, 1]);
  }

  const acks = [...first.all, ...second.all]
    .filter((message) => message.type === 'ack')
    .map((message) => message.seq)
    .sort((a, b) => a - b);
  assert.deepEqual(acks, expectedSeqs, 'every acknowledged seq must be unique and sequential');
  assert.equal(firstStates.length + secondStates.length, 3 + seq * 2);
});
