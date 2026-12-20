import type { Message, MessageParams } from './en'
import type { actionsEn } from './actions-en'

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

export const actionsZh: Record<keyof typeof actionsEn, Message> = {
  'engine.action.chooseSwapZoneCards': (p: MessageParams) => `选择至多 ${p.count} 张水晶或火花卡牌放入交换区`,
  'engine.action.chooseSwapZoneCardToGain': '从交换区选择一张水晶或火花卡牌获得',
  'engine.action.revealSpecificDeckPutIntoPlay': '选择一张已揭示的卡牌置入场上。将另一张放回牌库底。',
  'engine.action.placeSpecificDeckCard': '选择一张已揭示的卡牌放回法师专属牌库顶部或底部',
  'engine.action.chooseDevourSupplyPile': '选择一个要吞噬的供牌堆',
  'engine.action.chooseMostExpensiveDevourSupplyPile': '选择费用最高的供牌堆吞噬',
  'engine.action.chooseSecondMostExpensiveDevourSupplyPile': '选择费用第二高的供牌堆吞噬',
  'engine.action.chooseLeastExpensiveDevourSupplyPile': '选择一个费用最低的供牌堆吞噬',
  'engine.action.chooseSupplyPileForTreasure': '为此宝藏选择一个供牌堆',
  'engine.action.chooseSupplyCard': (p: MessageParams) => `选择一张${cardTypeZh(p.type)}供牌堆卡牌获得`,
  'engine.action.chooseSupplyCardToPlace': (p: MessageParams) => `选择一张${cardTypeZh(p.type)}供牌堆卡牌置于手牌`,
  'engine.action.chooseLeastExpensiveSupplyCard': (p: MessageParams) => `从费用最低的${cardTypeZh(p.type)}供牌堆选择一张卡牌获得`,
  'engine.action.chooseLeastExpensiveSupplyCardToPlace': (p: MessageParams) => `从费用最低的${cardTypeZh(p.type)}供牌堆选择一张卡牌置于手牌`,
  'engine.action.chooseAffordableSupplyCard': (p: MessageParams) => `选择一张费用不超过 ${p.maxCost} 以太的${cardTypeZh(p.type)}供牌堆卡牌获得`,
  'engine.action.chooseLeastExpensiveAffordableSupplyCard': (p: MessageParams) => `从费用最低的${cardTypeZh(p.type)}供牌堆选择一张费用不超过 ${p.maxCost} 以太的卡牌获得`,
  'engine.action.destroyCardsFromHandOrDiscard': (p: MessageParams) => `从手牌或弃牌堆摧毁 ${p.count} 张牌`,
  'engine.action.choosePreppedSpellOrSkip': '选择一张已准备法术施放，或跳过',
  'engine.action.choosePreppedSpell': '选择一张已准备法术施放',
  'engine.action.choosePlayerDiscardTopCard': '选择一名玩家弃掉其牌库顶牌',
  'engine.action.choosePlayerToExile': '选择一名玩家，从其处放逐卡牌',
  'engine.action.chooseCardsToExile': (p: MessageParams) => `选择 ${p.count} 张牌放逐`,
  'engine.action.choosePlayer': '选择一名玩家',
  'engine.action.chooseOneCardToDiscard': (p: MessageParams) => `选择一张牌弃掉（还剩 ${p.remaining} 张）`,
  'engine.action.chooseCardsToDiscard': (p: MessageParams) => `选择 ${p.count} 张牌弃掉`,
  'engine.action.chooseUpToCardsToDiscard': (p: MessageParams) => `最多选择 ${p.count} 张牌弃掉`,
  'engine.action.chooseCardsToDiscardCollectively': (p: MessageParams) => `共同选择 ${p.count} 张牌弃掉`,
  'engine.action.discardGemsToReduceGraveholdDamage': (p: MessageParams) => `弃掉至多 ${p.count} 张宝石牌以减少墓都受到的伤害？`,
  'engine.action.chooseCardsToReturnToHand': (p: MessageParams) => `选择 ${p.count} 张符合条件的牌拿回手牌`,
  'engine.action.chooseUpToCardsToReturnToHand': (p: MessageParams) => `最多选择 ${p.count} 张符合条件的牌拿回手牌`,
  'engine.action.choosePlayerToShuffleDiscard': '选择一名玩家，将其弃牌堆洗回牌库',
  'engine.action.choosePlayerToDestroyFromDeck': '选择一名玩家，摧毁其牌库中的牌',
  'engine.action.choosePreppedSpellsToDiscard': (p: MessageParams) => `选择 ${p.count} 张已准备法术弃掉`,
  'engine.action.choosePreppedSpellsToDiscardCollectively': (p: MessageParams) => `共同选择 ${p.count} 张已准备法术弃掉`,
  'engine.action.choosePlayerToDestroyCard': '选择一名玩家摧毁一张牌',
  'engine.action.chooseFirstSimultaneousEffect': '选择第一个结算的同时效果',
  'engine.action.choosePlayedGemToReturn': '选择一张已打出的宝石牌拿回手牌',
  'engine.action.chooseAllyForTransferSpell': '选择一名盟友接收转移法术',
}
