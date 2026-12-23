'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const match = require('./match.cjs');
const { actionsFor } = require('./authority.cjs');

test('Only the active ally can use an empty-pile treasure on another board', () => {
  let state = match.createMatch({ mages: ['dezmodia', 'brama', 'jian'], nemesis: 'rageborne', difficulty: 'standard' }, 4);
  const [owner, active] = state.game.players;
  assert.equal(state.game.currentTurn, active.id);
  assert.equal(state.game.currentPhase, 'main');
  owner.playerCardsInPlay = ['calcified_electinium'];
  owner.playerCardSupplyTargets = [0];
  owner.playerCardPowerTokens = [0];
  const available = () => match.project(state, 1).actions.find(a => a.type === 'inPlay');
  assert.equal(available(), undefined);
  state.game.market.piles[0].remaining = 0;
  const action = available();
  assert.ok(action);
  for (const seat of [0, 2]) expectCode(() => match.apply(state, seat, action), 'ILLEGAL_ACTION');
  state = match.apply(state, 1, action);
  assert.equal(state.game.players[1].charge, 4);
  assert.ok(state.game.players[0].destroyedCards.includes('calcified_electinium'));
  assert.equal(available(), undefined);
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function expectCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, code, error.message);
    return true;
  });
}

function decideActions(state, seat) {
  return actionsFor(state, seat).filter((action) => action.type === 'decide');
}

function playerByMage(state, mageType) {
  return state.game.players.find((player) => player.mageType === mageType);
}

function seatFor(state, player) {
  return state.seats.findIndex((seat) => seat.playerId === player.id);
}

function prepareMain(state, actor) {
  state.game.currentTurn = actor.id;
  state.game.currentPhase = 'main';
  state.game.pendingDecision = null;
  state.game.pendingEffect = null;
  actor.hand = ['crystal'];
  actor.charge = actor.chargeThreshold;
}

function assertOnlyDecider(state, seat, label) {
  assert.ok(decideActions(state, seat).length > 0, `${label}: owner seat has decisions`);
  for (let other = 0; other < state.seatCount; other += 1) {
    if (other === seat) continue;
    assert.deepEqual(actionsFor(state, other), [], `${label}: seat ${other} must not act`);
    assert.equal('choice' in match.project(state, other), false,
      `${label}: seat ${other} must not receive a decision choice`);
  }
}

test('Jian Black Mirror selects the prepped spell in 2p and 3p when only an ally has one', () => {
  for (const mages of [['jian', 'qu'], ['jian', 'qu', 'brama']]) {
    let state = match.createMatch({ mages, nemesis: 'rageborne', difficulty: 'standard' }, 7);
    const jian = playerByMage(state, 'jian');
    const qu = playerByMage(state, 'qu');
    const jianSeat = seatFor(state, jian);
    const quSeat = seatFor(state, qu);
    prepareMain(state, jian);
    for (const breach of jian.breaches) breach.prepSpells = [];
    qu.breaches[0].prepSpells = ['spark'];

    const ability = actionsFor(state, jianSeat).find((action) => action.type === 'ability');
    state = match.apply(state, jianSeat, ability);
    assert.equal(state.game.pendingDecision.kind, 'select_prepped_spell');
    assert.equal(state.game.pendingDecision.candidates[0].playerId, qu.id);
    assertOnlyDecider(state, jianSeat, `Jian ${mages.length}p`);

    const decide = decideActions(state, jianSeat)[0];
    expectCode(() => match.apply(state, quSeat, clone(decide)), 'ILLEGAL_ACTION');
    state = match.apply(state, jianSeat, clone(decide));
    assert.equal(state.game.pendingDecision.kind, 'select_prepped_spell',
      'repeat confirmation stays with Jian');
    assertOnlyDecider(state, jianSeat, `Jian ${mages.length}p repeat`);

    state = match.apply(state, jianSeat, decideActions(state, jianSeat)[0]);
    assert.equal(state.game.pendingDecision, null);
    const quAfter = playerByMage(state, 'qu');
    assert.deepEqual(quAfter.breaches[0].prepSpells, []);
    assert.equal(playerByMage(state, 'jian').charge, 0);
  }
});

