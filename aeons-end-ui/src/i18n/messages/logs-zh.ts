import type { LogMessageKey } from './logs-en'
import type { MessageParams } from './en'

import { cardLogsZh } from './card-logs-zh'

import { nemesisTurnZh } from './nemesis-turn-zh'
import { nemesisEffectsZh } from './nemesis-effects-zh'
import { nemesisDecisionsZh } from './nemesis-decisions-zh'
import { powerCostZh } from './power-cost-zh'

import { decisionErrorsZh } from './decision-errors-zh'
import { nemesisErrorsZh } from './nemesis-errors-zh'
import { outcomesZh } from './outcomes-zh'

import { extraAZh } from './extra-a-zh'
import { extraBZh } from './extra-b-zh'
import { extraCZh } from './extra-c-zh'
import { extraDZh } from './extra-d-zh'
import { extraEZh } from './extra-e-zh'

export const logsZh: Record<LogMessageKey, string | ((params: MessageParams) => string)> = {
  ...extraAZh,
  ...extraBZh,
  ...extraCZh,
  ...extraDZh,
  ...extraEZh,
  ...cardLogsZh,
  ...decisionErrorsZh,
  ...nemesisErrorsZh,
  ...outcomesZh,
  ...nemesisTurnZh,
  ...nemesisEffectsZh,
  ...nemesisDecisionsZh,
  ...powerCostZh,
  'log.effect.damage': (p: MessageParams) => `${p.player ?? p.nemesis ?? '墓都'}受到 ${p.amount} 点伤害（${p.hp}/${p.max}）`,
  'log.effect.heal': (p: MessageParams) => `${p.player ?? p.nemesis ?? '墓都'}恢复 ${p.amount} 点生命（${p.hp}/${p.max}）`,
  'log.effect.noHeal': (p: MessageParams) => `${p.player}已精疲力尽，无法恢复生命`,
  'log.effect.prevented': (p: MessageParams) => `${p.player ?? '墓都'}本回合免受伤害`,
  'log.effect.exhausted': (p: MessageParams) => `${p.player}已精疲力尽，墓都受到 ${p.amount} 点伤害（${p.hp}/${p.max}）`,
  'log.effect.defeated': (p: MessageParams) => `${p.targetCardId}受到 ${p.amount} 点伤害，被击败`,
  'log.effect.minion': (p: MessageParams) => `${p.targetCardId}受到 ${p.amount} 点伤害（剩余 ${p.hp} 点生命）`,
  'log.effect.charge': (p: MessageParams) => `${p.player}获得 ${p.amount} 点充能（${p.charge}/${p.threshold}）`,
  'log.effect.capped': (p: MessageParams) => `有 ${p.amount} 点充能无法获得`,
  'log.effect.lost': (p: MessageParams) => `${p.player}失去 ${p.amount} 点充能${p.threshold == null ? '' : `（${p.charge}/${p.threshold}）`}`,
  'log.effect.reset': (p: MessageParams) => `${p.player}的充能归零`,
  'log.undo.none': '没有可撤销的操作',
  'log.undo.done': '已撤销上一步操作',
  'log.autoEnd': '没有可用行动，回合自动结束',
  'log.turn.nemesis': (p: MessageParams) => `第 ${p.turn} 回合——${p.nemesis}开始行动`,
  'log.turn.player': (p: MessageParams) => `第 ${p.turn} 回合——${p.player}开始行动`,
  'log.gameStarted': (p: MessageParams) => `游戏开始：${p.firstMage}＋${p.secondMage} 对战 ${p.nemesis}（${p.difficulty}）`,
  'log.setupPending': '请先完成开局选择，再开始首个回合',
  'log.gameResumed': '已恢复游戏',
  'log.gameOver': '游戏结束',
  'log.noSpells': '没有更多可施放的法术，进入主要阶段',
  'log.mustCast': '必须先施放标记为“必须”的法术',
  'log.setupComplete': '开局完成，首个回合开始',
  'log.resolveEndTurn': '抽牌前请先结算回合结束时的卡牌效果',
  'log.identicalDiscard': '剩余的已打出卡牌相同，已自动弃置',
  'log.corruptionBeforeEnd': '结束主要阶段前，请先结算本回合抽到的腐化牌',
  'log.chooseDiscardOrder': '按进入弃牌堆的顺序点击已打出的卡牌',
  'log.recallMainOnly': '只能在主要阶段发动召回效果',
  'log.action.buyCard': (p: MessageParams) => `购买了${p.boughtCardId}（花费 ${p.cost} 点以太）`,
  'log.action.gainCharge': (p: MessageParams) => `获得 ${p.gained} 点充能（${p.charge}/${p.threshold}）`,
  'log.action.focusBreach': (p: MessageParams) => `调整：朝向 ${p.arrow}（${p.focusCount}/${p.focusToOpen}）`,
  'log.action.focusBreachOpened': (p: MessageParams) => `裂隙 ${p.breach} 已开启！`,
  'log.action.openBreach': (p: MessageParams) => `裂隙 ${p.breach} 已开启（花费 ${p.cost} 点以太直接开启）！`,
}
