import type { Message } from './en'
import type { PhaseHelpMessageKey } from './phase-help-en'

export const phaseHelpZh: Record<PhaseHelpMessageKey, Message> = {
  'rules.phase.setup': '选择两位不同的法师、一名天罚和九个供牌堆。若天罚有开局效果，先完成它要求的选择。',
  'rules.phase.casting': '先施放标有“必须”的法术。没有必须施放的法术时，可以保留其他法术，直接进入主要阶段。',
  'rules.phase.main': '打出宝石获得以太，用它购买卡牌、调整或开启裂隙、为技能充能。也可以打出遗物或准备法术。未使用的以太不会留到下一回合。',
  'rules.phase.discard_order': '依次选择本回合打出的牌放入弃牌堆，再将手牌补至五张。通常重建牌库时不洗牌，所以弃牌顺序会影响之后的抽牌。',
  'rules.phase.nemesis_main': '按高亮顺序结算场上的天罚牌。仆从会触发持续效果，天罚力量牌移除力量标记，最后一个标记移除时结算力量效果。',
  'rules.phase.nemesis_draw': '确认揭示的天罚牌。攻击牌立即结算；仆从和天罚力量牌通常留在场上。留意它们的即时效果和弃置条件。',
  'rules.phase.gameover': '查看结算原因。部分天罚有特殊失败条件，不只取决于剩余生命。',
}
