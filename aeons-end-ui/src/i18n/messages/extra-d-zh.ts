import type { Message, MessageParams as P } from './en'
import type { extraDEn } from './extra-d-en'

const cardTypeZh = (type: string | number): string => {
  switch (type) {
    case 'gem':
      return '宝石'
    case 'relic':
      return '遗物'
    case 'spell':
      return '法术'
    case 'treasure':
      return '宝藏'
    default:
      return String(type ?? '')
  }
}

export const extraDZh: Record<keyof typeof extraDEn, Message> = {
  'log.extraD.noBreachWithoutRelic': '没有可附着遗物的裂隙',
  'log.extraD.noEligibleAlly': '没有符合条件的盟友',
  'log.extraD.noCardToDiscard': (p: P) => `${p.player}没有可弃掉的牌`,
  'log.extraD.noValidDamageTarget': '没有有效的伤害目标',
  'log.extraD.noValidPlayerDamageTarget': '没有有效的玩家伤害目标',
  'log.extraD.noValidPlayerTarget': '没有有效的玩家目标',
  'log.extraD.noValidLifeTarget': '没有有效的生命目标',
  'log.extraD.noCardTypeInHand': (p: P) => `手牌中没有可用的${cardTypeZh(p.cardType)}牌`,
  'log.extraD.selectedCardUnavailable': '所选卡牌已不可用',
  'log.extraD.cardLeftPlay': (p: P) => `${p.targetCardId}已离场；其剩余的打出与摧毁效果将被跳过`,
  'log.extraD.playedCardUnavailableToDestroy': '已打出的卡牌已不可用于摧毁',
  'log.extraD.cardReturnsToSwapZone': (p: P) => `${p.targetCardId}返回交换区`,
  'log.extraD.cardNotInPlay': (p: P) => `${p.targetCardId}已不在场上的玩家卡牌中`,
  'log.extraD.cannotGainMarketPileEmpty': (p: P) => `无法获得${p.targetCardId}：供牌堆已空`,
  'log.extraD.cannotGainNotTopOfSpecificPile': (p: P) => `无法获得${p.targetCardId}：它不在特定牌堆顶`,
  'log.extraD.noCardToSwap': '没有可交换的卡牌',
  'log.extraD.cardUnavailableToSwap': (p: P) => `${p.targetCardId}已不可用于交换`,
  'log.extraD.swapIncomingTargetUnavailable': (p: P) => `${p.targetCardId}进入交换区；${p.otherCardId}不可用`,
  'log.extraD.swappedCards': (p: P) => `将${p.targetCardId}交换为${p.otherCardId}`,
  'log.extraD.noMatchingCardToMoveToSwap': '没有符合条件的卡牌可放入交换区',
  'log.extraD.noCrystalOrSparkInSwapZone': '交换区中没有水晶或火花牌',
  'log.extraD.noCardsInSpecificDeck': '法师专属牌库中没有卡牌',
  'log.extraD.noCardsDevoured': '没有卡牌被吞噬',
  'log.extraD.noNonEmptyMatchingSupplyPileToDevour': '没有符合条件的非空供牌堆可供吞噬',
  'log.extraD.noMatchingSupplyPileToDevour': '没有符合条件的供牌堆可供吞噬',
  'log.extraD.noSourceMinionInPlay': '场上没有来源仆从',
  'log.extraD.movedGainedCardToHand': (p: P) => `将${p.targetCardId}移入手牌`,
  'log.extraD.movedGainedCardToDeckTop': (p: P) => `将${p.targetCardId}移到牌库顶`,
  'log.extraD.noNewlyGainedCardToMove': '没有新获得的卡牌可移动',
  'log.extraD.noMatchingSupplyPile': '没有符合条件的供牌堆',
  'log.extraD.noSupplyCardAvailable': (p: P) => `没有可获得的${cardTypeZh(p.type)}供牌堆卡牌`,
  'log.extraD.noAffordableSupplyCardAvailable': (p: P) => `没有可获得的费用不超过 ${p.maxCost} 以太的${cardTypeZh(p.type)}供牌堆卡牌`,
  'log.extraD.cardNotInPlayerCardsInPlay': (p: P) => `${p.targetCardId}不在场上的玩家卡牌中`,
  'log.extraD.cardGainsPowerToken': (p: P) => `${p.targetCardId}获得一个力量标记（${p.count}）`,
  'log.extraD.noCardsRequiredForPowerTokenCost': '此力量标记费用不需要卡牌',
  'log.extraD.notEnoughCardsToDestroy': (p: P) => `可摧毁的卡牌不足（${p.amount}/${p.count}）`,
  'log.extraD.noPreppedSpellToCast': '没有可施放的已准备法术',
  'log.extraD.noCardToDiscardFromDeckTop': (p: P) => `${p.player}没有可弃掉的牌库顶牌`,
}
