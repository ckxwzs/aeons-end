'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../aeons-end-engine/dist/data.js');
const replay = require('../aeons-end-engine/dist/engine/replay.js');
const { createMatch, apply, actionsFor } = require('./authority.cjs');
const { chooseAction } = require('./full-match-strategy.cjs');
const { startServer } = require('./server.cjs');

function expectCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, code, error.message);
    return true;
  });
}

function marketSetsOf(state) {
  return state.game.market.piles.map(pile => data.ALL_MARKET_CARDS[pile.cardId].set);
}

function assertReplay(state) {
  const replayed = replay.replayTo(JSON.parse(JSON.stringify(state.history)));
  assert.deepEqual(JSON.parse(JSON.stringify(replayed)), JSON.parse(JSON.stringify(state.game)));
}

function basicPoolIds(pool) {
  return new Set([...pool[1], ...pool[2], ...pool[3]]);
}

function basicCardsOf(state) {
  const basicIds = new Set([
    ...data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[1],
    ...data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[2],
    ...data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[3],
    ...data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[1],
    ...data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[2],
    ...data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER[3],
  ]);
  return state.game.nemesis.deck.filter((cardId) => basicIds.has(cardId));
}

function copyPool(pool) {
  return { 1: [...pool[1]], 2: [...pool[2]], 3: [...pool[3]] };
}

test('legacy createMatch keeps the original shape, default market and replay compatibility', () => {
  const legacy = createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 123);
  assert.equal(legacy.expansions, undefined);
  assert.deepEqual(legacy.game.scenario.basicNemesisPool, copyPool(data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER));
  assert.deepEqual(legacy.history.scenario.basicNemesisPool, copyPool(data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER));
  const allowedBasics = basicPoolIds(data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER);
  const legacyBasics = basicCardsOf(legacy);
  assert.ok(legacyBasics.length > 0);
  assert.ok(legacyBasics.every(cardId => allowedBasics.has(cardId)));
  assert.deepEqual(legacy.game.market.piles.map(pile => pile.cardId), data.DEFAULT_MARKET_SLOTS);
  assertReplay(legacy);

  const expanded = createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'rageborne',
    difficulty: 'standard',
    expansions: ['aeons_end'],
  }, 123);
  assert.deepEqual(expanded.expansions, ['aeons_end']);
  assert.deepEqual(marketSetsOf(expanded), Array(9).fill('wave1'));
  assertReplay(expanded);
  assert.deepEqual(expanded, createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'rageborne',
    difficulty: 'standard',
    expansions: ['aeons_end'],
  }, 123));
});

