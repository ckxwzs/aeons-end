'use strict';

const crypto = require('node:crypto');
const engine = require('../aeons-end-engine/dist/engine.js');
const data = require('../aeons-end-engine/dist/data.js');
const replay = require('../aeons-end-engine/dist/engine/replay.js');
const { getNemesisRules } = require('../aeons-end-engine/dist/nemesis/registry.js');
const roomContent = require('./room-content.cjs');

const DIFFICULTIES = new Set(['beginner', 'standard', 'increased', 'extinction']);
const MAX_SETTLE_STEPS = 2000;
const MAX_DECISION_ANSWERS = 1000;

class AuthorityError extends Error {
  constructor(code, message, details = {}) {
    super(message || code);
    this.name = 'AuthorityError';
    this.code = code;
    Object.assign(this, details);
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonicalize(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const key of keys) {
      const item = value[key];
      if (item === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${canonicalize(item)}`);
    }
    return `{${parts.join(',')}}`;
  }
  throw new TypeError(`unsupported value: ${typeof value}`);
}

function requireState(state) {
  if (!isPlainObject(state) || !isPlainObject(state.game) || !isPlainObject(state.history) ||
    !Array.isArray(state.seats) || !Number.isInteger(state.seatCount) ||
    state.seats.length !== state.seatCount) {
    throw new AuthorityError('INVALID_STATE', 'state must be a match state created by createMatch');
  }
  return state;
}

function requireSeat(state, seatIndex) {
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= state.seatCount) {
    throw new AuthorityError('INVALID_SEAT', `seat index out of range: ${String(seatIndex)}`);
  }
  const seat = state.seats[seatIndex];
  if (!isPlainObject(seat) || typeof seat.playerId !== 'string') {
    throw new AuthorityError('INVALID_STATE', `seat ${seatIndex} is missing player metadata`);
  }
  return seat;
}

function seatIndexForPlayer(state, playerId) {
  return state.seats.findIndex((seat) => seat.playerId === playerId);
}

function isPlayerId(game, playerId) {
  return typeof playerId === 'string' && game.players.some((player) => player.id === playerId);
}

function exec(state, type, ...args) {
  return replay.execute(state.game, state.history, type, ...args);
}

function stopped(state) {
  const game = state.game;
  return Boolean(game.pendingDecision || game.pendingEffect || game.gameOver);
}

function describeResult(result) {
  if (typeof result === 'string') return result;
  if (Array.isArray(result)) return result.join('; ');
  if (result && typeof result === 'object') {
    if (result.message && typeof result.message.text === 'string') return result.message.text;
    if (typeof result.text === 'string') return result.text;
  }
  return 'Engine rejected action';
}

function ensureChanged(state, beforeJson, result) {
  if (JSON.stringify(state.game) === beforeJson) {
    throw new AuthorityError('ENGINE_REJECTED', describeResult(result));
  }
}

function decisionContinuationInfo(game) {
  return {
    preppedPhase: game.pendingEffect ? game.pendingEffect.preppedPhase : undefined,
    currentTurn: game.currentTurn,
    currentPhase: game.currentPhase,
  };
}

function enterMainPhase(state, playerId) {
  if (!isPlayerId(state.game, playerId)) return;
  exec(state, 'preppedEffects', playerId, 'casting_phase_end');
  if (stopped(state)) return;
  exec(state, 'inPlayEffects', playerId, 'casting_phase_end');
  if (stopped(state)) return;
  if (state.game.gameOver) return;
  exec(state, 'phase', 'main');
  exec(state, 'preppedEffects', playerId, 'main_phase');
}

function continueAfterDecision(state, info) {
  const game = state.game;
  if (game.gameOver) return;
  if (info.preppedPhase === 'casting_phase_end' && isPlayerId(game, game.currentTurn) &&
    game.currentPhase === 'casting') {
    enterMainPhase(state, game.currentTurn);
    return;
  }
  if (isPlayerId(game, game.currentTurn) && game.currentPhase === 'main' &&
    !game.pendingDecision && !game.pendingEffect) {
    exec(state, 'preppedEffects', game.currentTurn, 'main_phase');
  }
}

const COMMAND_MOVE_REASONS = {
  play: 'play',
  prep: 'prep_spell',
  cast: 'cast_spell',
  buy: 'buy',
  buySpecific: 'buy',
  developSupply: 'develop',
  developZone: 'develop',
  recall: 'recall',
  preppedCard: 'effect',
  preppedSpell: 'cast_spell',
  inPlay: 'effect',
  discardPower: 'discard',
  firethorn: 'gain',
  endTurn: 'discard_phase',
};

function moveReasonForCommand(command) {
  return COMMAND_MOVE_REASONS[command && command.type] || 'effect';
}

function settle(state) {
  for (let step = 0; step < MAX_SETTLE_STEPS; step += 1) {
    const game = state.game;
    if (game.gameOver) return;
    if (!game.pendingDecision && game.pendingEffect) {
      throw new AuthorityError('PENDING_EFFECT', 'Game has a pending effect without a pending decision');
    }
    if (game.pendingDecision) {
      if (game.pendingDecision.kind === 'await_card_motions') {
        const info = decisionContinuationInfo(game);
        exec(state, 'decide', game.pendingDecision.id, { kind: 'await_card_motions', accepted: true });
        if (!state.game.pendingDecision && !state.game.pendingEffect && !state.game.gameOver) {
          continueAfterDecision(state, info);
        }
        continue;
      }
      return;
    }
    if (!game.currentTurn) {
      exec(state, 'mageSetup');
      if (stopped(state)) continue;
      exec(state, 'startTurn');
      continue;
    }
    if (game.currentTurn === 'nemesis') {
      if (!game.nemesisResolution) {
        exec(state, 'startTurn');
        continue;
      }
      exec(state, 'advanceNemesis');
      continue;
    }
    const playerId = game.currentTurn;
    if (game.currentPhase === 'casting') {
      if (game.pendingCorruptionStartPlayerId === playerId) {
        exec(state, 'corruptions', playerId, 'turn_start');
        if (stopped(state)) continue;
        exec(state, 'finishCorruption', 'turn_start');
        continue;
      }
      if (engine.getCastableSpells(state.game, playerId).length === 0) {
        enterMainPhase(state, playerId);
        continue;
      }
      return;
    }
    if (game.currentPhase === 'main') {
      if (game.pendingCorruptionEndTurnPlayerId === playerId) {
        exec(state, 'finishCorruption', 'end_main');
        exec(state, 'phase', 'draw');
        continue;
      }
      return;
    }
    if (game.currentPhase === 'draw') {
      exec(state, 'draw', playerId);
      if (stopped(state)) continue;
      exec(state, 'checkEnd');
      if (state.game.gameOver) continue;
      exec(state, 'startTurn');
      continue;
    }
    throw new AuthorityError('UNSETTLED_STATE', `Unsupported phase: ${String(game.currentPhase)}`);
  }
  throw new AuthorityError('SETTLE_LIMIT', 'Automatic continuation exceeded the step limit');
}

function endTurnCommand(state, playerId) {
  const game = state.game;
  if (game.currentTurn !== playerId || game.currentPhase !== 'main' ||
    game.pendingDecision || game.pendingEffect || game.gameOver) {
    throw new AuthorityError('ILLEGAL_ACTION', 'End turn is not legal right now');
  }
  const player = engine.getPlayer(game, playerId);
  const hasTrackedInHandResolution = (player.corruptionsDrawnThisTurn ?? []).some((cardId) =>
    Boolean(game.nemesis.corruptionDeck) || data.getCard(cardId).resolveWhenInHand === true);
  if (hasTrackedInHandResolution && game.pendingCorruptionEndTurnPlayerId !== player.id) {
    exec(state, 'corruptions', player.id, 'end_main');
    if (stopped(state)) return;
    exec(state, 'finishCorruption', 'end_main');
  }
  if (state.game.gameOver) return;
  exec(state, 'phase', 'draw');
}

function tooManyChoices(kind) {
  return new AuthorityError('UNSUPPORTED_DECISION',
    `Decision kind ${kind} has too many legal choices to enumerate`,
    { kind, unsupportedKinds: [kind] });
}

function combinationSelections(items, min, max, kind) {
  const upper = Math.min(Math.max(0, max), items.length);
  const lower = Math.max(0, min);
  if (lower > upper) return [];
  const results = [];
  function add(chosen) {
    results.push(chosen.slice());
    if (results.length > MAX_DECISION_ANSWERS) {
      throw tooManyChoices(kind);
    }
  }
  function walk(start, chosen) {
    if (chosen.length >= lower) add(chosen);
    if (chosen.length >= upper) return;
    for (let index = start; index < items.length; index += 1) {
      chosen.push(items[index]);
      walk(index + 1, chosen);
      chosen.pop();
    }
  }
  walk(0, []);
  return results;
}

function enabledCandidates(candidates) {
  return Array.isArray(candidates) ? candidates.filter((item) => item && item.disabled !== true) : [];
}

function enabledCollectiveCandidates(candidates) {
  return Array.isArray(candidates)
    ? candidates.filter((item) => item && item.choice && item.choice.disabled !== true)
    : [];
}

// Collect each Mage's contribution privately. Only the combined answer is an engine command.
function collectiveRound(state, decision) {
  const candidates = enabledCollectiveCandidates(decision.candidates);
  const selected = state.collective?.selected ?? [];
  const remaining = candidates.filter(item => !state.collective?.answered.includes(item.playerId));
  const owner = remaining[0]?.playerId;
  const own = remaining.filter(item => item.playerId === owner);
  const min = Math.max(0, decision.min - selected.length - (remaining.length - own.length));
  const max = Math.min(own.length, decision.max - selected.length);
  return { owner, own, min, max, selected, remaining };
}

function distributeCardSelections(decision, game) {
  const cards = Array.isArray(decision.cards) ? decision.cards : [];
  const instanceIds = cards.map((card) => card && card.instanceId);
  if (instanceIds.some((id) => typeof id !== 'string' || id.length === 0) ||
    new Set(instanceIds).size !== instanceIds.length) {
    return [];
  }
  const players = [];
  for (const playerId of Array.isArray(decision.players) ? decision.players : []) {
    if (isPlayerId(game, playerId) && !players.includes(playerId)) players.push(playerId);
  }
  if (cards.length > 0 && players.length === 0) return [];
  let total = 1;
  for (let index = 0; index < cards.length; index += 1) {
    total *= players.length;
    if (total > MAX_DECISION_ANSWERS) throw tooManyChoices(decision.kind);
  }
  const results = [];
  const assignments = [];
  function walk(index) {
    if (index === cards.length) {
      results.push({ kind: 'distribute_cards', assignments: assignments.map((item) => ({ ...item })) });
      return;
    }
    for (const playerId of players) {
      assignments.push({ instanceId: cards[index].instanceId, playerId });
      walk(index + 1);
      assignments.pop();
    }
  }
  walk(0);
  return results;
}

function permutationSelections(items, kind) {
  let total = 1;
  for (let count = 2; count <= items.length; count += 1) {
    total *= count;
    if (total > MAX_DECISION_ANSWERS) throw tooManyChoices(kind);
  }
  const results = [];
  const used = new Array(items.length).fill(false);
  const order = [];
  function walk() {
    if (order.length === items.length) {
      results.push(order.slice());
      return;
    }
    for (let index = 0; index < items.length; index += 1) {
      if (used[index]) continue;
      used[index] = true;
      order.push(items[index]);
      walk();
      order.pop();
      used[index] = false;
    }
  }
  walk();
  return results;
}

function reorderTurnOrderSelections(decision) {
  const cards = Array.isArray(decision.cards) ? decision.cards : [];
  const indexes = cards.map((card) => card && card.index);
  if (indexes.some((index) => !Number.isInteger(index)) || new Set(indexes).size !== indexes.length) {
    return [];
  }
  return permutationSelections(indexes, decision.kind)
    .map((order) => ({ kind: 'reorder_turn_order', order }));
}

const HIDDEN_DECK_CARD = 'unknown';

function deckCardIsRevealed(game, playerId, index) {
  const player = game && Array.isArray(game.players)
    ? game.players.find((candidate) => candidate && candidate.id === playerId)
    : undefined;
  if (!player || !Array.isArray(player.deck) || player.deck[index] === undefined) return false;
  const instanceId = Array.isArray(player.deckInstanceIds) ? player.deckInstanceIds[index] : undefined;
  if (typeof instanceId !== 'string') return false;
  return game.cardInstanceStates?.[instanceId]?.revealed === true;
}

function selectCardsDeckOwnerId(game, decision) {
  if (isPlayerId(game, decision.ownerId)) return decision.ownerId;
  const pending = game.pendingEffect;
  if (!isPlainObject(pending)) return undefined;
  if (isPlayerId(game, pending.effectPlayerId)) return pending.effectPlayerId;
  if (isPlayerId(game, pending.sourcePlayerId)) return pending.sourcePlayerId;
  if (pending.awaiting && isPlayerId(game, pending.awaiting.playerId)) return pending.awaiting.playerId;
  return undefined;
}

function hiddenDeckCandidateIndexes(game, decision) {
  if (!decision || decision.kind !== 'select_cards' || decision.reorderable !== true) return null;
  const candidates = Array.isArray(decision.candidates) ? decision.candidates : [];
  const deckCandidates = candidates.filter((candidate) =>
    candidate && candidate.zone === 'deck' && Number.isInteger(candidate.index));
  if (deckCandidates.length === 0) return null;
  const ownerId = selectCardsDeckOwnerId(game, decision);
  if (!ownerId) return null;
  const hidden = new Set();
  for (const candidate of deckCandidates) {
    if (!deckCardIsRevealed(game, ownerId, candidate.index)) hidden.add(candidate.index);
  }
  return hidden;
}

function redactHiddenDeckChoice(choice, hidden) {
  if (!isPlainObject(choice) || choice.zone !== 'deck' || !hidden.has(choice.index)) return choice;
  return { zone: 'deck', index: choice.index, cardId: HIDDEN_DECK_CARD };
}

function redactHiddenDeckAnswer(answer, hidden) {
  if (!isPlainObject(answer) || answer.kind !== 'select_cards') return answer;
  const redacted = { ...answer };
  if (Array.isArray(answer.choices)) {
    redacted.choices = answer.choices.map((choice) => redactHiddenDeckChoice(choice, hidden));
  }
  if (Array.isArray(answer.order)) {
    redacted.order = answer.order.map((choice) => redactHiddenDeckChoice(choice, hidden));
  }
  return redacted;
}

const HIDDEN_PREPPED_CARD = 'unknown';

function preppedSpellIsFaceDown(game, choice) {
  if (!isPlainObject(choice) || typeof choice.playerId !== 'string' ||
    !Number.isInteger(choice.breachIndex) || !Number.isInteger(choice.spellIndex)) return false;
  const player = Array.isArray(game?.players)
    ? game.players.find((candidate) => candidate && candidate.id === choice.playerId)
    : undefined;
  if (!player || !Array.isArray(player.breaches)) return false;
  const breach = player.breaches.find((candidate) =>
    candidate && candidate.index === choice.breachIndex);
  if (!breach || !Array.isArray(breach.prepSpells)) return false;
  if (choice.spellIndex < 0 || choice.spellIndex >= breach.prepSpells.length) return false;
  if (typeof breach.prepSpells[choice.spellIndex] !== 'string') return false;
  return Array.isArray(breach.preppedSpellFaceDown) &&
    breach.preppedSpellFaceDown[choice.spellIndex] === true;
}

function redactPreppedSpellChoice(game, choice) {
  if (!preppedSpellIsFaceDown(game, choice)) return choice;
  const redacted = {
    playerId: choice.playerId,
    breachIndex: choice.breachIndex,
    spellIndex: choice.spellIndex,
    cardId: HIDDEN_PREPPED_CARD,
  };
  if (Number.isInteger(choice.partnerBreachIndex)) {
    redacted.partnerBreachIndex = choice.partnerBreachIndex;
  }
  return redacted;
}

function redactPreppedSpellAnswer(game, answer) {
  if (!isPlainObject(answer)) return answer;
  if (answer.kind === 'select_prepped_spell') {
    if (!isPlainObject(answer.choice)) return answer;
    const choice = redactPreppedSpellChoice(game, answer.choice);
    return choice === answer.choice ? answer : { ...answer, choice };
  }
  if (answer.kind === 'select_prepped_spells') {
    if (!Array.isArray(answer.choices)) return answer;
    const choices = answer.choices.map((choice) => redactPreppedSpellChoice(game, choice));
    return choices.every((choice, index) => choice === answer.choices[index])
      ? answer
      : { ...answer, choices };
  }
  return answer;
}

function preppedSpellSelections(decision) {
  const candidates = Array.isArray(decision.candidates) ? decision.candidates : [];
  const required = Array.isArray(decision.requiredChoices) ? decision.requiredChoices : [];
  const keyOf = (choice) =>
    `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`;
  const requiredKeys = new Set(required.map(keyOf));
  const remaining = candidates.filter((choice) => !requiredKeys.has(keyOf(choice)));
  const minExtra = Math.max(0, decision.min - required.length);
  const maxExtra = Math.max(minExtra, decision.max - required.length);
  return combinationSelections(remaining, minExtra, maxExtra, decision.kind)
    .map((extra) => ({ kind: 'select_prepped_spells', choices: [...required, ...extra] }));
}

const DECISION_BUILDERS = {
  choose_one(decision) {
    return enabledCandidates(decision.options)
      .map((option) => ({ kind: 'choose_one', optionId: option.id }));
  },
  choose_optional(decision) {
    const answers = [];
    if (!decision.accept || decision.accept.disabled !== true) {
      answers.push({ kind: 'choose_optional', accepted: true });
    }
    if (!decision.skip || decision.skip.disabled !== true) {
      answers.push({ kind: 'choose_optional', accepted: false });
    }
    return answers;
  },
  choose_token_amount(decision) {
    const answers = [];
    const min = Math.max(0, decision.minAmount ?? 0);
    const max = decision.maxAmount ?? min;
    for (let amount = min; amount <= max; amount += 1) {
      answers.push({ kind: 'choose_token_amount', amount });
    }
    return answers;
  },
  select_cards(decision) {
    const candidates = enabledCandidates(decision.candidates);
    const combinations = combinationSelections(candidates, decision.min, decision.max, decision.kind);
    if (decision.reorderable !== true) {
      return combinations.map((choices) => ({ kind: 'select_cards', choices }));
    }
    const orders = permutationSelections(candidates, decision.kind);
    if (combinations.length * orders.length > MAX_DECISION_ANSWERS) throw tooManyChoices(decision.kind);
    const answers = [];
    for (const choices of combinations) {
      for (const order of orders) answers.push({ kind: 'select_cards', choices, order });
    }
    return answers;
  },
  select_collective_cards(decision) {
    const candidates = enabledCollectiveCandidates(decision.candidates);
    return combinationSelections(candidates, decision.min, decision.max, decision.kind)
      .map((choices) => ({ kind: 'select_collective_cards', choices }));
  },
  select_breach(decision) {
    return (decision.candidates ?? []).map((choice) => ({ kind: 'select_breach', choice }));
  },
  select_conjure_breach(decision) {
    const answers = (decision.candidates ?? [])
      .map((choice) => ({ kind: 'select_conjure_breach', choice }));
    answers.push({ kind: 'select_conjure_breach', choice: null });
    return answers;
  },
  distribute_cards(decision, game) {
    return distributeCardSelections(decision, game);
  },
  reorder_turn_order(decision) {
    return reorderTurnOrderSelections(decision);
  },
  select_exhaust_breach(decision) {
    return (decision.candidates ?? []).map((choice) => ({ kind: 'select_exhaust_breach', choice }));
  },
  select_prepped_spell(decision) {
    const answers = (decision.candidates ?? [])
      .map((choice) => ({ kind: 'select_prepped_spell', choice }));
    if (decision.allowSkip) answers.push({ kind: 'select_prepped_spell', choice: null });
    return answers;
  },
  select_prepped_spells(decision) {
    return preppedSpellSelections(decision);
  },
  select_life_target(decision) {
    return (decision.targets ?? []).map((target) => ({ kind: 'select_life_target', target }));
  },
  select_player_target(decision) {
    return (decision.targets ?? []).map((target) => ({ kind: 'select_player_target', target }));
  },
  select_damage_target(decision) {
    return (decision.targets ?? []).map((target) => ({ kind: 'select_damage_target', target }));
  },
  allocate_divided_damage(decision, game) {
    const allocation = game.pendingEffect && game.pendingEffect.dividedDamageAllocation;
    if (!allocation) return [];
    const answers = [];
    const amounts = allocation.amounts ?? {};
    for (const target of decision.targets ?? []) {
      if (allocation.remaining > 0) {
        answers.push({ kind: 'allocate_divided_damage', action: 'add', targetId: target.id });
      }
      if ((amounts[target.id] ?? 0) > 0) {
        answers.push({ kind: 'allocate_divided_damage', action: 'remove', targetId: target.id });
      }
    }
    const assigned = Object.values(amounts).reduce((sum, amount) => sum + amount, 0);
    if (allocation.remaining === 0 && assigned === allocation.total) {
      answers.push({ kind: 'allocate_divided_damage', action: 'confirm' });
    }
    return answers;
  },
  confirm_oracle_nemesis_damage_target() {
    return [
      { kind: 'confirm_oracle_nemesis_damage_target', accepted: true },
      { kind: 'confirm_oracle_nemesis_damage_target', accepted: false },
    ];
  },
  select_market_pile(decision) {
    return (decision.candidates ?? [])
      .map((choice) => ({ kind: 'select_market_pile', choice }));
  },
  select_setup_devour_pile(decision) {
    return (decision.candidates ?? [])
      .map((choice) => ({ kind: 'select_setup_devour_pile', choice }));
  },
  select_setup_exiled_pile(decision) {
    return (decision.candidates ?? [])
      .map((choice) => ({ kind: 'select_setup_exiled_pile', choice }));
  },
  select_setup_supply_replacement(decision) {
    return (decision.candidates ?? [])
      .map((choice) => ({ kind: 'select_setup_supply_replacement', choice }));
  },
  select_turn_order_card(decision) {
    return (decision.cards ?? []).map((choice) => ({ kind: 'select_turn_order_card', choice }));
  },
  confirm_turn_order_reveal() {
    return [{ kind: 'confirm_turn_order_reveal', accepted: true }];
  },
  confirm_nemesis_draw() {
    return [{ kind: 'confirm_nemesis_draw', accepted: true }];
  },
  confirm_nemesis_effect() {
    return [{ kind: 'confirm_nemesis_effect', accepted: true }];
  },
  confirm_revealed_card() {
    return [{ kind: 'confirm_revealed_card', accepted: true }];
  },
  choose_turn_order_position() {
    return [
      { kind: 'choose_turn_order_position', position: 'top' },
      { kind: 'choose_turn_order_position', position: 'bottom' },
    ];
  },
  confirm_prepped_effect() {
    return [{ kind: 'confirm_prepped_effect', accepted: true }];
  },
  confirm_player_card_effect() {
    return [{ kind: 'confirm_player_card_effect', accepted: true }];
  },
  place_specific_deck_card(decision) {
    const answers = [];
    for (const card of decision.cards ?? []) {
      for (const placement of ['top', 'bottom']) {
        answers.push({
          kind: 'place_specific_deck_card',
          cardId: card.cardId,
          placement,
          slot: card.slot,
        });
      }
    }
    return answers;
  },
};

const SUPPORTED_DECISION_KINDS = Object.keys(DECISION_BUILDERS).sort();

function assertSupportedDecision(decision) {
  const kind = decision && decision.kind;
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(DECISION_BUILDERS, kind)) {
    throw new AuthorityError('UNSUPPORTED_DECISION',
      `Unsupported pending decision kind: ${String(kind)}. Supported kinds: ${SUPPORTED_DECISION_KINDS.join(', ')}`,
      { kind, unsupportedKinds: [kind], supportedKinds: SUPPORTED_DECISION_KINDS });
  }
}

function decisionAnswers(game, decision) {
  assertSupportedDecision(decision);
  return DECISION_BUILDERS[decision.kind](decision, game);
}

function pendingAwaitingKind(game) {
  const pending = game.pendingEffect;
  return isPlainObject(pending) && isPlainObject(pending.awaiting)
    ? pending.awaiting.kind : undefined;
}

function pendingActorPlayerId(game, preference) {
  const pending = game.pendingEffect;
  if (!isPlainObject(pending)) return undefined;
  const keys = preference === 'source'
    ? ['sourcePlayerId', 'effectPlayerId']
    : ['effectPlayerId', 'sourcePlayerId'];
  for (const key of keys) {
    if (isPlayerId(game, pending[key])) return pending[key];
  }
  return undefined;
}

function uniqueCandidatePlayerId(game, decision) {
  const candidateOwnerIds = new Set();
  for (const key of ['candidates', 'targets', 'cards']) {
    const list = decision[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item && isPlayerId(game, item.playerId)) candidateOwnerIds.add(item.playerId);
    }
  }
  return candidateOwnerIds.size === 1 ? [...candidateOwnerIds][0] : undefined;
}

// Most decisions are made by the Mage resolving the effect. Some rules
// explicitly hand a follow-up choice to the affected Mage instead.
function selectBreachChooserPlayerId(game, decision) {
  const pending = game.pendingEffect;
  const awaiting = pendingAwaitingKind(game);
  if (awaiting === 'focus_breach_all_players') {
    return uniqueCandidatePlayerId(game, decision) ?? pendingActorPlayerId(game);
  }
  if (awaiting === 'destroy_breach' || awaiting === 'destroy_breach_of_any_player') {
    if (isPlainObject(pending) && isPlayerId(game, pending.selectedActionPlayerId)) {
      return pending.selectedActionPlayerId;
    }
    return uniqueCandidatePlayerId(game, decision) ?? pendingActorPlayerId(game);
  }
  return pendingActorPlayerId(game);
}

function preppedSpellChooserPlayerId(game) {
  const preference = pendingAwaitingKind(game) === 'cast_prepped_spell' ? 'source' : 'effect';
  return pendingActorPlayerId(game, preference);
}

function inferDecisionOwnerPlayerId(game, decision) {
  if (isPlayerId(game, decision.ownerId)) return decision.ownerId;
  if (isPlayerId(game, decision.playerId)) return decision.playerId;
  if (decision.kind === 'select_conjure_breach') {
    const conjured = game.pendingEffect && game.pendingEffect.conjuredCard;
    if (conjured && isPlayerId(game, conjured.playerId) &&
      (conjured.cardId === undefined || conjured.cardId === decision.cardId)) {
      return conjured.playerId;
    }
  }
  if (decision.kind === 'reorder_turn_order') {
    const pending = game.pendingEffect;
    if (pending && isPlayerId(game, pending.sourcePlayerId)) return pending.sourcePlayerId;
    if (pending && isPlayerId(game, pending.effectPlayerId)) return pending.effectPlayerId;
  }
  if (decision.kind === 'select_breach') {
    const chooser = selectBreachChooserPlayerId(game, decision);
    if (chooser) return chooser;
  }
  if (decision.kind === 'select_prepped_spell' || decision.kind === 'select_prepped_spells') {
    const chooser = preppedSpellChooserPlayerId(game);
    if (chooser) return chooser;
  }
  const actor = pendingActorPlayerId(game);
  if (actor) return actor;
  const candidateOwner = uniqueCandidatePlayerId(game, decision);
  if (candidateOwner) return candidateOwner;
  if (isPlayerId(game, game.currentTurn)) return game.currentTurn;
  return game.players[0] ? game.players[0].id : undefined;
}

function canUseAbility(game, player) {
  if (!player || player.charge < player.chargeThreshold) return false;
  if (!engine.canActivateAbilityDuringMain(game, player.id)) return false;
  const definition = data.MAGES[player.mageType];
  if (!definition || !Array.isArray(definition.abilityEffects) || definition.abilityEffects.length === 0 ||
    definition.abilityTrigger?.kind !== 'main_phase') return false;
  if (definition.abilityEffects.some((effect) => effect.kind === 'cast_prepped_spell') &&
    engine.getPreppedSpellChoices(game).length === 0) return false;
  return true;
}

function canBuySpecificPile(game, player) {
  const pileKind = data.getNemesisDefinition(game.nemesis.definitionId)?.specificPileKind;
  if (pileKind !== 'devoured' && pileKind !== 'exiled') return false;
  const cardId = game.nemesis.strikeDeck && game.nemesis.strikeDeck[0];
  if (!cardId) return false;
  const card = data.getCard(cardId);
  const spendType = card.type === 'gem' ? 'gem'
    : card.type === 'spell' ? 'spell'
    : card.type === 'relic' ? 'relic' : 'general';
  const cost = card.cost + (pileKind === 'exiled' ? 1 : 0);
  return engine.getSpendableAether(player, spendType) >= cost;
}

function firethornCardIdFor(game, player) {
  if (!player || player.mageType !== 'inco') return null;
  const cardId = player.specificDeck && player.specificDeck[0];
  if (typeof cardId !== 'string' || cardId.length === 0) return null;
  const card = data.getCard(cardId);
  const spendType = card.type === 'gem' || card.type === 'spell' || card.type === 'relic'
    ? card.type
    : 'gain';
  return engine.getSpendableAether(player, spendType) >= 5 ? cardId : null;
}

function activeSubBoardPlacement(game) {
  const definition = data.getNemesisDefinition(game.nemesis.definitionId);
  const rules = getNemesisRules(definition?.rulesModuleId ?? game.nemesis.definitionId);
  return rules?.subBoard?.placement ?? null;
}

function pushUniqueAction(actions, seen, action) {
  let key;
  try {
    key = `${action.type}:${canonicalize(action.args)}`;
  } catch {
    return;
  }
  if (seen.has(key)) return;
  seen.add(key);
  actions.push(action);
}

function actionsFor(state, seatIndex) {
  requireState(state);
  const seat = requireSeat(state, seatIndex);
  const game = clone(state.game);
  if (game.gameOver) return [];
  if (!game.pendingDecision && game.pendingEffect) {
    throw new AuthorityError('PENDING_EFFECT', 'Game has a pending effect without a pending decision');
  }
  if (game.pendingDecision) {
    const decision = game.pendingDecision;
    assertSupportedDecision(decision);
    const collective = decision.kind === 'select_collective_cards' ? collectiveRound(state, decision) : null;
    const ownerId = collective?.owner ?? inferDecisionOwnerPlayerId(game, decision);
    if (seatIndexForPlayer(state, ownerId) !== seatIndex) return [];
    const local = collective ? { ...decision, candidates: collective.own, min: collective.min, max: collective.max } : decision;
    return decisionAnswers(game, local)
      .map((answer) => ({ type: 'decide', args: [decision.id, clone(answer)] }));
  }
  if (!game.currentTurn) {
    throw new AuthorityError('UNSETTLED_STATE', 'Match has not started a turn');
  }
  if (game.currentTurn === 'nemesis') {
    throw new AuthorityError('UNSETTLED_STATE', 'Nemesis turn is not settled');
  }
  const activeSeat = seatIndexForPlayer(state, game.currentTurn);
  if (activeSeat < 0) {
    throw new AuthorityError('UNSETTLED_STATE', `Current turn player is not seated: ${game.currentTurn}`);
  }
  const player = engine.getPlayer(game, seat.playerId);
  if (!player) {
    throw new AuthorityError('INVALID_STATE', `Seat ${seatIndex} player is not in the game`);
  }
  const actions = [];
  if (game.currentPhase === 'casting') {
    if (seatIndex === activeSeat) {
      const castable = engine.getCastableSpells(game, player.id);
      for (const spell of castable) {
        actions.push({ type: 'cast', args: [player.id, spell.breachIndex, spell.spellIndex] });
      }
      if (castable.every((spell) => !spell.mustCast)) {
        actions.push({ type: 'main', args: [player.id] });
      }
    }
    return actions;
  }
  if (game.currentPhase !== 'main') {
    throw new AuthorityError('UNSETTLED_STATE', `Phase ${String(game.currentPhase)} is not actionable`);
  }
  if (seatIndex === activeSeat) {
    for (let handIndex = 0; handIndex < player.hand.length; handIndex += 1) {
      const cardId = player.hand[handIndex];
      const card = data.getCard(cardId);
      if (card.type === 'gem' || card.type === 'relic' || card.type === 'treasure') {
        actions.push({ type: 'play', args: [player.id, cardId, handIndex] });
      }
      if (card.type === 'spell') {
        const seenBreaches = new Set();
        for (const breachIndex of engine.getSpellBreachTargets(game, player.id, cardId)) {
          if (seenBreaches.has(breachIndex)) continue;
          seenBreaches.add(breachIndex);
          actions.push({ type: 'prep', args: [player.id, cardId, breachIndex, handIndex] });
        }
      }
    }
    for (const buyable of engine.getBuyableCards(game)) {
      if (buyable.affordable && buyable.remaining > 0) {
        actions.push({ type: 'buy', args: [player.id, buyable.pileIndex] });
      }
    }
    if (canBuySpecificPile(game, player)) {
      actions.push({ type: 'buySpecific', args: [player.id] });
    }
    for (const develop of engine.getDevelopActions(game, player.id)) {
      actions.push({
        type: develop.source === 'supply' ? 'developSupply' : 'developZone',
        args: [player.id, develop.index, develop.cardId],
      });
    }
    for (const recall of engine.getRecallActions(game, player.id)) {
      actions.push({ type: 'recall', args: [player.id, recall.discardIndex, recall.cardId] });
    }
    const firethornCardId = firethornCardIdFor(game, player);
    if (firethornCardId) {
      actions.push({ type: 'firethorn', args: [player.id, firethornCardId] });
    }
    const placement = activeSubBoardPlacement(game);
    if (placement) {
      for (const regionId of placement.regionIds) {
        if (engine.canPlaceNemesisSubBoardToken(game, player.id, placement.tokenId, regionId)) {
          actions.push({ type: 'placeToken', args: [player.id, placement.tokenId, regionId] });
        }
      }
    }
    if (engine.canGainCharge(game, player.id, 1)) {
      actions.push({ type: 'charge', args: [player.id, 1] });
    }
    const breachAether = engine.getSpendableAether(player, 'breach');
    for (const breach of player.breaches) {
      if (breach.present === false) continue;
      const costs = engine.getBreachActionCosts(game, player.id, breach.index);
      if (!costs) continue;
      if (!breach.opened && breach.focusCount < breach.focusToOpen && costs.focus <= breachAether) {
        actions.push({ type: 'focus', args: [player.id, breach.index] });
      }
      if (!breach.opened && costs.open <= breachAether) {
        actions.push({ type: 'open', args: [player.id, breach.index] });
      }
    }
    const seen = new Set();
    for (const action of engine.getPreppedCardActions(game, player.id)) {
      if (action.kind === 'return_card_to_hand') {
        for (const choice of action.choices) {
          pushUniqueAction(actions, seen, { type: 'preppedCard', args: [player.id, clone(choice)] });
        }
      } else if (action.kind === 'activate_effect') {
        pushUniqueAction(actions, seen, {
          type: 'preppedSpell',
          args: [player.id, action.breachIndex, action.spellIndex],
        });
      }
    }
    for (const owner of game.players) {
      for (const action of engine.getPlayerCardInPlayActions(game, owner.id)) {
        pushUniqueAction(actions, seen, { type: 'inPlay', args: [owner.id, action.cardIndex] });
      }
    }
    for (const action of engine.getNemesisDiscardActions(game, player.id)) {
      pushUniqueAction(actions, seen, { type: 'discardPower', args: [player.id, action.instanceId] });
    }
    actions.push({ type: 'endTurn', args: [player.id] });
  }
  if (canUseAbility(game, player)) {
    actions.push({ type: 'ability', args: [player.id] });
  }
  return actions;
}

function projectActions(state, seatIndex) {
  const actions = actionsFor(state, seatIndex);
  const decision = state.game && state.game.pendingDecision;
  const hidden = hiddenDeckCandidateIndexes(state.game, decision);
  const hiddenPrepped = decision && (
    decision.kind === 'select_prepped_spell' || decision.kind === 'select_prepped_spells');
  if ((!hidden || hidden.size === 0) && !hiddenPrepped) return actions;
  return actions.map((action) => {
    if (action.type !== 'decide') return action;
    let answer = action.args[1];
    if (hidden && hidden.size > 0) answer = redactHiddenDeckAnswer(answer, hidden);
    if (hiddenPrepped) answer = redactPreppedSpellAnswer(state.game, answer);
    return answer === action.args[1]
      ? action
      : { ...action, args: [action.args[0], answer] };
  });
}

function normalizePreppedSpellChoice(decision, choice) {
  if (!isPlainObject(choice)) return choice;
  const candidates = Array.isArray(decision.candidates) ? decision.candidates : [];
  // Resolve choices by slot only; submitted card identity must not probe hidden spells.
  const candidate = candidates.find((item) =>
    item &&
    item.playerId === choice.playerId &&
    item.breachIndex === choice.breachIndex &&
    item.spellIndex === choice.spellIndex);
  return candidate ? clone(candidate) : choice;
}

function normalizePreppedSpellAnswer(decision, answer) {
  if (!isPlainObject(answer)) return answer;
  if (answer.kind === 'select_prepped_spell') {
    if (!isPlainObject(answer.choice)) return answer;
    const choice = normalizePreppedSpellChoice(decision, answer.choice);
    return choice === answer.choice ? answer : { ...answer, choice };
  }
  if (answer.kind === 'select_prepped_spells') {
    if (!Array.isArray(answer.choices)) return answer;
    let changed = false;
    const choices = answer.choices.map((choice) => {
      const normalized = normalizePreppedSpellChoice(decision, choice);
      if (normalized !== choice) changed = true;
      return normalized;
    });
    return changed ? { ...answer, choices } : answer;
  }
  return answer;
}

function normalizeDecisionCommand(state, command) {
  if (!isPlainObject(command) || command.type !== 'decide' || !Array.isArray(command.args) ||
    command.args.length !== 2) {
    return command;
  }
  const decision = state.game && state.game.pendingDecision;
  if (!decision) return command;
  const answer = command.args[1];
  if (decision.kind === 'select_prepped_spell' || decision.kind === 'select_prepped_spells') {
    const normalized = normalizePreppedSpellAnswer(decision, answer);
    return normalized === answer
      ? command
      : { ...command, args: [command.args[0], normalized] };
  }
  if (decision.kind !== 'select_cards' || decision.reorderable !== true) return command;
  if (!isPlainObject(answer) || answer.kind !== 'select_cards') return command;
  const candidates = Array.isArray(decision.candidates) ? decision.candidates : [];
  // Resolve deck choices by position only; submitted face data must not reveal hidden cards.
  const restore = (choice) => {
    if (!isPlainObject(choice) || choice.zone !== 'deck' || !Number.isInteger(choice.index)) return choice;
    const candidate = candidates.find((item) =>
      item && item.zone === 'deck' && item.index === choice.index);
    return candidate ? clone(candidate) : choice;
  };
  let changed = false;
  const normalized = { ...answer };
  if (Array.isArray(answer.choices)) {
    const choices = answer.choices.map(restore);
    if (choices.some((choice, index) => choice !== answer.choices[index])) changed = true;
    normalized.choices = choices;
  }
  if (Array.isArray(answer.order)) {
    const order = answer.order.map(restore);
    if (order.some((choice, index) => choice !== answer.order[index])) changed = true;
    normalized.order = order;
  }
  if (!changed) return command;
  return { ...command, args: [command.args[0], normalized] };
}

function executeCommand(state, seatIndex, command) {
  const seat = state.seats[seatIndex];
  // In-play commands identify the card owner. The active seat must have the exact action in actionsFor.
  const playerId = command.type === 'inPlay' ? state.game.currentTurn : command.args[0];
  if (command.type !== 'decide' && playerId !== seat.playerId) {
    throw new AuthorityError('ILLEGAL_ACTION', 'Command player does not match seat');
  }
  switch (command.type) {
    case 'play': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'play', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'prep': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'prep', ...command.args);
      ensureChanged(state, before, result);
      if (!state.game.pendingDecision && !state.game.pendingEffect && !state.game.gameOver &&
        isPlayerId(state.game, state.game.currentTurn) && state.game.currentPhase === 'main') {
        exec(state, 'preppedEffects', state.game.currentTurn, 'main_phase');
      }
      return;
    }
    case 'cast': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'cast', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'buy': {
      const result = exec(state, 'buy', ...command.args);
      if (!result || result.ok !== true) throw new AuthorityError('ENGINE_REJECTED', describeResult(result));
      return;
    }
    case 'charge': {
      const result = exec(state, 'charge', ...command.args);
      if (!result || result.ok !== true) throw new AuthorityError('ENGINE_REJECTED', describeResult(result));
      return;
    }
    case 'focus': {
      const result = exec(state, 'focus', ...command.args);
      if (!result || result.ok !== true) throw new AuthorityError('ENGINE_REJECTED', describeResult(result));
      return;
    }
    case 'open': {
      const result = exec(state, 'open', ...command.args);
      if (!result || result.ok !== true) throw new AuthorityError('ENGINE_REJECTED', describeResult(result));
      return;
    }
    case 'ability': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'ability', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'preppedCard': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'preppedCard', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'preppedSpell': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'preppedSpell', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'inPlay': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'inPlay', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'discardPower': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'discardPower', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'buySpecific': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'buySpecific', ...command.args);
      ensureChanged(state, before, result);
      return;
    }
    case 'developSupply': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'developSupply', playerId, command.args[1]);
      ensureChanged(state, before, result);
      return;
    }
    case 'developZone': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'developZone', playerId, command.args[1]);
      ensureChanged(state, before, result);
      return;
    }
    case 'recall': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'recall', playerId, command.args[1]);
      ensureChanged(state, before, result);
      return;
    }
    case 'firethorn': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'firethorn', playerId);
      ensureChanged(state, before, result);
      return;
    }
    case 'placeToken': {
      const before = JSON.stringify(state.game);
      const result = exec(state, 'placeToken', playerId, command.args[1], command.args[2]);
      ensureChanged(state, before, result);
      return;
    }
    case 'main': {
      const game = state.game;
      if (game.currentTurn !== playerId || game.currentPhase !== 'casting' ||
        game.pendingDecision || game.pendingEffect || game.gameOver) {
        throw new AuthorityError('ILLEGAL_ACTION', 'Main phase transition is not legal right now');
      }
      const mustCast = engine.getCastableSpells(game, playerId).filter((spell) => spell.mustCast);
      if (mustCast.length > 0) {
        throw new AuthorityError('ILLEGAL_ACTION', 'Mandatory spells must be cast first');
      }
      enterMainPhase(state, playerId);
      return;
    }
    case 'endTurn': {
      endTurnCommand(state, playerId);
      return;
    }
    case 'decide': {
      const [decisionId, answer] = command.args;
      const info = decisionContinuationInfo(state.game);
      const before = JSON.stringify(state.game);
      const result = exec(state, 'decide', decisionId, answer);
      ensureChanged(state, before, result);
      if (!state.game.pendingDecision && !state.game.pendingEffect && !state.game.gameOver) {
        continueAfterDecision(state, info);
      }
      return;
    }
    default:
      throw new AuthorityError('INVALID_COMMAND', `Unsupported command type: ${String(command.type)}`);
  }
}

function apply(state, seatIndex, command) {
  requireState(state);
  requireSeat(state, seatIndex);
  if (!isPlainObject(command)) {
    throw new AuthorityError('INVALID_COMMAND', 'command must be an object with type and args');
  }
  const keys = Object.keys(command).sort();
  if (keys.length !== 2 || keys[0] !== 'args' || keys[1] !== 'type' || typeof command.type !== 'string' ||
    !Array.isArray(command.args)) {
    throw new AuthorityError('INVALID_COMMAND', 'command must contain exactly type and args');
  }
  const normalizedCommand = normalizeDecisionCommand(state, command);
  let commandCanon;
  try {
    commandCanon = canonicalize(normalizedCommand.args);
  } catch {
    throw new AuthorityError('INVALID_COMMAND', 'command args must be JSON-serializable');
  }
  const legal = actionsFor(state, seatIndex);
  let matched = null;
  for (const action of legal) {
    if (action.type !== normalizedCommand.type) continue;
    let actionCanon;
    try {
      actionCanon = canonicalize(action.args);
    } catch {
      continue;
    }
    if (actionCanon === commandCanon) {
      matched = action;
      break;
    }
  }
  if (!matched) {
    throw new AuthorityError('ILLEGAL_ACTION', `Command is not legal for seat ${seatIndex}: ${command.type}`);
  }
  const next = clone(state);
  const actionSeq = (Number.isInteger(next.actionSeq) ? next.actionSeq : 0) + 1;
  next.actionSeq = actionSeq;

  function runCommand(target, acceptedCommand) {
    const accepted = clone(acceptedCommand);
    if (accepted.type === 'decide' && target.game.pendingDecision?.kind === 'select_collective_cards') {
      const decision = target.game.pendingDecision;
      const round = collectiveRound(target, decision);
      const selected = [...round.selected, ...accepted.args[1].choices];
      if (selected.length < decision.max && round.remaining.length > round.own.length) {
        target.collective = { selected, answered: [...(target.collective?.answered ?? []), round.owner] };
        return { collectiveOnly: true };
      }
      accepted.args[1].choices = selected;
      delete target.collective;
    }
    executeCommand(target, seatIndex, accepted);
    settle(target);
    return { collectiveOnly: false };
  }

  let cardAction = {
    seq: actionSeq,
    actorSeat: seatIndex,
    events: [],
    feedback: { health: [], charge: [] },
  };
  try {
    if (matched.type === 'decide' && next.game.pendingDecision?.kind === 'select_collective_cards') {
      const result = runCommand(next, matched);
      if (!result.collectiveOnly) {
        const shadow = clone(state);
        shadow.history = undefined;
        const shadowHealthBefore = Array.isArray(shadow.game.healthChangeEvents)
          ? shadow.game.healthChangeEvents.length : 0;
        const shadowChargeBefore = Array.isArray(shadow.game.chargeGainEvents)
          ? shadow.game.chargeGainEvents.length : 0;
        const movement = engine.beginCardMoveTransaction(shadow.game, moveReasonForCommand(matched));
        let movementResult;
        try {
          runCommand(shadow, matched);
          movementResult = engine.finishCardMoveTransaction(movement);
        } catch (error) {
          engine.finishCardMoveTransaction(movement);
          throw error;
        }
        cardAction = {
          seq: actionSeq,
          actorSeat: seatIndex,
          events: movementResult.events.map((event) => clone(event)),
          feedback: {
            health: clone(Array.isArray(shadow.game.healthChangeEvents)
              ? shadow.game.healthChangeEvents.slice(shadowHealthBefore) : []),
            charge: clone(Array.isArray(shadow.game.chargeGainEvents)
              ? shadow.game.chargeGainEvents.slice(shadowChargeBefore) : []),
          },
        };
      }
    } else {
      const shadow = clone(state);
      shadow.history = undefined;
      const shadowHealthBefore = Array.isArray(shadow.game.healthChangeEvents)
        ? shadow.game.healthChangeEvents.length : 0;
      const shadowChargeBefore = Array.isArray(shadow.game.chargeGainEvents)
        ? shadow.game.chargeGainEvents.length : 0;
      const movement = engine.beginCardMoveTransaction(shadow.game, moveReasonForCommand(matched));
      let movementResult;
      try {
        runCommand(shadow, matched);
        movementResult = engine.finishCardMoveTransaction(movement);
      } catch (error) {
        engine.finishCardMoveTransaction(movement);
        throw error;
      }
      cardAction = {
        seq: actionSeq,
        actorSeat: seatIndex,
        events: movementResult.events.map((event) => clone(event)),
        feedback: {
          health: clone(Array.isArray(shadow.game.healthChangeEvents)
            ? shadow.game.healthChangeEvents.slice(shadowHealthBefore) : []),
          charge: clone(Array.isArray(shadow.game.chargeGainEvents)
            ? shadow.game.chargeGainEvents.slice(shadowChargeBefore) : []),
        },
      };
      runCommand(next, matched);
    }
    next.cardAction = cardAction;
  } catch (error) {
    if (error instanceof AuthorityError) throw error;
    throw new AuthorityError('APPLY_FAILED', error && error.message ? error.message : String(error));
  }
  return clone(next);
}

function createMatch(options, seed) {
  if (!isPlainObject(options)) {
    throw new AuthorityError('INVALID_OPTIONS', 'createMatch requires an options object');
  }
  const { mages, nemesis, difficulty, expansions } = options;
  let content = null;
  if (expansions !== undefined) {
    content = roomContent.resolveContent(expansions);
    if (!content) {
      throw new AuthorityError('INVALID_EXPANSIONS', 'expansions must be a non-empty list of unique known boxes');
    }
  }
  if (!Array.isArray(mages) || mages.length < 2 || mages.length > 4) {
    throw new AuthorityError('INVALID_MAGES', 'mages must contain 2 to 4 Mage ids');
  }
  for (const mage of mages) {
    if (typeof mage !== 'string' || !Object.prototype.hasOwnProperty.call(data.MAGES, mage)) {
      throw new AuthorityError('INVALID_MAGES', `Unknown Mage: ${String(mage)}`);
    }
  }
  if (new Set(mages).size !== mages.length) {
    throw new AuthorityError('INVALID_MAGES', 'Mages must be distinct');
  }
  if (content && mages.some((mage) => !content.mages.has(mage))) {
    throw new AuthorityError('MAGES_NOT_ENABLED', 'Every Mage must belong to an enabled expansion');
  }
  if (typeof nemesis !== 'string' || !Object.prototype.hasOwnProperty.call(data.NEMESES, nemesis)) {
    throw new AuthorityError('INVALID_NEMESIS', `Unknown Nemesis: ${String(nemesis)}`);
  }
  if (content && !content.nemeses.has(nemesis)) {
    throw new AuthorityError('NEMESIS_NOT_ENABLED', 'The Nemesis must belong to an enabled expansion');
  }
  if (typeof difficulty !== 'string' || !DIFFICULTIES.has(difficulty)) {
    throw new AuthorityError('INVALID_DIFFICULTY', `Difficulty must be one of: ${[...DIFFICULTIES].join(', ')}`);
  }
  let marketSetup;
  if (content) {
    if (content.marketSets.length === 0) {
      throw new AuthorityError('MARKET_UNFILLABLE', 'Enabled expansions provide no market card sets');
    }
    const marketSetupConfig = { mode: 'template1', slots: [], sets: [...content.marketSets] };
    const marketError = data.validateMarketSetup(marketSetupConfig);
    if (marketError) {
      const missing = data.marketTemplateMissingSlots(content.marketSets);
      throw new AuthorityError('MARKET_UNFILLABLE', marketError, { missing });
    }
    if (!content.basicNemesisPool) {
      throw new AuthorityError('INVALID_EXPANSIONS', 'Enabled expansions provide no Basic Nemesis pool');
    }
    marketSetup = marketSetupConfig;
  }
  let matchSeed;
  if (seed === undefined) {
    matchSeed = crypto.randomBytes(4).readUInt32BE(0);
  } else if (!Number.isInteger(seed) || seed < 0 || seed > 0xFFFFFFFF) {
    throw new AuthorityError('INVALID_SEED', 'seed must be an unsigned 32-bit integer');
  } else {
    matchSeed = seed;
  }
  const scenario = content
    ? data.createMultiPlayerScenario([...mages], nemesis, difficulty, matchSeed, marketSetup)
    : data.createMultiPlayerScenario([...mages], nemesis, difficulty, matchSeed);
  if (content) {
    scenario.basicNemesisPool = content.basicNemesisPool;
    if (!content.expansionIds.some((id) => roomContent.HIDDEN_EXPANSION_IDS.has(id))) {
      scenario.includeTrinketDeck = false;
    }
  } else if (!roomContent.usesHiddenContent({ mages, nemesis })) {
    scenario.basicNemesisPool = roomContent.visibleBasicNemesisPool();
    scenario.includeTrinketDeck = false;
  }
  const game = engine.createGame(scenario);
  const history = replay.beginReplay(game);
  const state = {
    game,
    history,
    actionSeq: 0,
    seed: matchSeed,
    seatCount: mages.length,
    mages: [...mages],
    nemesis,
    difficulty,
    ...(content ? { expansions: [...content.expansionIds] } : {}),
    seats: game.players.map((player, seatIndex) => ({
      seatIndex,
      playerId: player.id,
      mageType: player.mageType,
    })),
  };
  settle(state);
  return clone(state);
}

module.exports = { createMatch, apply, actionsFor, projectActions };
