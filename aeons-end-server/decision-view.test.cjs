'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const match = require('./match.cjs');
const { projectDecisionChoice } = require('./decision-view.cjs');

test('Xaxos owns allocation and reordering during another player’s main phase', () => {
  const { createMatch, actionsFor, apply } = require('./authority.cjs');
  let state = createMatch({ mages: ['jian', 'xaxos', 'brama'], difficulty: 'standard', nemesis: 'rageborne' }, 0);
  const [active, caster, ally] = state.game.players;
  state.game.currentTurn = active.id;
  state.game.currentPhase = 'main';
  caster.charge = caster.chargeThreshold;
  state = apply(state, 1, { type: 'ability', args: [caster.id] });
  for (const optionId of [`charge:${ally.id}`, `charge:${active.id}`, 'finish']) {
    assert.deepEqual(actionsFor(state, 0), []);
    assert.deepEqual(actionsFor(state, 2), []);
    const choice = match.project(state, 1).choice;
    assert.deepEqual(choice.options[0].labelParams, { mage: 'jian' });
    const action = actionsFor(state, 1).find(a => a.args[1]?.optionId === optionId);
    assert.ok(action);
    state = apply(state, 1, action);
  }
  assert.deepEqual(state.game.players.map(p => p.charge), [1, 0, 1]);
  assert.equal(match.project(state, 1).choice.kind, 'reorder_turn_order');
  assert.deepEqual(actionsFor(state, 0), []);
});

const CHOICE_KEYS = new Set([
  'kind', 'promptKey', 'promptParams', 'options', 'cardId', 'cards',
  'destination', 'total', 'remaining', 'targets', 'reorderable',
]);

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