test('expanded createMatch validates the box whitelist for mages, nemeses and the market', () => {
  const base = { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' };
  expectCode(() => createMatch({ ...base, expansions: [] }, 1), 'INVALID_EXPANSIONS');
  expectCode(() => createMatch({ ...base, expansions: 'aeons_end' }, 1), 'INVALID_EXPANSIONS');
  expectCode(() => createMatch({ ...base, expansions: ['unknown_box'] }, 1), 'INVALID_EXPANSIONS');
  expectCode(() => createMatch({ ...base, expansions: ['aeons_end', 'aeons_end'] }, 1), 'INVALID_EXPANSIONS');

  expectCode(() => createMatch({
    mages: ['jian'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
  }, 1), 'INVALID_MAGES');
  expectCode(() => createMatch({
    mages: ['jian', 'jian'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
  }, 1), 'INVALID_MAGES');
  expectCode(() => createMatch({
    mages: ['jian', 'brama', 'nook'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
  }, 1), 'MAGES_NOT_ENABLED');
  expectCode(() => createMatch({
    mages: ['jian', 'brama'], nemesis: 'oracle_of_filth', difficulty: 'standard', expansions: ['aeons_end'],
  }, 1), 'NEMESIS_NOT_ENABLED');
  expectCode(() => createMatch({
    mages: ['jian', 'brama'], nemesis: 'nope', difficulty: 'standard', expansions: ['aeons_end'],
  }, 1), 'INVALID_NEMESIS');
  expectCode(() => createMatch({
    mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'hard', expansions: ['aeons_end'],
  }, 1), 'INVALID_DIFFICULTY');
  expectCode(() => createMatch({
    mages: ['nym', 'reeve'], nemesis: 'horde_crone', difficulty: 'standard', expansions: ['the_depths'],
  }, 1), 'MARKET_UNFILLABLE');
  expectCode(() => createMatch({
    mages: ['inco', 'qu'], nemesis: 'the_timeless', difficulty: 'standard', expansions: ['the_surface'],
  }, 1), 'MARKET_UNFILLABLE');

  const mixed = createMatch({
    mages: ['nym', 'reeve', 'zhana', 'malastar'],
    nemesis: 'wayward_one',
    difficulty: 'increased',
    expansions: ['the_depths', 'the_nameless', 'aeons_end'],
  }, 9);
  assert.equal(mixed.seatCount, 4);
  assert.ok(marketSetsOf(mixed).every(set => ['wave1', 'wave1_depths', 'wave1_nameless'].includes(set)));
  assertReplay(mixed);
});

test('visible base box uses the Season 1 Crooked Mask printing while hidden boxes stay registered', () => {
  expectCode(() => createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'crooked_mask',
    difficulty: 'standard',
    expansions: ['aeons_end'],
  }, 1), 'NEMESIS_NOT_ENABLED');

  const base = createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'crooked_mask_core',
    difficulty: 'standard',
    expansions: ['aeons_end'],
  }, 5);
  assert.equal(base.nemesis, 'crooked_mask_core');
  assert.equal(base.game.nemesis.definitionId, 'crooked_mask_core');
  assert.equal(base.expansions.includes('aeons_end'), true);
  const basePool = copyPool(data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER);
  assert.deepEqual(base.game.scenario.basicNemesisPool, basePool);
  const baseAllowed = basicPoolIds(basePool);
  const baseBasics = basicCardsOf(base);
  assert.ok(baseBasics.length > 0);
  assert.ok(baseBasics.every((cardId) => baseAllowed.has(cardId)));
  assertReplay(base);

  const hiddenBox = createMatch({
    mages: ['nook', 'indira'],
    nemesis: 'crooked_mask',
    difficulty: 'standard',
    expansions: ['beyond_the_breach'],
  }, 5);
  assert.equal(hiddenBox.nemesis, 'crooked_mask');
  assert.equal(hiddenBox.game.nemesis.definitionId, 'crooked_mask');
  const hiddenPool = copyPool(data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER);
  assert.deepEqual(hiddenBox.game.scenario.basicNemesisPool, hiddenPool);
  const hiddenBasics = basicCardsOf(hiddenBox);
  const hiddenAllowed = basicPoolIds(hiddenPool);
  assert.ok(hiddenBasics.length > 0);
  assert.ok(hiddenBasics.every((cardId) => hiddenAllowed.has(cardId)));
  assertReplay(hiddenBox);
});

test('market rolls only draw from enabled boxes across seeds', () => {
  for (let seed = 1; seed <= 16; seed += 1) {
    const baseOnly = createMatch({
      mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'],
    }, seed);
    assert.ok(marketSetsOf(baseOnly).every(set => set === 'wave1'));
    assertReplay(baseOnly);

    const btbOnly = createMatch({
      mages: ['nook', 'indira'], nemesis: 'crooked_mask', difficulty: 'standard', expansions: ['beyond_the_breach'],
    }, seed);
    assert.ok(marketSetsOf(btbOnly).every(set => set === 'wave9'));
    assertReplay(btbOnly);
  }
});

