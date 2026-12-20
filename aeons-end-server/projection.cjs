'use strict';

const HIDDEN_CARD = 'unknown';

// Public auxiliary pile sizes. Only counts are projected; card identities stay
// hidden unless a seat has a legal action that reveals the top card.
const PUBLIC_AUXILIARY_PILES = {
  rageborne: { deck: 'strikeDeck' },
  prince_of_gluttons: { deck: 'strikeDeck' },
  crooked_mask: { deck: 'corruptionDeck' },
  crooked_mask_core: { deck: 'corruptionDeck' },
  oracle_of_filth: { deck: 'strikeDeck' },
  twice_dead_prophet: { deck: 'strikeDeck' },
  the_timeless: { deck: 'strikeDeck', discard: 'strikeDiscard' },
  the_terror_in_brass: { deck: 'strikeDeck' },
  horde_crone: { deck: 'strikeDeck', discard: 'strikeDiscard' },
  blight_lord: { deck: 'strikeDeck' },
};

// Public Nemesis mat token counters.
const PUBLIC_COUNTERS = ['fury', 'nemesis', 'unleash'];

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function optionalFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function availableAether(player) {
  const regular = Math.max(0, finiteNumber(player.bonusAether) - finiteNumber(player.regularAetherSpent));
  const earned = player.conditionalAetherEarned ?? {};
  const spent = player.condAetherSpent ?? {};
  let conditional = 0;
  for (const [condition, amount] of Object.entries(earned)) {
    conditional += Math.max(0, finiteNumber(amount) - finiteNumber(spent[condition]));
  }
  return regular + conditional + Math.max(0, finiteNumber(player.aetherTokens));
}

function projectBreach(breach) {
  const spells = Array.isArray(breach.prepSpells) ? breach.prepSpells : [];
  const faceDown = Array.isArray(breach.preppedSpellFaceDown) ? breach.preppedSpellFaceDown : [];
  const partnerBreaches = Array.isArray(breach.prepSpellPartnerBreach) ? breach.prepSpellPartnerBreach : [];
  const preppedSpells = [];
  const preppedSpellPartnerBreaches = [];
  let hasPartnerBreach = false;
  for (let index = 0; index < spells.length; index += 1) {
    const cardId = spells[index];
    if (typeof cardId !== 'string') continue;
    preppedSpells.push(faceDown[index] === true ? HIDDEN_CARD : cardId);
    const partner = partnerBreaches[index];
    if (Number.isInteger(partner) && partner >= 0) {
      preppedSpellPartnerBreaches.push(partner);
      hasPartnerBreach = true;
    } else {
      preppedSpellPartnerBreaches.push(null);
    }
  }
  const view = {
    status: breach.opened === true ? 'open' : 'closed',
    preppedSpells,
    focusCount: finiteNumber(breach.focusCount),
    focusToOpen: finiteNumber(breach.focusToOpen),
    present: breach.present !== false,
  };
  if (Number.isInteger(breach.index)) view.index = breach.index;
  if (typeof breach.focusDirection === 'string') view.focusDirection = breach.focusDirection;
  if (typeof breach.special === 'string' && breach.special.length > 0) view.special = breach.special;
  if (hasPartnerBreach) view.preppedSpellPartnerBreaches = preppedSpellPartnerBreaches;
  return view;
}

function projectPlayer(player, isSelf) {
  const view = {
    id: player.id,
    mageType: player.mageType,
    hp: finiteNumber(player.hp),
    charges: finiteNumber(player.charge),
    aether: availableAether(player),
    handCount: Array.isArray(player.hand) ? player.hand.length : 0,
    deckCount: Array.isArray(player.deck) ? player.deck.length : 0,
    discardCount: Array.isArray(player.discard) ? player.discard.length : 0,
    maxHp: finiteNumber(player.maxHp),
    chargeThreshold: finiteNumber(player.chargeThreshold),
    exhausted: player.exhausted === true,
    playedThisTurn: Array.isArray(player.playedThisTurn)
      ? player.playedThisTurn.filter((cardId) => typeof cardId === 'string')
      : [],
    inPlay: Array.isArray(player.playerCardsInPlay)
      ? player.playerCardsInPlay.filter((cardId) => typeof cardId === 'string')
      : [],
    breaches: Array.isArray(player.breaches) ? player.breaches.map(projectBreach) : [],
  };
  if (isSelf) {
    view.hand = Array.isArray(player.hand)
      ? player.hand.filter((cardId) => typeof cardId === 'string')
      : [];
  }
  return view;
}

