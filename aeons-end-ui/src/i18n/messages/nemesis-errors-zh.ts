import type { Message } from './en'
import type { nemesisErrorsEn } from './nemesis-errors-en'

export const nemesisErrorsZh: Record<keyof typeof nemesisErrorsEn, Message> = {
  'log.nemesisError.noSupplyDevour': '没有可供吞噬的供牌堆',
  'log.nemesisError.notNemesisTurn': '当前不是天罚回合',
  'log.nemesisError.noPendingToDiscard': '没有待处理的弃置行动',
  'log.nemesisError.powerNoLongerDiscardable': '该天罚力量牌已无法弃置',
  'log.nemesisError.toDiscardCostUnpayable': '已无法支付弃置费用',
  'log.nemesisError.spellRequirementUnavailable': '弃置所需的法术条件已无法满足',
  'log.nemesisError.cardRequirementUnavailable': '弃置所需的卡牌条件已无法满足',
  'log.nemesisError.resolvePendingFirst': '请先结算待处理的行动',
  'log.nemesisError.powerNotDiscardableNow': '当前无法弃置此天罚力量牌',
}