test('Inco Massive Growth selects the prepped spell in 2p and 3p before Firethorn choices', () => {
  for (const mages of [['inco', 'jian'], ['inco', 'jian', 'brama']]) {
    let state = match.createMatch({ mages, nemesis: 'rageborne', difficulty: 'standard' }, 7);
    const inco = playerByMage(state, 'inco');
    const jian = playerByMage(state, 'jian');
    const incoSeat = seatFor(state, inco);
    const jianSeat = seatFor(state, jian);
    prepareMain(state, inco);
    for (const breach of inco.breaches) breach.prepSpells = [];
    jian.breaches[0].prepSpells = ['spark'];

    const ability = actionsFor(state, incoSeat).find((action) => action.type === 'ability');
    state = match.apply(state, incoSeat, ability);
    assert.equal(state.game.pendingDecision.kind, 'select_prepped_spell');
    assert.equal(state.game.pendingDecision.candidates[0].playerId, jian.id);
    assertOnlyDecider(state, incoSeat, `Inco ${mages.length}p`);

    const decide = decideActions(state, incoSeat)[0];
    expectCode(() => match.apply(state, jianSeat, clone(decide)), 'ILLEGAL_ACTION');
    const hpBefore = state.game.nemesis.hp;
    state = match.apply(state, incoSeat, clone(decide));
    assert.notEqual(state.game.pendingDecision?.kind, 'select_prepped_spell');
    assert.deepEqual(playerByMage(state, 'jian').breaches[0].prepSpells, []);
    assert.ok(state.game.nemesis.hp < hpBefore);
  }
});

test('Qu Twinned Retrieval Taker chooses the ally prepped spell in 2p and 3p', () => {
  const cases = [
    { mages: ['qu', 'jian'], bothAllies: false },
    { mages: ['qu', 'jian', 'brama'], bothAllies: false },
    { mages: ['qu', 'jian', 'brama'], bothAllies: true },
  ];
  for (const spec of cases) {
    let state = match.createMatch({ mages: spec.mages, nemesis: 'rageborne', difficulty: 'standard' }, 7);
    const qu = playerByMage(state, 'qu');
    const jian = playerByMage(state, 'jian');
    const brama = playerByMage(state, 'brama');
    const quSeat = seatFor(state, qu);
    prepareMain(state, qu);
    qu.mageFormSide = 'taker';
    for (const breach of qu.breaches) breach.prepSpells = [];
    jian.breaches[0].prepSpells = ['spark'];
    if (spec.bothAllies) brama.breaches[0].prepSpells = ['spark'];

    state = match.apply(state, quSeat, actionsFor(state, quSeat).find((action) => action.type === 'ability'));
    assert.equal(state.game.pendingDecision.kind, 'choose_one');
    assertOnlyDecider(state, quSeat, `Qu ${spec.mages.length}p choose one`);
    const taker = decideActions(state, quSeat).find((action) => action.args[1].optionId === 'taker');
    assert.ok(taker);
    state = match.apply(state, quSeat, taker);

    assert.equal(state.game.pendingDecision.kind, 'select_prepped_spell');
    const expectedCandidates = spec.bothAllies ? 2 : 1;
    assert.equal(state.game.pendingDecision.candidates.length, expectedCandidates);
    assertOnlyDecider(state, quSeat, `Qu ${spec.mages.length}p bothAllies=${spec.bothAllies}`);
    const decide = decideActions(state, quSeat)[0];
    for (let other = 0; other < state.seatCount; other += 1) {
      if (other === quSeat) continue;
      expectCode(() => match.apply(state, other, clone(decide)), 'ILLEGAL_ACTION');
    }

    const hpBefore = state.game.nemesis.hp;
    state = match.apply(state, quSeat, clone(decide));
    assert.equal(state.game.pendingDecision, null);
    const quAfter = playerByMage(state, 'qu');
    assert.equal(quAfter.mageFormSide, 'giver');
    assert.ok(quAfter.hand.includes('spark'));
    assert.equal(playerByMage(state, 'jian').breaches[0].prepSpells.length, 0);
    assert.ok(state.game.nemesis.hp < hpBefore);
  }
});

