import type { Message, MessageParams as P } from './en'
import type { nemesisEffectsEn } from './nemesis-effects-en'

const counterNames: Record<string, string> = { fury: '愤怒', nemesis: '天罚', unleash: '爆发' }

function counterName(counter: string | number) {
  return counterNames[String(counter)] ?? String(counter)
}

function tokenName(token: string | number) {
  return token === 'nemesis' ? '天罚' : token === 'terror' ? '黄铜恐魔' : String(token)
}

function regionName(region: string | number) {
  const match = /^([aw])(\d+)$/.exec(String(region))
  if (!match) return String(region)
  return `${match[1] === 'a' ? '护甲格' : '黄铜恐魔标记区'} ${match[2]}`
}

export const nemesisEffectsZh: Record<keyof typeof nemesisEffectsEn, Message> = {
  'log.nemesisEffect.counterGain': (p: P) => `${p.nemesis}获得 ${p.amount} 点${counterName(p.counter)}（${p.total}）`,
  'log.nemesisEffect.counterLose': (p: P) => `${p.nemesis}失去 ${p.amount} 点${counterName(p.counter)}（${p.total}）`,
  'log.nemesisEffect.unleash': (p: P) => `${p.nemesis}爆发（${counterName(p.counter)}：${p.count}）`,
  'log.nemesisEffect.resolveStrike': (p: P) => `结算猛袭牌：${p.targetCardId}`,
  'log.nemesisEffect.returnStrike': (p: P) => `将猛袭牌${p.targetCardId}放回猛袭牌库`,
  'log.nemesisEffect.corruptionReturned': (p: P) => `将${p.targetCardId}放回腐化牌库底部`,
  'log.nemesisEffect.corruptionDiscarded': (p: P) => `将${p.targetCardId}置入${p.playerMageType}的弃牌堆`,
  'log.nemesisEffect.vortexPlaced': (p: P) => `将${p.targetCardId}放入${p.deck}`,
  'log.nemesisEffect.vortexExpunge': (p: P) => `污秽神谕发动驱逐；从${p.player}开始依次发牌`,
  'log.nemesisEffect.vortexCastSpellPlaced': (p: P) => `将${p.targetCardId}放入漩涡`,
  'log.nemesisEffect.prophecyCardPlaced': (p: P) => `将${p.targetCardId}面朝上置于${p.sourceCardId}下方`,
  'log.nemesisEffect.prophecyDeckBottom': (p: P) => `将${p.targetCardId}置于${p.deck}底部`,
  'log.nemesisEffect.prophecyDeckPlayed': (p: P) => `从${p.deck}打出${p.targetCardId}`,
  'log.nemesisEffect.prophecyPlayedUnder': (p: P) => `从${p.sourceCardId}下方打出${p.targetCardId}`,
  'log.nemesisEffect.exileSupply': (p: P) => `从供牌堆放逐${p.targetCardId}`,
  'log.nemesisEffect.exiled': (p: P) => `放逐${p.cards}`,
  'log.nemesisEffect.subBoardTokenPlaced': (p: P) => `在${regionName(p.region)}放置了一个标记`,
  'log.nemesisEffect.subBoardTokenMoved': (p: P) => `将${tokenName(p.token)}标记移动到${regionName(p.region)}`,
  'log.nemesisEffect.subBoardTokenAdvanced': (p: P) => `将${tokenName(p.token)}标记推进到${regionName(p.region)}`,
  'log.nemesisEffect.subBoardTokensRemoved': (p: P) => `移除了 ${p.count} 个${tokenName(p.token)}标记`,
  'log.nemesisEffect.subBoardTokenRemoved': (p: P) => `从${regionName(p.region)}移除了${tokenName(p.token)}标记`,
  'log.nemesisEffect.minionLifeGained': (p: P) => `${p.targetCardId}获得 ${p.amount} 点生命（${p.life}）`,
  'log.nemesisEffect.minionLifeSet': (p: P) => `${p.targetCardId}的生命设为 ${p.amount} 点`,
  'log.nemesisEffect.minionReturnsToPlay': (p: P) => `仆从${p.targetCardId}返回场上`,
  'log.nemesisEffect.minionsReturnToPlay': (p: P) => `${p.cards}返回场上，不结算持续效果`,
  'log.nemesisEffect.cardsPlacedUnderMinion': (p: P) => `将 ${p.count} 张牌置于${p.targetCardId}下方`,
  'log.nemesisEffect.finalityEntersPlay': (p: P) => `${p.targetCardId}进入场上，生命为 ${p.life}`,
  'log.nemesisEffect.powerTokenLost': (p: P) => `${p.targetCardId}失去 1 个力量标记（剩余 ${p.remaining} 个）`,
}
