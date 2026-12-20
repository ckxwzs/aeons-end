'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../aeons-end-engine/dist/data.js');
const replay = require('../aeons-end-engine/dist/engine/replay.js');
const { createMatch, apply, actionsFor } = require('./authority.cjs');
const { project } = require('./match.cjs');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertReplay(state) {
  const replayed = replay.replayTo(clone(state.history));
  assert.deepEqual(clone(replayed), clone(state.game));
}

function allActions(state) {
  const actions = [];
  for (let seat = 0; seat < state.seatCount; seat += 1) {
    for (const action of actionsFor(state, seat)) actions.push({ seat, action });
  }
  return actions;
}

function driveUntil(state, predicate, maxSteps = 300, prefer = []) {
  let current = state;
  for (let step = 0; step < maxSteps && !current.game.gameOver; step += 1) {
    const actions = allActions(current);
    const hit = actions.find(({ action }) => predicate(action, current));
    if (hit) return { state: current, hit };
    if (actions.length === 0) break;
    const decisions = actions.filter(({ action }) => action.type === 'decide');
    let pick = decisions[0];
    if (!pick) {
      const activeSeat = current.seats.findIndex(seat => seat.playerId === current.game.currentTurn);
      const active = actions.filter(({ seat }) => seat === activeSeat);
      if (prefer.includes('recall-buy')) {
        const recallPile = current.game.market.piles.findIndex(pile => {
          const card = data.getCard(pile.cardId);
          return pile.remaining > 0 && (
            (card.mechanics ?? []).includes('recall') ||
            (card.effects ?? []).some(block => block.trigger === 'recall' || block.trigger?.kind === 'recall')
          );
        });
        if (recallPile >= 0) {
          pick = active.find(({ action }) => action.type === 'buy' && action.args[1] === recallPile);
        }
      }
      if (!pick) {
        for (const type of ['play', 'prep', 'buy', 'charge', 'focus', 'open', 'ability', 'main', 'endTurn']) {
          pick = active.find(({ action }) => action.type === type);
          if (pick) break;
        }
      }
    }
    pick = pick || actions[0];
    current = apply(current, pick.seat, clone(pick.action));
  }
  return { state: current, hit: null };
}

test('wave 9 Develop supply and Develop zone actions are authoritative and replayable', () => {
  const config = {
    mages: ['nook', 'indira'], nemesis: 'oracle_of_filth',
    difficulty: 'standard', expansions: ['beyond_the_breach'],
  };
  const first = driveUntil(createMatch(config, 7), (action) => action.type === 'developSupply');
  assert.ok(first.hit, 'a legal Develop-from-supply action must be exposed');
  const playerId = first.hit.action.args[0];
  const pileIndex = first.hit.action.args[1];
  const cardId = first.hit.action.args[2];
  assert.equal(first.state.game.market.piles[pileIndex].cardId, cardId);
  const remainingBefore = first.state.game.market.piles[pileIndex].remaining;
  const developed = apply(first.state, first.hit.seat, clone(first.hit.action));
  assert.deepEqual(developed.game.developZone, [cardId]);
  assert.equal(developed.game.market.piles[pileIndex].remaining, remainingBefore - 1);
  assert.equal(developed.game.players.find(player => player.id === playerId).discard.includes(cardId), false);
  assertReplay(developed);

  const second = driveUntil(developed, (action) => action.type === 'developZone');
  assert.ok(second.hit, 'a legal Develop-from-zone action must be exposed');
  assert.equal(second.hit.action.args[2], cardId);
  const gained = apply(second.state, second.hit.seat, clone(second.hit.action));
  assert.deepEqual(gained.game.developZone, []);
  assert.equal(gained.game.players.find(player => player.id === second.hit.action.args[0]).discard.includes(cardId), true);
  assertReplay(gained);
});

test('wave 9 Recall is exposed only for legal discard cards and replays', () => {
  const config = {
    mages: ['nook', 'indira'], nemesis: 'oracle_of_filth',
    difficulty: 'standard', expansions: ['beyond_the_breach'],
  };
  const found = driveUntil(createMatch(config, 7), (action) => action.type === 'recall', 300, ['recall-buy']);
  assert.ok(found.hit, 'a legal Recall action must be exposed');
  const [playerId, discardIndex, cardId] = found.hit.action.args;
  assert.equal(found.state.game.players.find(player => player.id === playerId).discard[discardIndex], cardId);
  const next = apply(found.state, found.hit.seat, clone(found.hit.action));
  assert.equal(next.history.steps.at(-1).command.type, 'recall');
  assert.deepEqual(next.history.steps.at(-1).command.args, [playerId, discardIndex]);
  assertReplay(next);
});

test('Inco Firethorn purchase is exposed during a legal main phase and replays', () => {
  const config = {
    mages: ['inco', 'qu'], nemesis: 'oracle_of_filth',
    difficulty: 'standard', expansions: ['beyond_the_breach', 'the_surface'],
  };
  const found = driveUntil(createMatch(config, 2), (action) => action.type === 'firethorn');
  assert.ok(found.hit, 'Inco must receive a legal Firethorn action');
  const [playerId, cardId] = found.hit.action.args;
  const inco = found.state.game.players.find(player => player.id === playerId);
  assert.equal(inco.mageType, 'inco');
  assert.equal(inco.specificDeck[0], cardId);
  const next = apply(found.state, found.hit.seat, clone(found.hit.action));
  const after = next.game.players.find(player => player.id === playerId);
  assert.equal(after.specificDeck.length, inco.specificDeck.length - 1);
  assert.equal(after.discard.includes(cardId), true);
  assertReplay(next);
});

test('The Terror in Brass sub-board placement is exposed per legal region and replays', () => {
  const config = {
    mages: ['nook', 'indira'], nemesis: 'the_terror_in_brass',
    difficulty: 'standard', expansions: ['beyond_the_breach'],
  };
  const found = driveUntil(createMatch(config, 7), (action) => action.type === 'placeToken');
  assert.ok(found.hit, 'a legal sub-board placement action must be exposed');
  const [playerId, tokenId, regionId] = found.hit.action.args;
  assert.equal(tokenId, 'nemesis');
  const before = found.state.game.nemesis.subBoardTokens.some(
    token => token.tokenId === tokenId && token.regionId === regionId,
  );
  assert.equal(before, false);
  const view = project(found.state, found.hit.seat);
  const viewOther = project(found.state, 1 - found.hit.seat);
  assert.ok(view.actions.some(action => action.type === 'placeToken'));
  assert.equal(viewOther.actions.some(action => action.type === 'placeToken'), false);
  const next = apply(found.state, found.hit.seat, clone(found.hit.action));
  assert.equal(next.game.nemesis.subBoardTokens.some(
    token => token.tokenId === tokenId && token.regionId === regionId,
  ), true);
  assert.equal(next.game.currentTurn, found.state.game.currentTurn);
  assert.equal(next.game.players.find(player => player.id === playerId).mageType, 'nook');
  assertReplay(next);
});
