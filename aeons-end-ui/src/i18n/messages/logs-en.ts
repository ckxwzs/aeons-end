import type { MessageParams } from './en'

import { cardLogsEn } from './card-logs-en'

import { nemesisTurnEn } from './nemesis-turn-en'
import { nemesisEffectsEn } from './nemesis-effects-en'
import { nemesisDecisionsEn } from './nemesis-decisions-en'
import { powerCostEn } from './power-cost-en'

import { decisionErrorsEn } from './decision-errors-en'
import { nemesisErrorsEn } from './nemesis-errors-en'
import { outcomesEn } from './outcomes-en'

import { extraAEn } from './extra-a-en'
import { extraBEn } from './extra-b-en'
import { extraCEn } from './extra-c-en'
import { extraDEn } from './extra-d-en'
import { extraEEn } from './extra-e-en'

export const logsEn = {
  ...extraAEn,
  ...extraBEn,
  ...extraCEn,
  ...extraDEn,
  ...extraEEn,
  ...cardLogsEn,
  ...decisionErrorsEn,
  ...nemesisErrorsEn,
  ...outcomesEn,
  ...nemesisTurnEn,
  ...nemesisEffectsEn,
  ...nemesisDecisionsEn,
  ...powerCostEn,
  'log.effect.damage': (p: MessageParams) => `${p.player ?? (p.nemesis ? 'Nemesis' : 'Gravehold')} takes ${p.amount} damage (${p.hp}/${p.max})`,
  'log.effect.heal': (p: MessageParams) => `${p.player ?? (p.nemesis ? 'Nemesis' : 'Gravehold')} gains ${p.amount} life (${p.hp}/${p.max})`,
  'log.effect.noHeal': (p: MessageParams) => `${p.player} cannot gain life while exhausted`,
  'log.effect.prevented': (p: MessageParams) => `${p.player ?? 'Gravehold'} suffers no damage this turn`,
  'log.effect.exhausted': (p: MessageParams) => `${p.player} is exhausted; Gravehold takes ${p.amount} damage (${p.hp}/${p.max})`,
  'log.effect.defeated': (p: MessageParams) => `${p.targetCardId} takes ${p.amount} damage and is defeated`,
  'log.effect.minion': (p: MessageParams) => `${p.targetCardId} takes ${p.amount} damage (${p.hp} life remaining)`,
  'log.effect.charge': (p: MessageParams) => `${p.player} gains ${p.amount} charge (${p.charge}/${p.threshold})`,
  'log.effect.capped': (p: MessageParams) => `${p.amount} charge cannot be gained`,
  'log.effect.lost': (p: MessageParams) => `${p.player} loses ${p.amount} charge${p.threshold == null ? '' : ` (${p.charge}/${p.threshold})`}`,
  'log.effect.reset': (p: MessageParams) => `${p.player} charge is reset to 0`,
  'log.undo.none': 'Nothing to undo',
  'log.undo.done': 'Undid last action',
  'log.autoEnd': 'No actions available — turn ends automatically',
  'log.turn.nemesis': (p: MessageParams) => `Turn ${p.turn} — ${String(p.nemesis).toUpperCase()} begins`,
  'log.turn.player': (p: MessageParams) => `Turn ${p.turn} — ${p.player} begins`,
  'log.gameStarted': (p: MessageParams) => `Game started: ${p.firstMage} + ${p.secondMage} vs ${p.nemesis} (${p.difficulty})`,
  'log.setupPending': 'Complete the setup choices before the first turn begins',
  'log.gameResumed': 'Game resumed',
  'log.gameOver': 'Game over',
  'log.noSpells': 'No more spells to cast — moving to main phase',
  'log.mustCast': 'You must cast the [MUST] spell(s) first',
  'log.setupComplete': 'Setup complete — first turn begins',
  'log.resolveEndTurn': 'Resolve the end-of-turn card effect before drawing',
  'log.identicalDiscard': 'Remaining played cards are identical — discarded automatically',
  'log.corruptionBeforeEnd': 'Resolve Corruptions drawn this turn before ending the Main Phase',
  'log.chooseDiscardOrder': 'Click played cards in the order they enter the discard pile',
  'log.recallMainOnly': 'Recall can only be activated during the Main Phase',
  'log.action.buyCard': (p: MessageParams) => `Bought ${p.boughtCardId} (${p.cost}a)`,
  'log.action.gainCharge': (p: MessageParams) => `Gained ${p.gained} charge (${p.charge}/${p.threshold})`,
  'log.action.focusBreach': (p: MessageParams) => `Focused: facing ${p.arrow} (${p.focusCount}/${p.focusToOpen})`,
  'log.action.focusBreachOpened': (p: MessageParams) => `Breach ${p.breach} OPENED!`,
  'log.action.openBreach': (p: MessageParams) => `Breach ${p.breach} opened (${p.cost}a direct)!`,
} as const

export type LogMessageKey = keyof typeof logsEn