test('Malastar Gift of Aether chooses the opened ally breach in 2p and 3p', () => {
  for (const mages of [['malastar', 'jian'], ['malastar', 'jian', 'brama']]) {
    let state = match.createMatch({ mages, nemesis: 'rageborne', difficulty: 'standard' }, 7);
    const malastar = playerByMage(state, 'malastar');
    const jian = playerByMage(state, 'jian');
    const malastarSeat = seatFor(state, malastar);
    const jianSeat = seatFor(state, jian);
    prepareMain(state, malastar);
    for (const player of state.game.players) {
      if (player.id === jian.id) continue;
      for (const breach of player.breaches) {
        breach.opened = false;
        breach.focusCount = 0;
      }
    }
    jian.breaches[0].opened = true;
    jian.breaches[1].opened = true;

    state = match.apply(state, malastarSeat,
      actionsFor(state, malastarSeat).find((action) => action.type === 'ability'));
    assert.equal(state.game.pendingDecision.kind, 'select_market_pile');
    assertOnlyDecider(state, malastarSeat, `Malastar ${mages.length}p market`);
    state = match.apply(state, malastarSeat, decideActions(state, malastarSeat)[0]);

    assert.equal(state.game.pendingDecision.kind, 'choose_optional');
    assertOnlyDecider(state, malastarSeat, `Malastar ${mages.length}p optional`);
    const accept = decideActions(state, malastarSeat)
      .find((action) => action.args[1].accepted === true);
    assert.ok(accept);
    state = match.apply(state, malastarSeat, accept);

    assert.equal(state.game.pendingDecision.kind, 'select_breach');
    assert.ok(state.game.pendingDecision.candidates.length >= 2);
    assert.ok(state.game.pendingDecision.candidates.every((candidate) => candidate.playerId === jian.id));
    assertOnlyDecider(state, malastarSeat, `Malastar ${mages.length}p breach`);
    const decide = decideActions(state, malastarSeat)[0];
    expectCode(() => match.apply(state, jianSeat, clone(decide)), 'ILLEGAL_ACTION');
    state = match.apply(state, malastarSeat, clone(decide));

    assert.equal(state.game.pendingDecision, null);
    const jianAfter = playerByMage(state, 'jian');
    const malastarAfter = playerByMage(state, 'malastar');
    const prepped = jianAfter.breaches.flatMap((breach) => breach.prepSpells ?? []).filter(Boolean);
    assert.equal(prepped.length, 1);
    assert.equal(malastarAfter.charge, 0);
    assert.ok(!malastarAfter.breaches.some((breach) => (breach.prepSpells ?? []).length > 0));
  }
});

test('Yan Magda resets an ally breach herself, then the ally picks their deck-top card in 2p and 3p', () => {
  for (const mages of [['yan_magda', 'jian'], ['yan_magda', 'jian', 'brama']]) {
    let state = match.createMatch({ mages, nemesis: 'rageborne', difficulty: 'standard' }, 7);
    const yan = playerByMage(state, 'yan_magda');
    const jian = playerByMage(state, 'jian');
    const yanSeat = seatFor(state, yan);
    const jianSeat = seatFor(state, jian);
    prepareMain(state, yan);
    for (const player of state.game.players) {
      if (player.id === yan.id) continue;
      for (const breach of player.breaches) {
        breach.opened = false;
        breach.focusCount = 0;
      }
    }
    jian.breaches[2].opened = true;
    jian.breaches[3].opened = true;

    state = match.apply(state, yanSeat, actionsFor(state, yanSeat).find((action) => action.type === 'ability'));
    let guard = 0;
    while (state.game.pendingDecision && state.game.pendingDecision.kind !== 'select_breach') {
      guard += 1;
      assert.ok(guard < 8, 'Yan Magda reaches the breach decision');
      assertOnlyDecider(state, yanSeat, `Yan Magda ${mages.length}p step ${guard}`);
      const decision = state.game.pendingDecision;
      const choices = decideActions(state, yanSeat);
      let action;
      if (decision.kind === 'select_market_pile') {
        action = choices.find((candidate) => candidate.args[1].choice.cardId !== 'vriswood_amber')
          ?? choices[0];
      } else if (decision.kind === 'choose_optional') {
        const accepted = decision.promptKey === 'engine.wave9.mage.yanMagda.prompt';
        action = choices.find((candidate) => candidate.args[1].accepted === accepted);
      }
      assert.ok(action, `Yan Magda ${mages.length}p has an answer for ${decision.kind}`);
      state = match.apply(state, yanSeat, action);
    }

    assert.equal(state.game.pendingDecision.kind, 'select_breach');
    assert.equal(state.game.pendingDecision.candidates.length, 2);
    assert.ok(state.game.pendingDecision.candidates.every((candidate) => candidate.playerId === jian.id));
    assertOnlyDecider(state, yanSeat, `Yan Magda ${mages.length}p breach`);
    const breachDecide = decideActions(state, yanSeat)[0];
    const resetChoice = breachDecide.args[1].choice;
    expectCode(() => match.apply(state, jianSeat, clone(breachDecide)), 'ILLEGAL_ACTION');
    state = match.apply(state, yanSeat, clone(breachDecide));

    const resetBreach = playerByMage(state, 'jian').breaches
      .find((breach) => breach.index === resetChoice.breachIndex);
    assert.equal(resetBreach.opened, false);

    assert.equal(state.game.pendingDecision.kind, 'select_market_pile');
    assert.equal(state.game.pendingEffect.effectPlayerId, jian.id);
    assertOnlyDecider(state, jianSeat, `Yan Magda ${mages.length}p ally deck top`);
    const jianDecide = decideActions(state, jianSeat)
      .find((candidate) => candidate.args[1].choice.cardId !== 'vriswood_amber')
      ?? decideActions(state, jianSeat)[0];
    const chosenCard = jianDecide.args[1].choice.cardId;
    expectCode(() => match.apply(state, yanSeat, clone(jianDecide)), 'ILLEGAL_ACTION');
    state = match.apply(state, jianSeat, clone(jianDecide));
    assert.equal(state.game.pendingDecision, null);
    assert.equal(playerByMage(state, 'jian').deck[0], chosenCard);
  }
});

