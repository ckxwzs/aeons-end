'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { projectBoard } = require('./projection.cjs');
const engine = require('../aeons-end-engine/dist/engine.js');
const data = require('../aeons-end-engine/dist/data.js');

function makeGame(mageTypes = ['lash', 'mist']) {
  const scenario = data.createMultiPlayerScenario(mageTypes, 'rageborne', 'standard', 12345);
  return engine.createGame(scenario);
}

function clone(value) {
  return structuredClone(value);
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

function walkKeys(value, visit) {
  if (Array.isArray(value)) {
    for (const item of value) walkKeys(item, visit);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    visit(key);
  }
  for (const item of Object.values(value)) walkKeys(item, visit);
}

test('projects the documented whitelist for every seat', () => {
  const game = makeGame(['lash', 'mist']);
  for (let seat = 0; seat < game.players.length; seat += 1) {
    const view = projectBoard(game, seat);
    assert.deepEqual(Object.keys(view).sort(), [
      'currentPhase', 'currentTurn', 'gameOver', 'graveholdHp', 'graveholdMaxHp',
      'nemesis', 'players', 'supply', 'winner',
    ]);
    assert.equal(view.currentTurn, game.currentTurn);
    assert.equal(view.currentPhase, game.currentPhase);
    assert.equal(view.gameOver, game.gameOver);
    assert.equal(view.graveholdHp, game.gravehold.hp);
    assert.equal(view.graveholdMaxHp, game.gravehold.maxHp);

    assert.deepEqual(Object.keys(view.nemesis).sort(), [
      'counters', 'deckCount', 'difficulty', 'hp', 'maxHp', 'playArea', 'specificDeckCount', 'type',
    ]);
    assert.deepEqual(view.nemesis.counters, { fury: game.nemesis.counters.fury });
    assert.equal(view.nemesis.specificDeckCount, game.nemesis.strikeDeck.length);
    assert.equal(view.nemesis.type, game.nemesis.type);
    assert.equal(view.nemesis.hp, game.nemesis.hp);
    assert.equal(view.nemesis.maxHp, game.nemesis.maxHp);
    assert.equal(view.nemesis.difficulty, game.nemesis.difficulty);
    assert.equal(view.nemesis.deckCount, game.nemesis.deck.length);
    assert.equal(view.players.length, game.players.length);
    assert.equal(view.supply.length, game.market.piles.length);
    assert.deepEqual(view.supply, game.market.piles.map((pile) => ({
      cardId: pile.cardId,
      remaining: pile.remaining,
    })));

    for (let index = 0; index < game.players.length; index += 1) {
      const original = game.players[index];
      const projected = view.players[index];
      const expectedKeys = [
        'aether', 'breaches', 'chargeThreshold', 'charges', 'deckCount', 'discard',
        'discardCount', 'exhausted', 'hand', 'hp', 'id', 'inPlay', 'mageType', 'maxHp',
        'playedThisTurn', 'handCount',
      ].sort();
      assert.deepEqual(Object.keys(projected).sort(), expectedKeys);
      assert.deepEqual(projected.hand, original.hand);
      assert.deepEqual(projected.discard, original.discard);
      assert.equal(projected.id, original.id);
      assert.equal(projected.mageType, original.mageType);
      assert.equal(projected.hp, original.hp);
      assert.equal(projected.charges, original.charge);
      assert.equal(projected.maxHp, original.maxHp);
      assert.equal(projected.chargeThreshold, original.chargeThreshold);
      assert.equal(projected.exhausted, original.exhausted);
      assert.deepEqual(projected.inPlay, original.playerCardsInPlay);
      assert.equal(projected.handCount, original.hand.length);
      assert.equal(projected.deckCount, original.deck.length);
      assert.equal(projected.discardCount, original.discard.length);
      assert.deepEqual(projected.playedThisTurn, original.playedThisTurn);
      assert.equal(projected.breaches.length, original.breaches.length);
    }
  }
});

test('each seat receives all shared hands and ordered discards', () => {
  const game = makeGame(['lash', 'mist']);
  game.players[0].discard = ['crystal', 'spark'];
  game.players[1].discard = ['jade', 'immolate'];
  const seat0 = projectBoard(game, 0);
  const seat1 = projectBoard(game, 1);
  for (const [seat, view] of [[0, seat0], [1, seat1]]) {
    for (let index = 0; index < game.players.length; index += 1) {
      assert.deepEqual(view.players[index].hand, game.players[index].hand, `seat ${seat} hand ${index}`);
      assert.deepEqual(view.players[index].discard, game.players[index].discard, `seat ${seat} discard ${index}`);
    }
  }
  assert.deepEqual(seat0.players[0].discard, ['crystal', 'spark']);
  assert.deepEqual(seat1.players[1].discard, ['jade', 'immolate']);
  assert.equal(JSON.stringify(seat0).includes(game.players[1].hand[0]), true);
});

test('computes aether, charges, breach status and play area entity fields', () => {
  const game = makeGame(['lash', 'mist']);
  const player = game.players[0];
  player.charge = 3;
  player.bonusAether = 5;
  player.regularAetherSpent = 2;
  player.conditionalAetherEarned = { gem: 3 };
  player.condAetherSpent = { gem: 1 };
  player.aetherTokens = 2;
  player.discard = ['crystal', 'spark'];
  player.playedThisTurn = ['crystal'];
  player.breaches[0].opened = true;
  player.breaches[0].prepSpells = ['spark'];
  player.breaches[1].focusCount = 1;
  player.breaches[1].focusDirection = 'south';
  player.playerCardsInPlay = ['crystal'];
  player.breaches[0].preppedSpellFaceDown = [false];
  player.breaches[0].focusedThisTurn = true;
  player.breaches[1].opened = false;
  player.breaches[1].prepSpells = [];
  player.breaches[1].preppedSpellFaceDown = [];

  game.nemesis.playArea = [{
    cardId: 'minion_x',
    cardType: 'minion',
    placedAt: 1,
    lifeTokens: 4,
    powerTokens: 2,
    instanceId: 'SECRET_INSTANCE',
  }, {
    cardId: 'minion_y',
    cardType: 'minion',
    placedAt: 2,
  }];

  const view = projectBoard(game, 0);
  const projected = view.players[0];
  assert.equal(projected.charges, 3);
  assert.equal(projected.aether, 7);
  assert.equal(projected.discardCount, 2);
  assert.deepEqual(projected.playedThisTurn, ['crystal']);
  assert.deepEqual(projected.breaches[0], {
    index: 1, status: 'open', preppedSpells: ['spark'],
    focusCount: 0, focusToOpen: 0, present: true, focusDirection: 'north',
  });
  assert.deepEqual(projected.breaches[1], {
    index: 2, status: 'closed', preppedSpells: [],
    focusCount: 1, focusToOpen: 2, present: true, focusDirection: 'south',
  });
  assert.deepEqual(projected.inPlay, ['crystal']);
  assert.deepEqual(view.nemesis.playArea, [
    { cardId: 'minion_x', position: 1, lifeTokens: 4, powerTokens: 2 },
    { cardId: 'minion_y', position: 2, lifeTokens: 0, powerTokens: 0 },
  ]);
  for (const card of view.nemesis.playArea) {
    assert.deepEqual(Object.keys(card).sort(), ['cardId', 'lifeTokens', 'position', 'powerTokens']);
  }
});

test('does not leak hidden markers, decks, decisions or face-down cards', () => {
  const game = clone(makeGame(['lash', 'mist']));
  const markers = [
    'SECRET_HISTORY', 'SECRET_LOG', 'SECRET_OWN_DECK',
    'SECRET_OTHER_DECK', 'SECRET_NEMESIS_DECK',
    'SECRET_PENDING_DECISION', 'SECRET_PENDING_EFFECT', 'SECRET_FACEDOWN',
    'SECRET_SCENARIO', 'SECRET_INSTANCE',
  ];
  game.log = ['SECRET_LOG'];
  game.history = [{ action: 'SECRET_HISTORY' }];
  game.players[0].deck.unshift('SECRET_OWN_DECK');
  game.players[1].hand[0] = 'SECRET_OTHER_HAND';
  game.players[1].deck.unshift('SECRET_OTHER_DECK');
  game.nemesis.deck.unshift('SECRET_NEMESIS_DECK');
  game.pendingDecision = { kind: 'select_card', cardId: 'SECRET_PENDING_DECISION' };
  game.pendingEffect = { effectId: 'SECRET_PENDING_EFFECT' };
  game.scenario.marker = 'SECRET_SCENARIO';
  game.cardInstanceStates = { 'SECRET_INSTANCE': { cardId: 'crystal', revealed: false } };
  game.players[0].breaches[0].prepSpells = ['SECRET_FACEDOWN', 'spark'];
  game.players[0].breaches[0].preppedSpellFaceDown = [true, false];

  for (let seat = 0; seat < game.players.length; seat += 1) {
    const view = projectBoard(game, seat);
    const text = JSON.stringify(view);
    for (const marker of markers) {
      assert.equal(text.includes(marker), false, `seat ${seat} leaked ${marker}`);
    }
    const seenKeys = new Set();
    walkKeys(view, (key) => seenKeys.add(key));
    for (const forbidden of [
      'seed', 'rngState', 'scenario', 'pendingDecision', 'pendingEffect',
      'deck', 'log', 'history', 'preppedSpellFaceDown',
      'instanceId', 'cardType', 'placedAt',
    ]) {
      assert.equal(seenKeys.has(forbidden), false, `forbidden key ${forbidden}`);
    }
  }

  const seat0 = projectBoard(game, 0);
  assert.equal(JSON.stringify(seat0).includes('SECRET_OTHER_HAND'), true);
  assert.deepEqual(seat0.players[1].hand, game.players[1].hand);
  assert.deepEqual(seat0.players[0].breaches[0], {
    index: 1,
    status: 'open',
    preppedSpells: ['unknown', 'spark'],
    focusCount: 0,
    focusToOpen: 0,
    present: true,
    focusDirection: 'north',
  });
  const seat1 = projectBoard(game, 1);
  assert.equal(seat1.players[1].hand.includes('SECRET_OTHER_HAND'), true);
  assert.equal(JSON.stringify(seat1).includes('SECRET_OTHER_HAND'), true);
  assert.deepEqual(seat1.players[0].hand, game.players[0].hand);
  assert.deepEqual(seat1.players[0].breaches[0], {
    index: 1,
    status: 'open',
    preppedSpells: ['unknown', 'spark'],
    focusCount: 0,
    focusToOpen: 0,
    present: true,
    focusDirection: 'north',
  });
});

test('result is plain JSON, has no references and does not mutate the game', () => {
  const base = makeGame(['lash', 'mist']);
  base.players[0].charge = 2;
  base.players[0].hand = [...base.players[0].hand];
  base.market.piles = base.market.piles.map((pile) => ({ ...pile }));
  base.nemesis.playArea = [{ cardId: 'minion_z', cardType: 'minion', placedAt: 1, lifeTokens: 1 }];
  const before = JSON.stringify(base);
  const game = deepFreeze(clone(base));

  const view = projectBoard(game, 0);
  const plain = JSON.parse(JSON.stringify(view));
  assert.deepEqual(plain, view);

  JSON.stringify(base);
  assert.equal(JSON.stringify(game), before);

  view.players[0].hand.push('MUTATED_HAND');
  view.players[0].discard.push('MUTATED_DISCARD');
  view.players[1].hand.push('MUTATED_OTHER_HAND');
  view.players[0].playedThisTurn.push('MUTATED_PLAYED');
  view.players[0].breaches[0].preppedSpells.push('MUTATED_SPELL');
  view.players[0].inPlay.push('MUTATED_IN_PLAY');
  view.nemesis.playArea[0].cardId = 'MUTATED_MINION';
  view.supply[0].remaining = -1;
  assert.equal(JSON.stringify(game), before);

  const again = projectBoard(base, 0);
  assert.equal(again.players[0].hand.includes('MUTATED_HAND'), false);
  assert.equal(again.players[0].discard.includes('MUTATED_DISCARD'), false);
  assert.equal(again.players[1].hand.includes('MUTATED_OTHER_HAND'), false);
  assert.equal(again.players[0].playedThisTurn.includes('MUTATED_PLAYED'), false);
  assert.equal(again.players[0].breaches[0].preppedSpells.includes('MUTATED_SPELL'), false);
  assert.equal(again.players[0].inPlay.includes('MUTATED_IN_PLAY'), false);
  assert.equal(again.nemesis.playArea[0].cardId, 'minion_z');
});

test('projects season one sub-board tokens, public piles, tags and dual-breach partners without instance ids', () => {
  const game = makeGame(['lash', 'mist']);
  game.nemesis.type = 'carapace_queen';
  game.nemesis.subBoardTokens = [
    { instanceId: 'SECRET_TOKEN_ONE', tokenId: 'husk', regionId: 'h1', lifeTokens: 1, maxLifeTokens: 1 },
    { instanceId: 'SECRET_TOKEN_TWO', tokenId: 'husk', regionId: 'h7' },
    { tokenId: 'position', regionId: 'p2', lifeTokens: 2 },
    { instanceId: 'SECRET_BAD', tokenId: 42, regionId: 'h2' },
  ];
  const view = projectBoard(game, 0);
  assert.deepEqual(view.nemesis.subBoardTokens, [
    { tokenId: 'husk', regionId: 'h1', lifeTokens: 1, maxLifeTokens: 1 },
    { tokenId: 'husk', regionId: 'h7' },
    { tokenId: 'position', regionId: 'p2', lifeTokens: 2 },
  ]);
  const tokenText = JSON.stringify(view);
  assert.equal(tokenText.includes('SECRET_TOKEN'), false);
  for (const key of ['instanceId', 'placedAt', 'cardType']) {
    const seen = new Set();
    walkKeys(view, (name) => seen.add(name));
    assert.equal(seen.has(key), false, `forbidden key ${key}`);
  }
  assert.equal('specificDeckCount' in view.nemesis, false);
  assert.equal('specificDiscardCount' in view.nemesis, false);

  game.nemesis.type = 'horde_crone';
  game.nemesis.strikeDeck = ['orp', 'yud', 'zom'];
  game.nemesis.strikeDiscard = ['orp'];
  game.nemesis.playArea = [{
    cardId: 'minion_x', cardType: 'minion', placedAt: 1,
    lifeTokens: 6, powerTokens: 0, minionTag: 'hybrid', instanceId: 'SECRET_NEMESIS_INSTANCE',
  }];
  const horde = projectBoard(game, 0);
  assert.equal(horde.nemesis.specificDeckCount, 3);
  assert.equal(horde.nemesis.specificDiscardCount, 1);
  assert.equal(horde.nemesis.playArea[0].minionTag, 'hybrid');
  assert.deepEqual(Object.keys(horde.nemesis.playArea[0]).sort(), ['cardId', 'lifeTokens', 'minionTag', 'position', 'powerTokens']);
  const hordeText = JSON.stringify(horde);
  for (const hidden of ['orp', 'yud', 'zom', 'SECRET_NEMESIS_INSTANCE', 'SECRET_TOKEN']) {
    assert.equal(hordeText.includes(hidden), false, `horde view leaked ${hidden}`);
  }

  game.nemesis.type = 'blight_lord';
  game.nemesis.strikeDeck = ['tainted_jade', 'tainted_jade'];
  game.nemesis.strikeDiscard = [];
  game.nemesis.subBoardTokens = [
    { instanceId: 'SECRET_BLIGHT', tokenId: 'blight', regionId: 'b3', lifeTokens: 4, maxLifeTokens: 4 },
  ];
  const blight = projectBoard(game, 0);
  assert.equal(blight.nemesis.specificDeckCount, 2);
  assert.equal('specificDiscardCount' in blight.nemesis, false);
  assert.deepEqual(blight.nemesis.subBoardTokens, [
    { tokenId: 'blight', regionId: 'b3', lifeTokens: 4, maxLifeTokens: 4 },
  ]);
  assert.equal(JSON.stringify(blight).includes('SECRET_BLIGHT'), false);
  assert.equal(JSON.stringify(blight).includes('tainted_jade'), false);

  const player = game.players[0];
  player.breaches[0].opened = false;
  player.breaches[1].opened = false;
  player.breaches[0].prepSpells = ['SECRET_FACEDOWN_SPELL', 'spark'];
  player.breaches[0].preppedSpellFaceDown = [true, false];
  player.breaches[0].prepSpellPartnerBreach = [2, null];
  player.breaches[1].prepSpells = [];
  player.breaches[1].preppedSpellFaceDown = [];
  player.breaches[1].dualBreachReservation = { cardId: 'SECRET_FACEDOWN_SPELL', primaryBreachIndex: 0, primarySpellIndex: 0 };
  const dual = projectBoard(game, 0);
  assert.deepEqual(dual.players[0].breaches[0], {
    index: 1,
    status: 'closed',
    preppedSpells: ['unknown', 'spark'],
    preppedSpellPartnerBreaches: [2, null],
    focusCount: 0,
    focusToOpen: 0,
    present: true,
    focusDirection: 'north',
  });
  assert.deepEqual(dual.players[0].breaches[1], {
    index: 2,
    status: 'closed',
    preppedSpells: [],
    focusCount: 0,
    focusToOpen: 2,
    present: true,
    focusDirection: 'west',
  });
  const dualText = JSON.stringify(dual);
  assert.equal(dualText.includes('SECRET_FACEDOWN_SPELL'), false);
  assert.equal(dualText.includes('dualBreachReservation'), false);
});

test('season one fields are omitted when unnecessary', () => {
  const game = makeGame(['lash', 'mist']);
  game.nemesis.type = 'carapace_queen';
  game.nemesis.counters = {};
  game.nemesis.subBoardTokens = [];
  game.nemesis.playArea = [{ cardId: 'minion_x', cardType: 'minion', placedAt: 1, lifeTokens: 2 }];
  game.players[0].breaches[0].prepSpellPartnerBreach = [null];
  const view = projectBoard(game, 0);
  assert.equal('subBoardTokens' in view.nemesis, false);
  assert.equal('specificDeckCount' in view.nemesis, false);
  assert.equal('specificDiscardCount' in view.nemesis, false);
  assert.deepEqual(view.nemesis.playArea, [{ cardId: 'minion_x', position: 1, lifeTokens: 2, powerTokens: 0 }]);
  assert.equal('preppedSpellPartnerBreaches' in view.players[0].breaches[0], false);
});

test('works with three and four seats and rejects invalid seats', () => {
  const game = makeGame(['lash', 'mist', 'indira', 'dezmodia']);
  assert.equal(game.players.length, 4);
  for (let seat = 0; seat < 4; seat += 1) {
    const view = projectBoard(game, seat);
    assert.equal(view.players.filter((player) => 'hand' in player).length, 4);
    assert.equal(view.players.filter((player) => 'discard' in player).length, 4);
    for (let index = 0; index < game.players.length; index += 1) {
      assert.deepEqual(view.players[index].hand, game.players[index].hand);
      assert.deepEqual(view.players[index].discard, game.players[index].discard);
    }
  }
  assert.throws(() => projectBoard(game, -1), RangeError);
  assert.throws(() => projectBoard(game, 4), RangeError);
  assert.throws(() => projectBoard(game, 1.5), RangeError);
  assert.throws(() => projectBoard(null, 0), TypeError);
});

test('adds only whitelisted public board fields and omits optional ones when absent', () => {
  const game = makeGame(['lash', 'mist']);
  const player = game.players[0];
  player.maxHp = 12;
  player.chargeThreshold = 6;
  player.exhausted = true;
  player.playerCardsInPlay = ['crystal'];
  player.breaches[0].index = 3;
  player.breaches[0].present = false;
  player.breaches[0].focusDirection = 'east';
  player.breaches[0].focusCount = 1;
  player.breaches[0].focusToOpen = 4;
  player.breaches[0].special = 'rift';
  game.nemesis.maxHp = 88;
  game.nemesis.difficulty = 'increased';
  game.gravehold.maxHp = 40;
  game.nemesis.playArea = [{
    cardId: 'minion_x', cardType: 'minion', placedAt: 4,
    lifeTokens: 5, powerTokens: 1, minionTag: 'trogg',
  }];
  const view = projectBoard(game, 0);
  assert.equal(view.graveholdMaxHp, 40);
  assert.equal(view.nemesis.maxHp, 88);
  assert.equal(view.nemesis.difficulty, 'increased');
  assert.deepEqual(view.nemesis.playArea[0], {
    cardId: 'minion_x', position: 4, lifeTokens: 5, powerTokens: 1, minionTag: 'trogg',
  });
  const projectedPlayer = view.players[0];
  assert.equal(projectedPlayer.maxHp, 12);
  assert.equal(projectedPlayer.chargeThreshold, 6);
  assert.equal(projectedPlayer.exhausted, true);
  assert.deepEqual(projectedPlayer.inPlay, ['crystal']);
  assert.deepEqual(Object.keys(projectedPlayer.breaches[0]).sort(), [
    'focusCount', 'focusDirection', 'focusToOpen', 'index',
    'preppedSpells', 'present', 'special', 'status',
  ]);
  assert.equal(projectedPlayer.breaches[0].status, 'open');
  assert.equal(projectedPlayer.breaches[0].present, false);
  assert.equal(projectedPlayer.breaches[0].special, 'rift');
  const withoutOptional = projectBoard(makeGame(['lash', 'mist']), 0);
  assert.equal('special' in withoutOptional.players[0].breaches[0], false);
  const seen = new Set();
  walkKeys(withoutOptional, (key) => seen.add(key));
  for (const forbidden of ['placedAt', 'instanceId', 'preppedSpellFaceDown', 'playerCardsInPlay']) {
    assert.equal(seen.has(forbidden), false, `forbidden key ${forbidden}`);
  }
});
