'use strict';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizeParams(params) {
  if (!isPlainObject(params)) return undefined;
  const result = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string' || isFiniteNumber(value)) result[key] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function projectOptions(options, includeRegionContext) {
  if (!Array.isArray(options)) return [];
  const result = [];
  for (const option of options) {
    if (!isPlainObject(option) || option.disabled === true || typeof option.id !== 'string') continue;
    const item = {
      id: option.id,
      label: typeof option.label === 'string' ? option.label : '',
    };
    if (typeof option.labelKey === 'string') item.labelKey = option.labelKey;
    const labelParams = sanitizeParams(option.labelParams);
    const needsRegionContext = includeRegionContext ||
      (labelParams !== undefined && typeof labelParams.region === 'string');
    if (option.labelKey === 'engine.xaxos.metaphysicalLink.giveCharge' && typeof labelParams?.mage === 'string') {
      item.labelParams = { mage: labelParams.mage };
    } else if (needsRegionContext) {
      if (typeof option.regionId === 'string') item.regionId = option.regionId;
      if (labelParams) item.labelParams = labelParams;
    }
    result.push(item);
  }
  return result;
}

function projectTurnOrderCards(cards) {
  if (!Array.isArray(cards)) return [];
  const result = [];
  for (const card of cards) {
    if (!isPlainObject(card) || !Number.isInteger(card.index) || typeof card.cardId !== 'string') continue;
    const item = { index: card.index, cardId: card.cardId };
    if (typeof card.instanceId === 'string') item.instanceId = card.instanceId;
    result.push(item);
  }
  return result;
}

function projectDistributedCards(cards) {
  if (!Array.isArray(cards)) return [];
  const result = [];
  for (let index = 0; index < cards.length; index += 1) {
    const card = cards[index];
    if (!isPlainObject(card) || typeof card.cardId !== 'string') continue;
    const item = {
      index: Number.isInteger(card.index) ? card.index : index,
      cardId: card.cardId,
    };
    if (typeof card.instanceId === 'string') item.instanceId = card.instanceId;
    result.push(item);
  }
  return result;
}

function projectAllocationTarget(target, amounts) {
  if (!isPlainObject(target) || typeof target.id !== 'string' || typeof target.kind !== 'string') return null;
  if (!['nemesis', 'gravehold', 'player', 'minion', 'sub_board_token'].includes(target.kind)) return null;
  const item = { id: target.id, kind: target.kind };
  if (typeof target.playerId === 'string') item.playerId = target.playerId;
  if (typeof target.cardId === 'string') item.cardId = target.cardId;
  if (Number.isInteger(target.placedAt)) item.placedAt = target.placedAt;
  if (typeof target.tokenId === 'string') item.tokenId = target.tokenId;
  if (typeof target.regionId === 'string') item.regionId = target.regionId;
  const amount = isPlainObject(amounts) ? amounts[target.id] : undefined;
  item.amount = isFiniteNumber(amount) ? amount : 0;
  return item;
}

function projectDecisionChoice(game, decision) {
  if (!isPlainObject(decision) || typeof decision.kind !== 'string') return null;
  const choice = { kind: decision.kind };
  if (typeof decision.promptKey === 'string') choice.promptKey = decision.promptKey;
  const params = sanitizeParams(decision.promptParams);
  if (params) choice.promptParams = params;
  if (decision.kind === 'choose_one') {
    choice.options = projectOptions(decision.options, decision.layout === 'sub-board-region-choice');
  }
  if (typeof decision.cardId === 'string') choice.cardId = decision.cardId;
  if (decision.kind === 'select_cards' && decision.reorderable === true) choice.reorderable = true;
  if (decision.kind === 'reorder_turn_order') {
    choice.cards = projectTurnOrderCards(decision.cards);
  }
  if (decision.kind === 'distribute_cards') {
    choice.cards = projectDistributedCards(decision.cards);
    if (typeof decision.destination === 'string') choice.destination = decision.destination;
  }
  if (decision.kind === 'allocate_divided_damage') {
    if (isFiniteNumber(decision.total)) choice.total = decision.total;
    const allocation = game && isPlainObject(game.pendingEffect) &&
      isPlainObject(game.pendingEffect.dividedDamageAllocation)
      ? game.pendingEffect.dividedDamageAllocation
      : undefined;
    if (allocation && isFiniteNumber(allocation.remaining)) choice.remaining = allocation.remaining;
    const targets = Array.isArray(decision.targets)
      ? decision.targets
        .map((target) => projectAllocationTarget(target, allocation && allocation.amounts))
        .filter(Boolean)
      : [];
    if (targets.length > 0) choice.targets = targets;
  }
  return choice;
}

module.exports = { projectDecisionChoice };
