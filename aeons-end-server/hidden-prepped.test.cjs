'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const match = require('./match.cjs');
const { actionsFor } = require('./authority.cjs');
const { startServer } = require('./server.cjs');

const SECRET_SPELL = 'immolate';
const SECRET_NAME = 'Immolate';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function expectCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, code, error.message);
    return true;
  });
}

function selectPreppedSpellState() {
  let state = match.createMatch({
    mages: ['inco', 'jian'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 7);
  const [inco, jian] = state.game.players;
  state.game.currentTurn = inco.id;
  state.game.currentPhase = 'main';
  state.game.pendingDecision = null;
  state.game.pendingEffect = null;
  inco.breaches[0].prepSpells = ['wave9_spark'];
  inco.breaches[0].preppedSpellFaceDown = [false];
  jian.breaches[0].prepSpells = [SECRET_SPELL];
  jian.breaches[0].preppedSpellFaceDown = [true];
  inco.charge = inco.chargeThreshold;
  const ability = actionsFor(state, 0).find((action) => action.type === 'ability');
  assert.ok(ability);
  state = match.apply(state, 0, ability);
  assert.equal(state.game.pendingDecision?.kind, 'select_prepped_spell');
  return state;
}

function selectPreppedSpellsState() {
  let state = match.createMatch({
    mages: ['inco', 'jian'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 7);
  const [inco, jian] = state.game.players;
  state.game.currentTurn = inco.id;
  state.game.currentPhase = 'casting';
  state.game.pendingDecision = null;
  state.game.pendingEffect = null;
  inco.breaches[0].prepSpells = ['arcing_firethorn'];
  inco.breaches[0].preppedSpellFaceDown = [false];
  inco.breaches[1].prepSpells = ['wave9_spark'];
  inco.breaches[1].preppedSpellFaceDown = [false];
  jian.breaches[0].prepSpells = [SECRET_SPELL];
  jian.breaches[0].preppedSpellFaceDown = [true];
  const cast = actionsFor(state, 0).find((action) => action.type === 'cast');
  assert.ok(cast);
  state = match.apply(state, 0, cast);
  assert.equal(state.game.pendingDecision?.kind, 'select_prepped_spells');
  return state;
}

function assertNoSecret(view, label) {
  const text = JSON.stringify(view);
  assert.equal(text.includes(SECRET_SPELL), false, `${label} leaked secret card id`);
  assert.equal(text.includes(SECRET_NAME), false, `${label} leaked secret card name`);
}

test('select_prepped_spell masks face-down prepped spells while keeping legal choices executable', () => {
  const state = selectPreppedSpellState();
  const decision = state.game.pendingDecision;
  const ownerView = match.project(state, 0);
  const otherView = match.project(state, 1);

  assertNoSecret(ownerView, 'owner projection');
  assertNoSecret(otherView, 'other seat projection');
  assert.deepEqual(otherView.actions, []);
  assert.equal('choice' in otherView, false);

  const decides = ownerView.actions.filter((action) => action.type === 'decide');
  assert.equal(decides.length, 2);
  const visible = decides.find((action) => action.args[1].choice.playerId === 'wave9_INCO');
  const hidden = decides.find((action) => action.args[1].choice.playerId === 'wave1_JIAN');
  assert.ok(visible && hidden);
  assert.deepEqual(visible.args[1].choice, {
    playerId: 'wave9_INCO',
    breachIndex: 1,
    spellIndex: 0,
    cardId: 'wave9_spark',
    cardName: 'Spark',
  });
  assert.deepEqual(hidden.args[1].choice, {
    playerId: 'wave1_JIAN',
    breachIndex: 1,
    spellIndex: 0,
    cardId: 'unknown',
  });
  assert.equal(ownerView.choice.kind, 'select_prepped_spell');
  assert.equal('candidates' in ownerView.choice, false);

  expectCode(() => match.apply(state, 1, clone(hidden)), 'ILLEGAL_ACTION');

  const hpBefore = state.game.nemesis.hp;
  const resolved = match.apply(state, 0, clone(hidden));
  assert.equal(resolved.game.players[1].breaches[0].prepSpells.length, 0,
    'the hidden prepped spell must actually be cast');
  assert.equal(resolved.game.nemesis.hp, hpBefore - 2,
    'a face-down cast still resolves through the engine');
  assert.notEqual(resolved.game.pendingDecision?.kind, 'select_prepped_spell');
  const step = resolved.history.steps.at(-1).command;
  assert.equal(step.args[1].choice.cardId, SECRET_SPELL,
    'the engine receives the real candidate resolved from the slot');

  for (const cardId of [SECRET_SPELL, 'wrong_guess']) {
    const forged = clone(hidden);
    forged.args[1].choice = {
      playerId: 'wave1_JIAN',
      breachIndex: 1,
      spellIndex: 0,
      cardId,
      cardName: cardId === SECRET_SPELL ? SECRET_NAME : 'Wrong Guess',
      extra: 'ignored',
    };
    const fromForged = match.apply(clone(state), 0, forged);
    assert.deepEqual(fromForged.game, resolved.game,
      'submitted card identity must not change the result or probe the hidden card');
  }

  const forgedSlot = clone(hidden);
  forgedSlot.args[1].choice.breachIndex = 99;
  expectCode(() => match.apply(state, 0, forgedSlot), 'ILLEGAL_ACTION');
});

test('select_prepped_spells masks face-down choices, allows skip and ignores forged identity', () => {
  const state = selectPreppedSpellsState();
  const ownerView = match.project(state, 0);
  assertNoSecret(ownerView, 'owner projection');
  assert.deepEqual(actionsFor(state, 1), []);
  assert.equal('choice' in match.project(state, 1), false);

  const decides = ownerView.actions.filter((action) => action.type === 'decide');
  assert.equal(decides.length, 3);
  const skip = decides.find((action) => action.args[1].choices.length === 0);
  const visible = decides.find((action) => action.args[1].choices.length === 1 &&
    action.args[1].choices[0].playerId === 'wave9_INCO');
  const hidden = decides.find((action) => action.args[1].choices.length === 1 &&
    action.args[1].choices[0].playerId === 'wave1_JIAN');
  assert.ok(skip && visible && hidden);
  assert.deepEqual(hidden.args[1].choices, [{
    playerId: 'wave1_JIAN',
    breachIndex: 1,
    spellIndex: 0,
    cardId: 'unknown',
  }]);
  assert.equal(visible.args[1].choices[0].cardId, 'wave9_spark');

  const hpBefore = state.game.nemesis.hp;
  const resolved = match.apply(state, 0, clone(hidden));
  assert.equal(resolved.game.pendingDecision, null);
  assert.equal(resolved.game.players[1].breaches[0].prepSpells.length, 0);
  assert.ok(resolved.game.nemesis.hp < hpBefore);
  assert.equal(resolved.history.steps.at(-1).command.args[1].choices[0].cardId, SECRET_SPELL);

  const forged = clone(hidden);
  forged.args[1].choices[0] = {
    playerId: 'wave1_JIAN',
    breachIndex: 1,
    spellIndex: 0,
    cardId: 'spark',
    cardName: 'Spark',
    extra: 'ignored',
  };
  assert.deepEqual(match.apply(clone(state), 0, forged).game, resolved.game);

  const forgedSlot = clone(hidden);
  forgedSlot.args[1].choices[0].spellIndex = 7;
  expectCode(() => match.apply(state, 0, forgedSlot), 'ILLEGAL_ACTION');

  const skipped = match.apply(clone(state), 0, clone(skip));
  assert.equal(skipped.game.pendingDecision, null);
  assert.equal(skipped.game.players[1].breaches[0].prepSpells[0], SECRET_SPELL,
    'skipping must leave the hidden spell in place');
  assert.equal(skipped.game.nemesis.hp, hpBefore);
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

test('hidden prepped spell identity never reaches WebSocket state payloads', async (t) => {
  const prepared = selectPreppedSpellState();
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
      config: { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' },
    });
    const joined = await first.next((message) => message.type === 'joined');
    second.send({ type: 'join', roomCode: joined.roomCode });
    await second.next((message) => message.type === 'joined');
    const readyFirst = await first.next((message) =>
      message.type === 'state' && message.seq === 0 && message.connected?.length === 2);
    const readySecond = await second.next((message) =>
      message.type === 'state' && message.seq === 0 && message.connected?.length === 2);

    for (const message of [readyFirst, readySecond]) {
      const text = JSON.stringify(message);
      assert.equal(text.includes(SECRET_SPELL), false, 'state payload leaked secret card id');
      assert.equal(text.includes(SECRET_NAME), false, 'state payload leaked secret card name');
    }
    assert.equal(readySecond.view.actions.some((action) => action.type === 'decide'), false);
    const hidden = readyFirst.view.actions.find((action) =>
      action.type === 'decide' &&
      action.args[1].choice &&
      action.args[1].choice.playerId === 'wave1_JIAN');
    assert.ok(hidden);
    assert.equal(hidden.args[1].choice.cardId, 'unknown');

    first.send({ type: 'act', requestId: 'n2-1', expectedSeq: 0, command: clone(hidden) });
    const ack = await first.next((message) => message.type === 'ack' && message.requestId === 'n2-1');
    assert.equal(ack.seq, 1);
    const nextFirst = await first.next((message) => message.type === 'state' && message.seq === 1);
    const nextSecond = await second.next((message) => message.type === 'state' && message.seq === 1);
    for (const message of [nextFirst, nextSecond]) {
      const text = JSON.stringify(message);
      assert.equal(text.includes(SECRET_SPELL), true, 'cast spell is now public in the owner discard');
      assert.equal(text.includes(SECRET_NAME), false, 'discard payload never adds card names');
      const discard = message.view.players.find((player) => player.id === 'wave1_JIAN').discard;
      assert.ok(discard.includes(SECRET_SPELL), 'the cast spell enters the shared discard pile');
    }
  } finally {
    first.ws.close();
    second.ws.close();
  }
});
