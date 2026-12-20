import type { Message, MessageParams } from './en'
import type { ChoiceMessageKey } from './choices-en'

export const choicesZh: Record<ChoiceMessageKey, Message> = {
  'engine.prompt.choosePlayerToGainCorruption': '选择一名获得腐化牌的玩家',
  'engine.prompt.chooseDifferentPlayerToGainCorruption': (p: MessageParams) => `选择另一名获得腐化牌的玩家（${p.current}/${p.total}）`,
  'engine.prompt.choosePlayerToGainCorruptionProgress': (p: MessageParams) => `选择一名获得腐化牌的玩家（${p.current}/${p.total}）`,
  'engine.prompt.choosePlayerToGainCorruptionAndShuffle': '选择一名获得腐化牌并洗混其弃牌堆的玩家',
  'engine.prompt.resolveCorruptionBeforeCasting': '选择一张手牌中的腐化牌，在施放阶段前结算',
  'engine.prompt.resolveCorruptionDrawnThisTurn': '选择一张本回合抽到的腐化牌结算',
  'engine.prompt.choosePlayerToDestroyBreach': '选择一名摧毁其一座裂隙的玩家',
  'engine.prompt.chooseMageBreachToDestroy': (p: MessageParams) => `选择要摧毁的${p.mage}裂隙`,
  'engine.prompt.chooseBreachToDestroy': '选择要摧毁的裂隙',
  'engine.prompt.chooseHandCardToPlaceOnOwnDeck': '从手牌中选择一张放到你的牌库顶',
  'engine.prompt.choosePlayerToPlaceCardOnAllyDeck': '选择一名将牌放到盟友牌库上的玩家',
  'engine.prompt.chooseMageAllyToReceiveCardOnDeck': (p: MessageParams) => `选择一名${p.mage}的盟友，将一张牌放到其牌库顶`,
  'engine.prompt.chooseHandCardToPlaceOnAllyDeck': '从手牌中选择一张放到盟友的牌库顶',
  'engine.prompt.choosePlayerWithMostCrystals': '选择一名手牌中水晶最多的玩家',
  'engine.prompt.chooseCardsCostingTwoAetherToDiscard': (p: MessageParams) => `选择 ${p.count} 张费用为 2 点或更高的牌弃掉`,
  'engine.prompt.choosePlayerToShuffleHandIntoDeck': '选择一名将手牌洗入牌库的玩家',
  'engine.prompt.choosePlayerWithMostOpenedBreaches': '选择一名已开启裂隙最多的玩家',
  'engine.prompt.obliterateChoice': (p: MessageParams) => `${p.mage}：摧毁手牌中的四张牌，或承受 4 点伤害`,
  'engine.prompt.obliterateDestroyFour': '摧毁手牌中的四张牌',
  'engine.prompt.obliterateSufferFour': '承受 4 点伤害',
  'engine.prompt.lookAtTopCardMayDestroy': (p: MessageParams) => `查看你牌库顶的${p.card}。你可以摧毁它。`,
}
