import type { Message, MessageParams } from './en'

const rangeEffectsEn: Record<string, string> = {
  '0-3': 'place four husks',
  '4-6': 'discard a prepped spell, then place two husks',
  '7-10': 'Gravehold suffers 5 damage',
  '11-12': 'the lowest-life player suffers 3 damage, then discard a husk',
  '13+': 'the players lose',
}

const rangeEffectsZh: Record<string, string> = {
  '0-3': '放置 4 只幼虫',
  '4-6': '弃掉一张已准备法术，再放置 2 只幼虫',
  '7-10': '墓都承受 5 点伤害',
  '11-12': '生命最低的玩家承受 3 点伤害，再弃掉 1 只幼虫',
  '13+': '玩家失败',
}

export const swarmEn = {
  'swarm.huskCount': 'Husks',
  'swarm.huskCountAria': (p: MessageParams) => `Husks in play: ${p.count} of ${p.max}`,
  'log.swarm.trigger': (p: MessageParams) =>
    `Carapace Queen Swarm (${p.count} husks, ${p.range}): ${rangeEffectsEn[String(p.range)] ?? 'resolve the matching tier'}`,
  'log.swarm.unleash': (p: MessageParams) =>
    `Carapace Queen unleashes: place ${p.amount} husk(s) (${p.count} currently in play)`,
} as const satisfies Record<string, Message>

export type SwarmMessageKey = keyof typeof swarmEn

export const swarmZh: Record<SwarmMessageKey, Message> = {
  'swarm.huskCount': '幼虫',
  'swarm.huskCountAria': (p: MessageParams) => `场上幼虫数量：${p.count} / ${p.max}`,
  'log.swarm.trigger': (p: MessageParams) =>
    `甲壳女王集群（当前 ${p.count} 只幼虫，${p.range} 档）：${rangeEffectsZh[String(p.range)] ?? '结算匹配档位'}`,
  'log.swarm.unleash': (p: MessageParams) =>
    `甲壳女王爆发：放置 ${p.amount} 只幼虫（当前场上 ${p.count} 只）`,
}
