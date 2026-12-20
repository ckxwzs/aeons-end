import type { Message, MessageParams as P } from './en'
import type { extraEEn } from './extra-e-en'

const breachActions: Record<string, string> = { focus: '调整', open: '开启' }

function breachActionNames(value: string | number) {
  return String(value).split('/').map(action => breachActions[action] ?? action).join('/')
}

function breachLabelsZh(value: string | number) {
  return String(value).split(',').map(index => `裂隙 ${index}`).join('、')
}

export const extraEZh: Record<keyof typeof extraEEn, Message> = {
  'log.extraE.noEligibleCardsToExile': '没有符合条件的卡牌可放逐',
  'log.extraE.noCardsAvailableToDiscard': '没有可弃掉的牌',
  'log.extraE.noCardsToDiscardCollectively': '没有可共同弃掉的牌',
  'log.extraE.noEligibleCardsInDiscard': '弃牌堆中没有符合条件的牌',
  'log.extraE.shuffleDiscardIntoDeck': (p: P) => `${p.player}将弃牌堆洗入牌库`,
  'log.extraE.noEligiblePreppedSpell': '没有符合条件的已准备法术',
  'log.extraE.noPreppedSpellsToDiscardCollectively': '没有可共同弃掉的已准备法术',
  'log.extraE.sourceCardUnavailableToDestroy': '源卡牌已不可摧毁',
  'log.extraE.noCardsAvailableToDestroy': '没有可摧毁的牌',
  'log.extraE.noEffectOptionAvailable': '当前没有可用的效果选项',
  'log.extraE.optionalEffectUnavailable': '该可选效果不可用',
  'log.extraE.nextBreachActionCostReduction': (p: P) => `下一次裂隙${breachActionNames(p.actions)}行动少花费 ${p.amount} 点以太`,
  'log.extraE.anySpellsPrepBreaches': (p: P) => `本回合${breachLabelsZh(p.breaches)}可准备任意数量的法术`,
  'log.extraE.upToSpellsPrepBreaches': (p: P) => `本回合${breachLabelsZh(p.breaches)}最多可准备 ${p.limit} 张法术`,
  'log.extraE.anySpellsPrepEachBreach': '本回合每座裂隙均可准备任意数量的法术',
  'log.extraE.upToSpellsPrepEachBreach': (p: P) => `本回合每座裂隙最多可准备 ${p.limit} 张法术`,
  'log.extraE.noPlayedGemToReturn': '没有可收回的已打出宝石',
  'log.extraE.returnedCardToHand': (p: P) => `将${p.targetCardId}收回手牌`,
  'log.extraE.noTransferSpellPending': '没有待处理的转移法术',
  'log.extraE.noAllyTransferReturnsToOwner': '没有可用的盟友；转移法术将返回其拥有者',
  'log.extraE.transferSpellReturns': (p: P) => `转移法术将返回${p.player}的手牌`,
  'log.extraE.noPreppedSpellAvailable': '没有可用的已准备法术',
  'log.extraE.noPreppedSpellSelected': '尚未选择已准备法术',
  'log.extraE.selectedPreppedSpellUnavailable': '所选已准备法术已不可用',
  'log.extraE.selectedCardNotSpell': '所选卡牌不是法术',
}
