'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../aeons-end-engine/dist/data.js');
const roomContent = require('./room-content.cjs');
const match = require('./match.cjs');
const { startServer } = require('./server.cjs');

function connect(url) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.addEventListener('error', () => {});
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
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for message')), 2000);
      waiters.push({
        predicate,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message);
        },
      });
    });
  };
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('open failed')), { once: true });
  });
  return { ws, opened, next, send: (message) => ws.send(JSON.stringify(message)) };
}

test('room content derives hidden Season 9 scope from the existing box catalog without hiding Season 1 printings', () => {
  assert.deepEqual([...roomContent.HIDDEN_EXPANSION_IDS].sort(), ['beyond_the_breach', 'the_returned', 'the_surface']);
  assert.equal(roomContent.isHiddenExpansion('beyond_the_breach'), true);
  assert.equal(roomContent.isHiddenExpansion('aeons_end'), false);
  for (const mage of ['nook', 'indira', 'dezmodia', 'remnant', 'stake', 'wolf', 'inco', 'qu', 'tressa', 'yan_magda']) {
    assert.equal(roomContent.isHiddenMage(mage), true, `${mage} is hidden`);
    assert.equal(roomContent.isHiddenMage(mage) && data.MAGES[mage].wave === 9, true);
  }
  for (const mage of ['jian', 'brama', 'xaxos', 'adelheim', 'kadir', 'lash', 'mist', 'phaedraxa', 'nym', 'reeve', 'zhana', 'malastar']) {
    assert.equal(roomContent.isHiddenMage(mage), false, `${mage} stays visible`);
  }
  for (const nemesis of ['crooked_mask', 'oracle_of_filth', 'twice_dead_prophet', 'the_terror_in_brass', 'the_timeless']) {
    assert.equal(roomContent.isHiddenNemesis(nemesis), true, `${nemesis} is hidden`);
  }
  assert.equal(roomContent.isHiddenNemesis('crooked_mask_core'), false, 'Season 1 Crooked Mask stays visible');
  assert.equal(roomContent.isHiddenNemesis('rageborne'), false);
  assert.equal(roomContent.isHiddenMarketSet('wave9'), true);
  assert.equal(roomContent.isHiddenMarketSet('wave9_oracle_of_filth'), true);
  assert.equal(roomContent.isHiddenMarketSet('wave1'), false);

  const wave9Cards = new Set([
    ...Object.keys(data.WAVE9_INITIAL_CARDS),
    ...Object.keys(data.WAVE9_MARKET_CARDS),
    ...Object.keys(data.WAVE9_NEMESIS_CARDS),
    ...Object.keys(data.WAVE9_BASIC_NEMESIS_CARDS),
  ]);
  for (const cardId of wave9Cards) assert.equal(roomContent.isHiddenCard(cardId), true, `${cardId} hidden`);
  for (const cardId of Object.keys(data.WAVE1_INITIAL_CARDS)) {
    assert.equal(roomContent.isHiddenCard(cardId), false, `${cardId} visible`);
  }

  const pool = roomContent.visibleBasicNemesisPool();
  const wave9BasicIds = new Set(Object.values(data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER).flat());
  for (const tier of [1, 2, 3]) {
    assert.deepEqual(pool[tier], data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER[tier]);
    assert.equal(pool[tier].some((cardId) => wave9BasicIds.has(cardId)), false);
  }
});

