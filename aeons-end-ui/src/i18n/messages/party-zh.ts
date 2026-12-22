import type { MessageParams } from './en'

export const partyZh = {
  'party.playerCount': '玩家人数',
  'party.playerCountOption': (p: MessageParams) => `${p.count} 人`,
  'party.hotseat': '同屏交接',
  'party.kicker': (p: MessageParams) => `准备开启裂隙 · ${p.count} 人`,
  'party.intro': (p: MessageParams) => {
    const count = Number(p.count)
    const mages = count === 1 ? '一名' : count === 2 ? '两名' : `${count} 名`
    return `选择${mages}法师、一名天罚和九张市场卡牌。`
  },
} as const