test('expanded rooms derive the Basic Nemesis pool from enabled main boxes for 2 to 4 players', () => {
  const cases = [
    {
      label: 'wave1',
      expansions: ['aeons_end'],
      nemesis: 'rageborne',
      pool: data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER,
      forbidden: data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER,
      mageLists: [
        ['jian', 'brama'],
        ['jian', 'brama', 'xaxos'],
        ['jian', 'brama', 'xaxos', 'adelheim'],
      ],
    },
    {
      label: 'wave9',
      expansions: ['beyond_the_breach'],
      nemesis: 'oracle_of_filth',
      pool: data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER,
      forbidden: data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER,
      mageLists: [
        ['nook', 'indira'],
        ['nook', 'indira', 'dezmodia'],
        ['nook', 'indira', 'dezmodia', 'remnant'],
      ],
    },
    {
      label: 'mixed',
      expansions: ['aeons_end', 'beyond_the_breach'],
      nemesis: 'crooked_mask',
      pool: data.BASIC_NEMESIS_CARDS_BY_TIER,
      forbidden: null,
      mageLists: [
        ['jian', 'nook'],
        ['jian', 'xaxos', 'nook'],
        ['jian', 'brama', 'nook', 'indira'],
      ],
    },
  ];
  for (const entry of cases) {
    for (const mages of entry.mageLists) {
      const seed = 100 + entry.expansions.length * 10 + mages.length;
      const config = {
        mages,
        nemesis: entry.nemesis,
        difficulty: 'standard',
        expansions: entry.expansions,
      };
      const state = createMatch(config, seed);
      const expectedPool = copyPool(entry.pool);
      assert.deepEqual(state.game.scenario.basicNemesisPool, expectedPool, `${entry.label} serializes the pool in the game scenario`);
      assert.deepEqual(state.history.scenario.basicNemesisPool, expectedPool, `${entry.label} serializes the pool in the replay scenario`);
      const allowed = basicPoolIds(entry.pool);
      const basics = basicCardsOf(state);
      assert.ok(basics.length > 0, `${entry.label} still includes Basic Nemesis cards`);
      assert.ok(basics.every((cardId) => allowed.has(cardId)), `${entry.label} stays inside its Basic Nemesis pool`);
      if (entry.forbidden) {
        const forbidden = basicPoolIds(entry.forbidden);
        assert.ok(basics.every((cardId) => !forbidden.has(cardId)), `${entry.label} excludes disabled box Basic Nemesis cards`);
      }
      if (entry.label === 'mixed') {
        const legacy = createMatch({ mages, nemesis: entry.nemesis, difficulty: 'standard' }, seed);
        assert.equal(legacy.game.scenario.basicNemesisPool, undefined);
        assert.deepEqual(state.game.nemesis.deck, legacy.game.nemesis.deck, 'Both main boxes keep the original mixed pool seed order');
      }
      assert.deepEqual(createMatch(config, seed), state, `${entry.label} ${mages.length}-player matches are deterministic`);
      assertReplay(state);
    }
  }
});

test('expanded rooms replay complete seeded matches for 2 to 4 players', () => {
  const cases = [
    {
      seed: 123,
      config: { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['aeons_end'] },
    },
    {
      seed: 124,
      config: { mages: ['nook', 'indira', 'dezmodia'], nemesis: 'twice_dead_prophet', difficulty: 'standard', expansions: ['beyond_the_breach'] },
    },
    {
      seed: 125,
      config: {
        mages: ['jian', 'brama', 'nook', 'indira'],
        nemesis: 'crooked_mask',
        difficulty: 'standard',
        expansions: ['aeons_end', 'beyond_the_breach'],
      },
    },
  ];
  for (const { config, seed } of cases) {
    let state = createMatch(config, seed);
    let steps = 0;
    while (steps < 500 && !state.game.gameOver) {
      const views = state.seats.map((_, seat) => ({ actions: actionsFor(state, seat) }));
      const choice = chooseAction(views);
      assert.ok(choice, `expanded ${config.mages.length}-player match has a legal action at step ${steps}`);
      state = apply(state, choice.seat, JSON.parse(JSON.stringify(choice.action)));
      steps += 1;
    }
    assert.equal(state.game.gameOver, true, `expanded ${config.mages.length}-player match reaches game over`);
    assert.ok(steps > 20, `expanded ${config.mages.length}-player match is nontrivial (${steps} steps)`);
    assertReplay(state);
  }
});