function hiddenCardIds(state, seat) {
  const game = state.game;
  const ids = new Set();
  const addZone = (zone) => {
    if (!Array.isArray(zone)) return;
    for (const cardId of zone) {
      if (typeof cardId === 'string') ids.add(cardId);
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

function sanitizeParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return undefined;
  const result = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) {
      result[key] = value;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

test('projects the explicit whitelist for each decision kind', () => {
  const chooseOne = {
    id: 'decision-1',
    kind: 'choose_one',
    prompt: 'English fallback that must not be copied',
    promptKey: 'engine.prompt.choice',
    promptParams: { mage: 'jian', count: 2, nested: { secret: true }, flag: true, bad: NaN },
    options: [
      {
        id: 'first',
        label: 'First',
        labelKey: 'engine.option.first',
        labelParams: { card: 'spark' },
        cardId: 'spark',
        regionId: 'region-a',
        effects: [{ kind: 'gain_aether', amount: 1 }],
      },
      { id: 'second', label: 'Second', disabled: true },
      { id: 'third', label: 'Third' },
    ],
    layout: 'stacked-panels',
    context: { sourceCardId: 'spark', effectPath: [0] },
  };
  assert.deepEqual(projectDecisionChoice({}, chooseOne), {
    kind: 'choose_one',
    promptKey: 'engine.prompt.choice',
    promptParams: { mage: 'jian', count: 2 },
    options: [
      { id: 'first', label: 'First', labelKey: 'engine.option.first' },
      { id: 'third', label: 'Third' },
    ],
  });

  const reorder = {
    kind: 'reorder_turn_order',
    prompt: 'Reveal the turn order deck and choose its order',
    promptKey: 'engine.target.reorder',
    options: [{ id: 'ignored', label: 'Ignored' }],
    cards: [
      { index: 0, cardId: 'wave1_JIAN', extra: 'secret' },
      { index: 1, cardId: 'nemesis', instanceId: 'copies-are-optional' },
      { index: 2, cardId: 'wave1_BRAMA' },
    ],
    destination: 'deck',
  };
  assert.deepEqual(projectDecisionChoice({}, reorder), {
    kind: 'reorder_turn_order',
    promptKey: 'engine.target.reorder',
    cards: [
      { index: 0, cardId: 'wave1_JIAN' },
      { index: 1, cardId: 'nemesis', instanceId: 'copies-are-optional' },
      { index: 2, cardId: 'wave1_BRAMA' },
    ],
  });

  const distribute = {
    kind: 'distribute_cards',
    prompt: 'Distribute cards',
    promptKey: 'engine.target.deckDistribute',
    promptParams: { count: 2, deck: 'Strike', deckOwner: 'oracle-of-filth' },
    source: 'nemesis_specific_deck',
    destination: 'deck_top',
    players: ['wave1_JIAN', 'wave1_BRAMA'],
    cards: [
      { cardId: 'strike-a', instanceId: 'inst-a' },
      { cardId: 'strike-b', instanceId: 'inst-b' },
    ],
    options: [{ id: 'ignored', label: 'Ignored' }],
  };
  assert.deepEqual(projectDecisionChoice({}, distribute), {
    kind: 'distribute_cards',
    promptKey: 'engine.target.deckDistribute',
    promptParams: { count: 2, deck: 'Strike', deckOwner: 'oracle-of-filth' },
    cards: [
      { index: 0, cardId: 'strike-a', instanceId: 'inst-a' },
      { index: 1, cardId: 'strike-b', instanceId: 'inst-b' },
    ],
    destination: 'deck_top',
  });

  const allocate = {
    kind: 'allocate_divided_damage',
    prompt: 'Allocate damage',
    promptKey: 'engine.prompt.allocateDamage',
    promptParams: { count: 3 },
    targets: [{ kind: 'player', id: 'wave1_JIAN', playerId: 'wave1_JIAN', label: 'A' }],
    total: 3,
    cards: [{ index: 0, cardId: 'ignored' }],
    destination: 'ignored',
  };
  const game = {
    pendingEffect: {
      dividedDamageAllocation: {
        total: 3,
        remaining: 2,
        target: 'all_players',
        amounts: { 'wave1_JIAN': 1 },
      },
    },
  };
  assert.deepEqual(projectDecisionChoice(game, allocate), {
    kind: 'allocate_divided_damage',
    promptKey: 'engine.prompt.allocateDamage',
    promptParams: { count: 3 },
    total: 3,
    remaining: 2,
    targets: [
      { id: 'wave1_JIAN', kind: 'player', playerId: 'wave1_JIAN', amount: 1 },
    ],
  });

  assert.deepEqual(projectDecisionChoice({}, {
    kind: 'confirm_nemesis_draw',
    prompt: 'Strike drawn',
    cardId: 'strike-a',
    source: 'specific_deck',
    effects: [{ kind: 'deal_damage' }],
  }), {
    kind: 'confirm_nemesis_draw',
    cardId: 'strike-a',
  });

  assert.deepEqual(projectDecisionChoice({}, {
    kind: 'select_cards',
    prompt: 'Choose a card',
    candidates: [{ zone: 'hand', index: 0, cardId: 'spark', cardName: 'Spark' }],
    min: 1,
    max: 1,
    options: [{ id: 'leak', label: 'Leak' }],
    cards: [{ index: 0, cardId: 'leak' }],
    total: 1,
    remaining: 1,
    destination: 'hand',
  }), {
    kind: 'select_cards',
  });

  assert.deepEqual(projectDecisionChoice({}, {
    kind: 'select_cards',
    prompt: 'Order the dealt cards',
    promptKey: 'engine.wave9.oracleOfFilth.orderVortexCards',
    promptParams: { mage: 'jian' },
    candidates: [
      { zone: 'deck', index: 0, cardId: 'spark', cardName: 'Spark' },
      { zone: 'deck', index: 1, cardId: 'crystal', cardName: 'Crystal' },
    ],
    min: 0,
    max: 0,
    reorderable: true,
  }), {
    kind: 'select_cards',
    promptKey: 'engine.wave9.oracleOfFilth.orderVortexCards',
    promptParams: { mage: 'jian' },
    reorderable: true,
  });
});

test('projects region choice labels only for sub-board region decisions', () => {
  const decision = {
    kind: 'choose_one',
    layout: 'sub-board-region-choice',
    prompt: 'Choose an Armor Chart space',
    promptKey: 'engine.target.armor',
    promptParams: { token: 'nemesis' },
    options: [
      {
        id: 'a1',
        label: 'Armor Chart a1',
        labelKey: 'engine.target.armorSpace',
        labelParams: { region: 'a1', flag: true },
        regionId: 'a1',
        effects: [{ kind: 'remove_sub_board_token_instance', instanceId: 'secret' }],
      },
      { id: 'a2', label: 'Armor Chart a2', regionId: 'a2', disabled: true },
      { id: 'a3', label: 'Armor Chart a3', labelKey: 'engine.target.armorSpace' },
    ],
  };
  assert.deepEqual(projectDecisionChoice({}, decision), {
    kind: 'choose_one',
    promptKey: 'engine.target.armor',
    promptParams: { token: 'nemesis' },
    options: [
      {
        id: 'a1',
        label: 'Armor Chart a1',
        labelKey: 'engine.target.armorSpace',
        regionId: 'a1',
        labelParams: { region: 'a1' },
      },
      { id: 'a3', label: 'Armor Chart a3', labelKey: 'engine.target.armorSpace' },
    ],
  });

  const ordinary = { ...decision, layout: 'stacked-panels' };
  const choices = projectDecisionChoice({}, ordinary);
  assert.deepEqual(choices.options, [
    {
      id: 'a1',
      label: 'Armor Chart a1',
      labelKey: 'engine.target.armorSpace',
      regionId: 'a1',
      labelParams: { region: 'a1' },
    },
    { id: 'a3', label: 'Armor Chart a3', labelKey: 'engine.target.armorSpace' },
  ]);

  const withoutRegionParams = {
    kind: 'choose_one',
    layout: 'stacked-panels',
    options: [
      { id: 'first', label: 'First', labelKey: 'engine.option.first', labelParams: { card: 'spark' }, regionId: 'region-a' },
    ],
  };
  assert.deepEqual(projectDecisionChoice({}, withoutRegionParams).options, [
    { id: 'first', label: 'First', labelKey: 'engine.option.first' },
  ]);
});

test('never copies prompt text, effects, hidden state or non-whitelisted keys', () => {
  const hiddenDecision = {
    id: 'decision-secret-id',
    kind: 'choose_one',
    prompt: 'secret prompt text',
    promptKey: 'engine.prompt.secret',
    context: { sourceCardId: 'hidden-card', effectPath: [3] },
    options: [
      {
        id: 'visible',
        label: 'Visible choice',
        effects: [{ kind: 'deal_damage', amount: 4 }],
        condition: { kind: 'has_card_in_hand' },
        cardId: 'hidden-card',
        labelParams: { card: 'hidden-card' },
      },
      { id: 'disabled-secret', label: 'hidden-card', disabled: true },
    ],
    pendingDecision: { secret: true },
    log: [{ text: 'secret log' }],
    history: [{ args: ['hidden-card'] }],
  };
  const choice = projectDecisionChoice({}, hiddenDecision);
  assert.deepEqual(choice, {
    kind: 'choose_one',
    promptKey: 'engine.prompt.secret',
    options: [{ id: 'visible', label: 'Visible choice' }],
  });
  for (const key of Object.keys(choice)) {
    assert.equal(CHOICE_KEYS.has(key), true, `choice exposed non-whitelisted key ${key}`);
  }
  const strings = collectStrings(choice);
  for (const secret of ['secret prompt text', 'hidden-card', 'secret log', 'decision-secret-id']) {
    assert.equal(strings.has(secret), false, `choice leaked ${secret}`);
  }
});

test('real match decisions are owner-only and preserve engine values without leaking hidden cards', () => {
  let state = match.createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 123);
  const seenKinds = new Set();
  let decisionViews = 0;
  let steps = 0;

  while (steps < 400 && !state.game.gameOver) {
    const views = [0, 1].map((seat) => match.project(state, seat));
    const decision = state.game.pendingDecision;
    if (decision) {
      const owners = [];
      for (let seat = 0; seat < views.length; seat += 1) {
        const view = views[seat];
        const hasDecide = view.actions.some((action) => action.type === 'decide');
        if (hasDecide) {
          owners.push(seat);
          assert.ok(view.choice, `seat ${seat} must receive a choice while deciding`);
          assert.equal(view.choice.kind, decision.kind);
          for (const key of Object.keys(view.choice)) {
            assert.equal(CHOICE_KEYS.has(key), true, `choice exposed non-whitelisted key ${key}`);
          }
          if (view.choice.options) {
            for (const option of view.choice.options) {
              for (const key of Object.keys(option)) {
                assert.equal(['id', 'label', 'labelKey'].includes(key), true,
                  `option exposed non-whitelisted key ${key}`);
              }
            }
          }
          if (view.choice.cards) {
            for (const card of view.choice.cards) {
              for (const key of Object.keys(card)) {
                assert.equal(['index', 'cardId', 'instanceId'].includes(key), true,
                  `card exposed non-whitelisted key ${key}`);
              }
            }
          }
          if (decision.promptKey !== undefined) assert.equal(view.choice.promptKey, decision.promptKey);
          const params = sanitizeParams(decision.promptParams);
          if (params) assert.deepEqual(view.choice.promptParams, params);
          else assert.equal('promptParams' in view.choice, false);
          if (decision.kind === 'choose_one') {
            const enabledIds = decision.options.filter((option) => option.disabled !== true)
              .map((option) => option.id);
            assert.deepEqual(view.choice.options.map((option) => option.id), enabledIds);
            const decideIds = view.actions.filter((action) => action.type === 'decide')
              .map((action) => action.args[1].optionId);
            assert.deepEqual(decideIds, enabledIds);
            assert.equal('cards' in view.choice, false);
          } else {
            assert.equal('options' in view.choice, false);
          }
          const visible = collectStrings(match.project(state, seat));
          const choiceStrings = collectStrings(view.choice);
          for (const hidden of hiddenCardIds(state, seat)) {
            if (visible.has(hidden)) continue;
            assert.equal(choiceStrings.has(hidden), false,
              `seat ${seat} choice leaked hidden card ${hidden} for ${decision.kind}`);
          }
          assert.equal('id' in view.choice, false);
          assert.equal('prompt' in view.choice, false);
          assert.equal('context' in view.choice, false);
          assert.equal('effects' in view.choice, false);
          decisionViews += 1;
        } else {
          assert.equal('choice' in view, false, 'non-deciding seat must not receive choice');
        }
      }
      assert.equal(owners.length, 1, 'exactly one seat must own the pending decision');
      seenKinds.add(decision.kind);
    } else {
      for (const view of views) assert.equal('choice' in view, false);
    }

    const actions = [];
    for (let seat = 0; seat < views.length; seat += 1) {
      for (const action of views[seat].actions) actions.push({ seat, action });
    }
    assert.ok(actions.length > 0, `no legal action at step ${steps}`);
    const decisionActions = actions.filter(({ action }) => action.type === 'decide');
    let picked = decisionActions[0];
    if (!picked) {
      const order = ['cast', 'play', 'prep', 'buy', 'charge', 'focus', 'open', 'ability', 'main', 'endTurn'];
      for (const type of order) {
        picked = actions.find(({ action }) => action.type === type);
        if (picked) break;
      }
    }
    picked = picked || actions[0];
    state = clone(match.apply(state, picked.seat, picked.action));
    steps += 1;
  }

  assert.ok(decisionViews > 10, `exercised real decisions (${decisionViews})`);
  assert.ok(seenKinds.has('choose_one'), 'exercised choose_one decisions');
  assert.equal('choice' in match.project(state, 0), false, 'game over must not expose choice');
});

function assertOwnerChoice(state, expected) {
  const owners = [];
  for (let seat = 0; seat < 2; seat += 1) {
    const view = match.project(state, seat);
    if (view.actions.some((action) => action.type === 'decide')) {
      owners.push(seat);
      assert.deepEqual(view.choice, expected);
    } else {
      assert.equal('choice' in view, false);
    }
  }
  assert.equal(owners.length, 1);
}

function syntheticState() {
  return match.createMatch({
    mages: ['jian', 'brama'],
    nemesis: 'rageborne',
    difficulty: 'standard',
  }, 456);
}

test('real reorder, distribute and allocate decisions project engine counts and cards', () => {
  const ownerId = 'wave1_JIAN';

  let state = syntheticState();
  state.game.pendingDecision = {
    id: 'synthetic-allocate',
    kind: 'allocate_divided_damage',
    prompt: 'Allocate damage',
    promptKey: 'engine.prompt.allocateDamage',
    promptParams: { count: 2 },
    targets: [
      { kind: 'player', id: 'wave1_JIAN', playerId: 'wave1_JIAN', label: 'A' },
      { kind: 'player', id: 'wave1_BRAMA', playerId: 'wave1_BRAMA', label: 'B' },
    ],
    total: 2,
  };
  state.game.pendingEffect = {
    remainingEffects: [],
    dividedDamageAllocation: {
      total: 2,
      remaining: 1,
      target: 'all_players',
      amounts: { 'wave1_JIAN': 1 },
    },
  };
  assertOwnerChoice(state, {
    kind: 'allocate_divided_damage',
    promptKey: 'engine.prompt.allocateDamage',
    promptParams: { count: 2 },
    total: 2,
    remaining: 1,
    targets: [
      { id: 'wave1_JIAN', kind: 'player', playerId: 'wave1_JIAN', amount: 1 },
      { id: 'wave1_BRAMA', kind: 'player', playerId: 'wave1_BRAMA', amount: 0 },
    ],
  });

  state = syntheticState();
  state.game.pendingDecision = {
    id: 'synthetic-reorder',
    kind: 'reorder_turn_order',
    prompt: 'Reveal the turn order deck and choose its order',
    promptKey: 'engine.target.reorder',
    cards: [
      { index: 0, cardId: 'wave1_JIAN' },
      { index: 1, cardId: 'nemesis' },
      { index: 2, cardId: 'wave1_BRAMA' },
    ],
  };
  state.game.pendingEffect = { sourcePlayerId: ownerId, remainingEffects: [] };
  assertOwnerChoice(state, {
    kind: 'reorder_turn_order',
    promptKey: 'engine.target.reorder',
    cards: [
      { index: 0, cardId: 'wave1_JIAN' },
      { index: 1, cardId: 'nemesis' },
      { index: 2, cardId: 'wave1_BRAMA' },
    ],
  });

  state = syntheticState();
  state.game.pendingDecision = {
    id: 'synthetic-distribute',
    kind: 'distribute_cards',
    prompt: 'Distribute cards',
    promptKey: 'engine.target.deckDistribute',
    promptParams: { count: 2, deck: 'Strike', deckOwner: 'oracle-of-filth' },
    source: 'nemesis_specific_deck',
    destination: 'deck_top',
    cards: [
      { cardId: 'strike-a', instanceId: 'inst-a' },
      { cardId: 'strike-b', instanceId: 'inst-b' },
    ],
    players: ['wave1_JIAN', 'wave1_BRAMA'],
  };
  state.game.pendingEffect = { effectPlayerId: ownerId, remainingEffects: [] };
  assertOwnerChoice(state, {
    kind: 'distribute_cards',
    promptKey: 'engine.target.deckDistribute',
    promptParams: { count: 2, deck: 'Strike', deckOwner: 'oracle-of-filth' },
    cards: [
      { index: 0, cardId: 'strike-a', instanceId: 'inst-a' },
      { index: 1, cardId: 'strike-b', instanceId: 'inst-b' },
    ],
    destination: 'deck_top',
  });
});
