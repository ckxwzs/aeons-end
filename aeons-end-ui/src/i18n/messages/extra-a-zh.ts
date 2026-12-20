import type { Message, MessageParams as P } from './en'
import type { extraAEn } from './extra-a-en'

export const extraAZh: Record<keyof typeof extraAEn, Message> = {
  'log.extraA.resolveCardInHand': (p: P) => `${p.player}结算${p.targetCardId}`,
  'log.extraA.noPlayerCorruption': '没有玩家可以获得腐化牌',
  'log.extraA.cardWaitsBesideTurnOrderDeck': (p: P) => `${p.targetCardId}在回合顺序牌库旁等候`,
  'log.extraA.stingerGainsNemesisToken': (p: P) => `${p.targetCardId}获得一个天罚标记（${p.count}/2）`,
  'log.extraA.noBreachDestroyStingerKeepsTokens': (p: P) => `没有可摧毁的裂隙；${p.targetCardId}保留其两个天罚标记`,
  'log.extraA.selectedPlayerNoDestroyableBreach': '被选中的玩家没有可摧毁的裂隙',
  'log.extraA.noHandCardToPlaceOnOwnDeck': (p: P) => `${p.player}手中没有可放到自己牌库顶的牌`,
  'log.extraA.playerHasNoAlly': (p: P) => `${p.player}没有盟友`,
  'log.extraA.playerNoHandCardToPlace': (p: P) => `${p.player}手牌中没有可放置的牌`,
  'log.extraA.nemesisDeckNothingToDiscard': '天罚牌库没有可弃掉的牌',
  'log.extraA.gainsNoLife': (p: P) => `${p.player}未能恢复生命`,
  'log.extraA.noNonCorruptionToDiscard': '没有可弃掉的非腐化牌',
  'log.extraA.noNemesisTurnOrderCardInDiscard': '弃牌堆中没有天罚回合顺序卡',
  'log.extraA.nemesisTurnOrderCardPlacedOnDeck': '将一张天罚回合顺序卡放到牌库顶',
  'log.extraA.noCardCostingTwoAetherToDiscard': '没有费用为 2 点或更多以太的牌可弃掉',
  'log.extraA.noMinionsInNemesisDiscard': '天罚弃牌堆中没有仆从',
  'log.extraA.shufflesHandIntoDeck': (p: P) => `${p.player}将手牌洗回牌库`,
  'log.extraA.noAttackWithEffectInNemesisDiscard': '天罚弃牌堆中没有带效果的攻击牌',
  'log.extraA.resolvingAttackTwice': (p: P) => `结算${p.targetCardId}两次`,
  'log.extraA.playerNoCardToReveal': (p: P) => `${p.player}没有可揭示的牌`,
  'log.extraA.abilityNotImplemented': '此能力尚未实装',
  'log.extraA.mageFormChanges': (p: P) => `${p.player}切换为${p.side === 'giver' ? '给予者' : '夺取者'}形态`,
  'log.extraA.mageFormMissingGainContext': '法师形态供应效果缺少其获得牌上下文',
}