test('server validates the new expansion field without breaking legacy create clients', async (t) => {
  const calls = [];
  const engine = {
    createMatch: (config) => {
      calls.push(config);
      return { count: 0, log: [], config };
    },
    apply: (state) => state,
    project: (state) => ({ count: state.count, log: state.log, config: state.config }),
  };
  const handle = await startServer({ port: 0, ...engine });
  t.after(() => handle.close());

  const connect = async () => {
    const ws = new WebSocket(handle.url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('open failed')), { once: true });
    });
    const inbox = [];
    const waiters = [];
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      const index = waiters.findIndex((waiter) => waiter.predicate(message));
      if (index !== -1) {
        const [waiter] = waiters.splice(index, 1);
        waiter.resolve(message);
      } else inbox.push(message);
    });
    const next = (predicate) => {
      const index = inbox.findIndex(predicate);
      if (index !== -1) return Promise.resolve(inbox.splice(index, 1)[0]);
      return new Promise((resolve) => waiters.push({ predicate, resolve }));
    };
    return { ws, next, send: (message) => ws.send(JSON.stringify(message)) };
  };

  const legacy = await connect();
  t.after(() => legacy.ws.close());
  legacy.send({
    type: 'create',
    config: { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' },
  });
  await legacy.next((message) => message.type === 'joined');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' });
  assert.equal('expansions' in calls[0], false);

  const expanded = await connect();
  t.after(() => expanded.ws.close());
  expanded.send({
    type: 'create',
    config: {
      mages: ['jian', 'brama'],
      nemesis: 'crooked_mask_core',
      difficulty: 'increased',
      expansions: ['aeons_end'],
    },
  });
  await expanded.next((message) => message.type === 'joined');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], {
    mages: ['jian', 'brama'],
    nemesis: 'crooked_mask_core',
    difficulty: 'increased',
    expansions: ['aeons_end'],
  });

  const invalidCases = [
    { ...{ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, expansions: [] },
    { ...{ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, expansions: 'aeons_end' },
    { ...{ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, expansions: [''] },
    { ...{ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, expansions: ['beyond_the_breach'] },
    { ...{ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, expansions: ['the_surface'] },
    { ...{ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, expansions: ['the_returned'] },
    { ...{ mages: ['nook', 'indira'], nemesis: 'rageborne', difficulty: 'standard' } },
    { ...{ mages: ['jian', 'brama'], nemesis: 'oracle_of_filth', difficulty: 'standard' } },
  ];
  const bad = await connect();
  t.after(() => bad.ws.close());
  for (const config of invalidCases.slice(0, 6)) {
    bad.send({ type: 'create', config });
    assert.deepEqual(await bad.next((message) => message.type === 'error'), {
      type: 'error',
      code: 'INVALID_EXPANSIONS',
    });
  }
  bad.send({ type: 'create', config: invalidCases[6] });
  assert.deepEqual(await bad.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'MAGES_NOT_ENABLED',
  });
  bad.send({ type: 'create', config: invalidCases[7] });
  assert.deepEqual(await bad.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'NEMESIS_NOT_ENABLED',
  });
  bad.send({
    type: 'create',
    config: {
      mages: ['jian', 'brama'],
      nemesis: 'rageborne',
      difficulty: 'standard',
      basicNemesisPool: { 1: ['agony_field'], 2: [], 3: [] },
    },
  });
  assert.deepEqual(await bad.next((message) => message.type === 'error'), {
    type: 'error',
    code: 'INVALID_CONFIG',
  });
  assert.equal(calls.length, 2);
});
