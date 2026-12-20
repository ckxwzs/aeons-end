'use strict';

const { createMatch, apply, projectActions } = require('./authority.cjs');
const { projectBoard, projectCardEvents } = require('./projection.cjs');
const { projectDecisionChoice } = require('./decision-view.cjs');

function project(state, seatIndex, context = {}) {
  const board = projectBoard(state.game, seatIndex);
  const actions = projectActions(state, seatIndex);
  const view = { ...board, actions };
  // Reveal a pile top only when this seat can actually purchase it.
  if (actions.some(action => action.type === 'buySpecific')) {
    view.specificPurchase = state.game.nemesis.strikeDeck[0];
  }
  const powers = new Set(actions.filter(action => action.type === 'discardPower').map(action => action.args[1]));
  if (powers.size) {
    view.powerTargets = state.game.nemesis.playArea.flatMap(({ instanceId, cardId }, index) =>
      powers.has(instanceId) ? [{ instanceId, cardId, position: index + 1 }] : []);
  }
  if (actions.some((action) => action.type === 'decide')) {
    const choice = projectDecisionChoice(state.game, state.game.pendingDecision);
    if (choice) view.choice = choice;
  }
  const batch = state.cardAction;
  if (batch) {
    const seq = context && Number.isInteger(context.seq) ? context.seq : batch.seq;
    if (Number.isInteger(seq) && seq > 0) {
      const projected = projectCardEvents(state.game, { ...batch, seq }, seatIndex);
      if (projected) view.cardEvents = projected;
    }
  }
  return view;
}

module.exports = { createMatch, apply, project };
