import type { Message, MessageParams as P } from './en'
import type { nemesisTurnEn } from './nemesis-turn-en'

export const nemesisTurnZh: Record<keyof typeof nemesisTurnEn, Message> = {
  'log.nemesis.emptySupply': (p: P) => `${p.targetCardId}供牌堆已空，不执行吞噬`,
  'log.nemesis.devour': (p: P) => `吞噬了 ${p.count} 张${p.targetCardId}`,
  'log.nemesis.drawPhase': '天罚主要阶段结束，进入抽牌阶段',
  'log.nemesis.waiting': (p: P) => `等待结算：${p.targetCardId}`,
  'log.nemesis.persistent': (p: P) => `结算${p.targetCardId}的持续效果${p.count ? `（共 ${p.count} 组）` : ''}`,
  'log.nemesis.placed': (p: P) => `${p.targetCardId}本回合入场，不移除力量标记`,
  'log.nemesis.countdown': (p: P) => `${p.targetCardId}失去 1 个力量标记（剩余 ${p.count} 个）`,
  'log.nemesis.depleted': (p: P) => `${p.targetCardId}的力量标记已耗尽${p.count ? `，结算 ${p.count} 组效果` : ''}`,
  'log.nemesis.empty': '天罚牌库已空，改为爆发三次',
  'log.nemesis.reveal': (p: P) => `揭示天罚牌：${p.targetCardId}`,
  'log.nemesis.ability': (p: P) => `结算${p.targetCardId}前可发动技能：${p.ability}`,
  'log.nemesis.ignored': (p: P) => `${p.targetCardId}不产生效果，也不入场`,
  'log.nemesis.attack': (p: P) => `抽到天罚攻击牌：${p.targetCardId}，立即结算`,
  'log.nemesis.immediate': (p: P) => `结算 ${p.count} 组即时效果`,
  'log.nemesis.enter': (p: P) => `抽到${p.type === 'minion' ? '天罚仆从牌' : '天罚力量牌'}：${p.targetCardId}，置入场上`,
  'log.nemesis.complete': '天罚回合结束',
  'log.nemesis.strike': '天罚回合结束时，狂怒之裔发动猛袭',
  'log.nemesis.finality': '永恒者每有 3 个天罚标记，就召唤一张终局牌',
  'log.nemesis.prophecy': '两度亡者先知将预言牌库顶牌置入场上',
}