function projectPlayAreaCard(card) {
  const projected = {
    cardId: card.cardId,
    lifeTokens: finiteNumber(card.lifeTokens),
    powerTokens: finiteNumber(card.powerTokens),
  };
  if (Number.isInteger(card.placedAt)) projected.position = card.placedAt;
  if (typeof card.minionTag === 'string' && card.minionTag.length > 0) {
    projected.minionTag = card.minionTag;
  }
  if (Array.isArray(card.underCards)) {
    const underCards = card.underCards.filter((cardId) => typeof cardId === 'string');
    if (underCards.length > 0) projected.underCards = underCards;
  }
  return projected;
}

function projectCounters(counters) {
  if (!counters || typeof counters !== 'object' || Array.isArray(counters)) return undefined;
  const result = {};
  for (const name of PUBLIC_COUNTERS) {
    const value = optionalFiniteNumber(counters[name]);
    if (value !== undefined) result[name] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function projectSubBoardTokens(tokens) {
  if (!Array.isArray(tokens)) return undefined;
  const result = [];
  for (const token of tokens) {
    if (!token || typeof token !== 'object') continue;
    if (typeof token.tokenId !== 'string' || typeof token.regionId !== 'string') continue;
    const item = { tokenId: token.tokenId, regionId: token.regionId };
    const lifeTokens = optionalFiniteNumber(token.lifeTokens);
    if (lifeTokens !== undefined) item.lifeTokens = lifeTokens;
    const maxLifeTokens = optionalFiniteNumber(token.maxLifeTokens);
    if (maxLifeTokens !== undefined) item.maxLifeTokens = maxLifeTokens;
    result.push(item);
  }
  return result.length > 0 ? result : undefined;
}

function projectNemesis(nemesis) {
  const playArea = Array.isArray(nemesis.playArea) ? nemesis.playArea : [];
  const view = {
    type: nemesis.type,
    hp: finiteNumber(nemesis.hp),
    maxHp: finiteNumber(nemesis.maxHp),
    deckCount: Array.isArray(nemesis.deck) ? nemesis.deck.length : 0,
    playArea: playArea.map(projectPlayAreaCard),
  };
  if (typeof nemesis.difficulty === 'string') view.difficulty = nemesis.difficulty;
  const counters = projectCounters(nemesis.counters);
  if (counters) view.counters = counters;
  const subBoardTokens = projectSubBoardTokens(nemesis.subBoardTokens);
  if (subBoardTokens) view.subBoardTokens = subBoardTokens;
  if (Array.isArray(nemesis.setAsideCards)) {
    const setAsideCards = nemesis.setAsideCards
      .filter((card) => card && typeof card === 'object' && typeof card.cardId === 'string')
      .map(projectPlayAreaCard);
    if (setAsideCards.length > 0) view.setAsideCards = setAsideCards;
  }
  const auxiliary = PUBLIC_AUXILIARY_PILES[nemesis.type];
  if (auxiliary) {
    if (auxiliary.deck) {
      const deck = auxiliary.deck === 'corruptionDeck' ? nemesis.corruptionDeck : nemesis.strikeDeck;
      view.specificDeckCount = Array.isArray(deck) ? deck.length : 0;
    }
    if (auxiliary.discard) {
      view.specificDiscardCount = Array.isArray(nemesis.strikeDiscard) ? nemesis.strikeDiscard.length : 0;
    }
  }
  if (nemesis.type === 'crooked_mask' || nemesis.type === 'crooked_mask_core') {
    view.corruptionDeckCount = Array.isArray(nemesis.corruptionDeck) ? nemesis.corruptionDeck.length : 0;
  }
  return view;
}

function projectBoard(game, seatIndex) {
  if (!game || typeof game !== 'object') throw new TypeError('game must be an object');
  const players = Array.isArray(game.players) ? game.players : [];
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= players.length) {
    throw new RangeError('seatIndex out of range');
  }
  const nemesis = game.nemesis ?? {};
  const piles = game.market && Array.isArray(game.market.piles) ? game.market.piles : [];

  return {
    currentTurn: game.currentTurn,
    currentPhase: game.currentPhase,
    gameOver: game.gameOver === true,
    winner: game.gameOver && ['players', 'nemesis'].includes(game.winner) ? game.winner : null,
    graveholdHp: finiteNumber(game.gravehold?.hp),
    graveholdMaxHp: finiteNumber(game.gravehold?.maxHp),
    nemesis: projectNemesis(nemesis),
    players: players.map((player, index) => projectPlayer(player, index === seatIndex)),
    supply: piles.map((pile) => ({
      cardId: pile.cardId,
      remaining: finiteNumber(pile.remaining),
    })),
  };
}

const CARD_MOVE_KINDS = new Set([
  'move', 'create', 'destroy', 'reorder', 'shuffle', 'reveal', 'temporary',
]);

const CARD_MOVE_REASONS = new Set([
  'play', 'discard', 'discard_cost', 'discard_phase', 'draw', 'gain', 'buy',
  'develop', 'swap', 'prep_spell', 'cast_spell', 'recall', 'destroy',
  'return', 'effect', 'nemesis_turn', 'setup', 'shuffle', 'reorder',
  'reveal', 'temporary',
]);

function finitePositiveAmount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function projectEventZone(address) {
  if (!address || typeof address !== 'object') return undefined;
  if (typeof address.zone !== 'string' || address.zone.length === 0) return undefined;
  const zone = { zone: address.zone };
  if (typeof address.zoneId === 'string' && address.zoneId.length > 0 &&
    address.zoneId.length <= 160) zone.zoneId = address.zoneId;
  if (address.ownerId === null) zone.ownerId = null;
  else if (typeof address.ownerId === 'string' && address.ownerId.length > 0) zone.ownerId = address.ownerId;
  return zone;
}

function breachCardState(game, instanceId, cardId) {
  if (!game || !Array.isArray(game.players)) return 'absent';
  let sawFaceUp = false;
  for (const player of game.players) {
    for (const breach of Array.isArray(player.breaches) ? player.breaches : []) {
      const ids = Array.isArray(breach.preppedSpellInstanceIds) ? breach.preppedSpellInstanceIds : [];
      const spells = Array.isArray(breach.prepSpells) ? breach.prepSpells : [];
      const faceDown = Array.isArray(breach.preppedSpellFaceDown) ? breach.preppedSpellFaceDown : [];
      if (instanceId) {
        const index = ids.indexOf(instanceId);
        if (index < 0) continue;
        return faceDown[index] === true ? 'faceDown' : 'faceUp';
      }
      if (!cardId) continue;
      for (let i = 0; i < spells.length; i += 1) {
        if (spells[i] !== cardId) continue;
        if (faceDown[i] === true) return 'faceDown';
        sawFaceUp = true;
      }
    }
  }
  return sawFaceUp ? 'faceUp' : 'absent';
}

function temporaryZoneIsPublic(address, seatPlayerId) {
  const zoneId = typeof address.zoneId === 'string' ? address.zoneId : '';
  if (zoneId === 'temporary:nemesis_draw' || zoneId === 'temporary:strike_resolution') return true;
  if (
    zoneId.startsWith('temporary:deck_reveal:')
    || zoneId.startsWith('temporary:conjure:')
    || zoneId.startsWith('temporary:corruption:')
    || zoneId.startsWith('temporary:in_hand:')
    || zoneId.startsWith('temporary:specific_deck:')
  ) {
    return typeof address.ownerId === 'string' && address.ownerId === seatPlayerId;
  }
  return false;
}

function eventZoneIsPublic(game, address, seatPlayerId, instanceId, cardId) {
  if (!address || typeof address !== 'object') return false;
  const zone = address.zone;
  if (typeof zone !== 'string' || zone.length === 0) return false;
  switch (zone) {
    case 'hand':
      return typeof address.ownerId === 'string' && address.ownerId === seatPlayerId;
    case 'played_this_turn':
    case 'player_cards_in_play':
    case 'nemesis_play_area':
    case 'nemesis_set_aside':
    case 'supply':
    case 'develop':
      return true;
    case 'breach':
      return breachCardState(game, instanceId, cardId) === 'faceUp';
    case 'temporary':
      return temporaryZoneIsPublic(address, seatPlayerId);
    default:
      return false;
  }
}

function eventCardIsPublic(game, event, seatPlayerId) {
  const cardId = typeof event.cardId === 'string' && event.cardId.length > 0 ? event.cardId : undefined;
  if (!cardId) return false;
  const instanceId = typeof event.instanceId === 'string' && event.instanceId.length > 0
    ? event.instanceId
    : undefined;
  if (event.kind === 'move' || event.kind === 'create' || event.kind === 'temporary') {
    if (!event.destination) return false;
    return eventZoneIsPublic(game, event.destination, seatPlayerId, instanceId, cardId);
  }
  if (event.kind === 'destroy') {
    if (!event.source) return false;
    return eventZoneIsPublic(game, event.source, seatPlayerId, instanceId, cardId);
  }
  if (event.kind === 'reveal') {
    if (!event.zone) return false;
    return eventZoneIsPublic(game, event.zone, seatPlayerId, instanceId, cardId);
  }
  return false;
}

function projectPublicEvent(game, event, index, seatPlayerId) {
  if (!event || typeof event !== 'object' || !CARD_MOVE_KINDS.has(event.kind)) return null;
  const item = {
    seq: index + 1,
    kind: event.kind,
    reason: CARD_MOVE_REASONS.has(event.reason) ? event.reason : 'effect',
  };
  if (eventCardIsPublic(game, event, seatPlayerId)) {
    item.cardId = event.cardId;
  } else {
    item.hidden = true;
  }
  const source = projectEventZone(event.source);
  if (source) item.source = source;
  const destination = projectEventZone(event.destination);
  if (destination) item.destination = destination;
  const zone = projectEventZone(event.zone);
  if (zone) item.zone = zone;
  return item;
}

function projectFeedback(feedback, game) {
  const result = [];
  const players = new Set((Array.isArray(game.players) ? game.players : []).map((player) => player.id));
  const health = feedback && Array.isArray(feedback.health) ? feedback.health : [];
  for (const raw of health) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.kind !== 'damage' && raw.kind !== 'healing') continue;
    if (typeof raw.targetId !== 'string' || raw.targetId.length === 0 || raw.targetId.length > 120) continue;
    const amount = finitePositiveAmount(raw.amount);
    if (amount <= 0) continue;
    result.push({ kind: raw.kind, targetId: raw.targetId, amount });
  }
  const charge = feedback && Array.isArray(feedback.charge) ? feedback.charge : [];
  for (const raw of charge) {
    if (!raw || typeof raw !== 'object' || typeof raw.playerId !== 'string') continue;
    if (!players.has(raw.playerId)) continue;
    const amount = finitePositiveAmount(raw.amount);
    if (amount <= 0) continue;
    result.push({ kind: 'charge', playerId: raw.playerId, amount });
  }
  return result;
}

// Engine movement facts per seat. Hidden copies keep zone/back information;
// identities appear only when the destination or revealing source is public.
function projectCardEvents(game, batch, seatIndex) {
  if (!batch || typeof batch !== 'object' || !Array.isArray(batch.events)) return undefined;
  const seatPlayerId = Array.isArray(game.players) && game.players[seatIndex]
    ? game.players[seatIndex].id
    : undefined;
  const events = [];
  let eventSeq = 0;
  for (const raw of batch.events) {
    const projected = projectPublicEvent(game, raw, eventSeq, seatPlayerId);
    if (!projected) continue;
    eventSeq += 1;
    events.push(projected);
  }
  const feedback = projectFeedback(batch.feedback, game);
  const result = {
    seq: batch.seq,
    events,
    feedback,
  };
  if (Number.isInteger(batch.actorSeat)) result.actorSeat = batch.actorSeat;
  return result;
}

module.exports = { projectBoard, projectCardEvents };
