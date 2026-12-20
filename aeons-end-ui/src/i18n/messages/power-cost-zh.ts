import type { Message, MessageParams as P } from './en'
import type { powerCostEn } from './power-cost-en'

export const powerCostZh: Record<keyof typeof powerCostEn, Message> = {
  'log.powerCost.spendAether': (p: P) => `花费 ${p.amount} 点以太以弃置${p.targetCardId}`,
  'log.powerCost.loseCharge': (p: P) => `${p.player}失去 ${p.amount} 点充能，以弃置${p.targetCardId}`,
  'log.powerCost.discardCards': (p: P) => `弃掉${p.cards}以弃置${p.targetCardId}`,
  'log.powerCost.destroyCards': (p: P) => `摧毁${p.cards}以弃置${p.targetCardId}`,
  'log.powerCost.drawAfter': (p: P) => `${p.player}支付${p.targetCardId}的弃置费用后，抽 ${p.amount} 张牌`,
  'log.powerCost.discardForCost': (p: P) => `弃掉${p.cards}以支付天罚力量牌费用`,
  'log.powerCost.returned': (p: P) => `将${p.targetCardId}放回${p.deck}底部`,
  'log.powerCost.discardedPower': (p: P) => `弃置天罚力量牌：${p.targetCardId}`,
}