test('select_breach ownership follows the rule: effect actor or affected Mage', () => {
  const base = match.createMatch({
    mages: ['jian', 'brama', 'xaxos'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 7);
  const bramaCandidates = [
    { playerId: 'wave1_BRAMA', breachIndex: 1 },
    { playerId: 'wave1_BRAMA', breachIndex: 2 },
  ];
  function ownersFor(decision, pending) {
    const state = clone(base);
    state.game.pendingDecision = { id: 'ownership-check', prompt: 'Choose', ...decision };
    state.game.pendingEffect = { remainingEffects: [], ...pending };
    return [0, 1, 2].map((seat) => {
      const decisions = decideActions(state, seat).length;
      return decisions > 0 ? decisions : 0;
    });
  }

  assert.deepEqual(
    ownersFor({ kind: 'select_breach', candidates: bramaCandidates }, {
      sourcePlayerId: 'wave1_XAXOS', effectPlayerId: 'wave1_XAXOS',
      awaiting: { kind: 'focus_breach_all_players' },
    }),
    [0, 2, 0],
  );
  assert.deepEqual(
    ownersFor({ kind: 'select_breach', candidates: bramaCandidates }, {
      sourcePlayerId: 'wave1_XAXOS', effectPlayerId: 'wave1_XAXOS',
      selectedActionPlayerId: 'wave1_BRAMA', awaiting: { kind: 'destroy_breach' },
    }),
    [0, 2, 0],
  );
  assert.deepEqual(
    ownersFor({ kind: 'select_breach', candidates: bramaCandidates }, {
      selectedActionPlayerId: 'wave1_BRAMA', awaiting: { kind: 'destroy_breach_of_any_player' },
    }),
    [0, 2, 0],
  );
  assert.deepEqual(
    ownersFor({ kind: 'select_breach', candidates: bramaCandidates }, {
      sourcePlayerId: 'wave1_XAXOS', effectPlayerId: 'wave1_XAXOS',
      awaiting: { kind: 'reset_open_breach' },
    }),
    [0, 0, 2],
  );
  assert.deepEqual(
    ownersFor({ kind: 'select_breach', candidates: bramaCandidates }, {
      sourcePlayerId: 'wave1_XAXOS', effectPlayerId: 'wave1_XAXOS',
      awaiting: { kind: 'prep_gained_spell' },
    }),
    [0, 0, 2],
  );
  assert.deepEqual(
    ownersFor({ kind: 'select_breach', candidates: bramaCandidates }, {
      sourcePlayerId: 'wave1_XAXOS', effectPlayerId: 'wave1_XAXOS',
      awaiting: { kind: 'focus_breach', target: 'ally' },
    }),
    [0, 0, 2],
  );
  assert.deepEqual(
    ownersFor({
      kind: 'select_prepped_spell',
      candidates: [{
        playerId: 'wave1_BRAMA', breachIndex: 1, spellIndex: 0,
        cardId: 'spark', cardName: 'Spark',
      }],
    }, {
      sourcePlayerId: 'wave1_XAXOS', effectPlayerId: 'wave1_BRAMA',
      awaiting: { kind: 'cast_prepped_spell' },
    }),
    [0, 0, 1],
  );
});

test('Indira selection stays with each ally while shared hands remain visible', () => {
  for (const mages of [['indira', 'qu'], ['indira', 'qu', 'jian']]) {
    let state = match.createMatch({ mages, nemesis: 'rageborne', difficulty: 'standard' }, 7);
    const indira = playerByMage(state, 'indira');
    const qu = playerByMage(state, 'qu');
    const jian = playerByMage(state, 'jian');
    const indiraSeat = seatFor(state, indira);
    const quSeat = seatFor(state, qu);
    prepareMain(state, indira);
    qu.hand = ['wave9_spark'];
    if (jian) jian.hand = ['immolate'];

    state = match.apply(state, indiraSeat, actionsFor(state, indiraSeat).find((action) => action.type === 'ability'));
    assert.equal(state.game.pendingDecision.kind, 'choose_one');
    assertOnlyDecider(state, indiraSeat, `Indira ${mages.length}p choose one`);
    const castTwice = decideActions(state, indiraSeat)
      .find((action) => action.args[1].optionId === 'cast_twice');
    assert.ok(castTwice);
    state = match.apply(state, indiraSeat, castTwice);

    assert.equal(state.game.pendingDecision.kind, 'select_collective_cards');
    assert.deepEqual(actionsFor(state, indiraSeat), []);
    assert.equal('choice' in match.project(state, indiraSeat), false);
    const indiraView = match.project(state, indiraSeat);
    assert.deepEqual(indiraView.players[quSeat].hand, ['wave9_spark']);
    if (jian) assert.deepEqual(indiraView.players[seatFor(state, jian)].hand, ['immolate']);
    assert.equal('choice' in indiraView, false);
    assert.deepEqual(indiraView.actions, []);
    assert.deepEqual(actionsFor(state, indiraSeat), []);

    const quDecides = decideActions(state, quSeat);
    assert.ok(quDecides.length > 0);
    assert.ok(quDecides.every((action) => action.args[1].choices
      .every((choice) => choice.playerId === qu.id && choice.choice.cardId === 'wave9_spark')));
    assert.equal(JSON.stringify(quDecides).includes('immolate'), false);
    const indiraForged = clone(quDecides[0]);
    expectCode(() => match.apply(state, indiraSeat, indiraForged), 'ILLEGAL_ACTION');

    if (jian) {
      const jianSeat = seatFor(state, jian);
      assert.deepEqual(actionsFor(state, jianSeat), []);
      assert.equal('choice' in match.project(state, jianSeat), false);
      const skip = quDecides.find((action) => action.args[1].choices.length === 0);
      assert.ok(skip);
      state = match.apply(state, quSeat, skip);
      assert.equal(state.game.pendingDecision.kind, 'select_collective_cards');
      const jianDecides = decideActions(state, jianSeat);
      assert.ok(jianDecides.length > 0);
      assert.ok(jianDecides.every((action) => action.args[1].choices.length === 1 &&
        action.args[1].choices[0].playerId === jian.id &&
        action.args[1].choices[0].choice.cardId === 'immolate'));
      assert.equal(JSON.stringify(jianDecides).includes('wave9_spark'), false);
      assert.deepEqual(actionsFor(state, indiraSeat), []);
      assert.deepEqual(actionsFor(state, quSeat), []);
      expectCode(() => match.apply(state, indiraSeat, clone(jianDecides[0])), 'ILLEGAL_ACTION');

      state = match.apply(state, jianSeat, clone(jianDecides[0]));
      assert.equal(state.game.pendingDecision?.promptKey, 'engine.mageChoice.cast.clickToCastAgain');
      assert.deepEqual(actionsFor(state, indiraSeat), []);
      const repeat = decideActions(state, jianSeat);
      assert.ok(repeat.length > 0);
      assert.ok(repeat.every((action) => action.args[1].choices
        .every((choice) => choice.playerId === jian.id && choice.choice.cardId === 'immolate')));
      state = match.apply(state, jianSeat, repeat[0]);
      assert.equal(state.game.pendingDecision, null);
    } else {
      state = match.apply(state, quSeat, quDecides[0]);
      assert.equal(state.game.pendingDecision?.promptKey, 'engine.mageChoice.cast.clickToCastAgain');
      assert.deepEqual(actionsFor(state, indiraSeat), []);
      const repeat = decideActions(state, quSeat);
      assert.ok(repeat.length > 0);
      assert.ok(repeat.every((action) => action.args[1].choices
        .every((choice) => choice.playerId === qu.id && choice.choice.cardId === 'wave9_spark')));
      state = match.apply(state, quSeat, repeat[0]);
      assert.equal(state.game.pendingDecision, null);
    }
  }
});