test('server rejects old clients that explicitly request hidden Season 9 content over WebSocket', async (t) => {
  const handle = await startServer({ port: 0, ...match, createMatch: (config) => match.createMatch(config, 55) });
  t.after(() => handle.close());
  const client = connect(handle.url);
  await client.opened;
  t.after(() => client.ws.close());

  const rejected = [
    { mages: ['nook', 'indira'], nemesis: 'rageborne', difficulty: 'standard' },
    { mages: ['tressa', 'brama'], nemesis: 'rageborne', difficulty: 'standard' },
    { mages: ['jian', 'brama'], nemesis: 'crooked_mask', difficulty: 'standard' },
    { mages: ['jian', 'brama'], nemesis: 'oracle_of_filth', difficulty: 'standard' },
    { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['beyond_the_breach'] },
    { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['the_surface'] },
    { mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard', expansions: ['the_returned'] },
  ];
  for (const config of rejected) {
    client.send({ type: 'create', config });
    const reply = await client.next((message) => message.type === 'error');
    const expected = config.expansions
      ? 'INVALID_EXPANSIONS'
      : config.mages.includes('nook') || config.mages.includes('tressa')
        ? 'MAGES_NOT_ENABLED'
        : 'NEMESIS_NOT_ENABLED';
    assert.equal(reply.code, expected, JSON.stringify(config));
  }

  // Season 1 Crooked Mask (core) is a different printing and remains playable.
  const legacy = connect(handle.url);
  await legacy.opened;
  t.after(() => legacy.ws.close());
  legacy.send({
    type: 'create',
    config: { mages: ['jian', 'brama'], nemesis: 'crooked_mask_core', difficulty: 'standard' },
  });
  await legacy.next((message) => message.type === 'joined');
  const legacyState = await legacy.next((message) => message.type === 'state');
  assert.equal(legacyState.view.supply.length, 9);
  for (const pile of legacyState.view.supply) {
    assert.equal(data.ALL_MARKET_CARDS[pile.cardId]?.set.startsWith('wave1'), true);
  }

  const expanded = connect(handle.url);
  await expanded.opened;
  t.after(() => expanded.ws.close());
  expanded.send({
    type: 'create',
    config: {
      mages: ['jian', 'brama'],
      nemesis: 'crooked_mask_core',
      difficulty: 'standard',
      expansions: ['aeons_end'],
    },
  });
  await expanded.next((message) => message.type === 'joined');
  const expandedState = await expanded.next((message) => message.type === 'state');
  assert.equal(expandedState.view.nemesis.type, 'crooked_mask_core');
  assert.equal(expandedState.view.supply.length, 9);
  for (const pile of expandedState.view.supply) {
    assert.equal(data.ALL_MARKET_CARDS[pile.cardId]?.set, 'wave1');
  }
});

test('visible expanded rooms across seeds roll only visible market sets and Basic Nemesis cards', () => {
  const config = {
    mages: ['jian', 'brama'],
    nemesis: 'crooked_mask_core',
    difficulty: 'standard',
    expansions: ['aeons_end', 'the_depths', 'the_nameless'],
  };
  const allowedBasic = new Set(Object.values(data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER).flat());
  for (let seed = 1; seed <= 16; seed += 1) {
    const state = match.createMatch(config, seed);
    assert.deepEqual(state.game.scenario.basicNemesisPool, roomContent.visibleBasicNemesisPool());
    for (const pile of state.game.market.piles) {
      const card = data.ALL_MARKET_CARDS[pile.cardId];
      assert.ok(card, `market card ${pile.cardId} exists`);
      assert.equal(card.set.startsWith('wave1'), true, `seed ${seed} market ${pile.cardId} stays in visible sets`);
    }
    const basics = state.game.nemesis.deck.filter((cardId) => data.ALL_NEMESIS_CARDS[cardId] && cardId !== undefined);
    const wave9Basic = new Set(Object.values(data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER).flat());
    assert.equal(state.game.nemesis.deck.some((cardId) => wave9Basic.has(cardId)), false);
    assert.equal(state.game.scenario.includeTrinketDeck, false);
    assert.deepEqual(state.game.trinketDeck, []);
    assert.deepEqual(state.game.trinketDeckInstanceIds, []);
    const trinketIds = new Set(data.TRINKET_DECK_CARD_IDS);
    assert.equal(Object.values(state.game.cardInstanceStates || {}).some((entry) => trinketIds.has(entry.cardId)), false);
    assert.ok(basics.length > 0);
    assert.ok(allowedBasic.size > 0);
  }
  const legacy = match.createMatch({ mages: ['jian', 'brama'], nemesis: 'rageborne', difficulty: 'standard' }, 5);
  assert.equal(legacy.game.scenario.includeTrinketDeck, false);
  assert.deepEqual(legacy.game.trinketDeck, []);
  assert.deepEqual(legacy.game.trinketDeckInstanceIds, []);
  const hiddenInternal = match.createMatch({
    mages: ['nook', 'indira'], nemesis: 'crooked_mask', difficulty: 'standard',
    expansions: ['beyond_the_breach'],
  }, 5);
  assert.equal(hiddenInternal.game.trinketDeck.length, 13);
});
