import type { Message, MessageParams } from './en'
import type { DecisionHelpKey } from './decision-help-en'

export const decisionHelpZh: Record<DecisionHelpKey, Message> = {
  'decision.help.fallback': '按照高亮选项继续操作。',
  'decision.help.chooseOne': (p: MessageParams) => (Number(p.count) === 1
    ? '只有一个可用选项，选择它继续。'
    : `从 ${p.count} 个选项中恰好选择一项，结果会立即结算。`),
  'decision.help.chooseOptional': '此步骤可选：选择接受项以生效，或跳过以放弃。',
  'decision.help.chooseTokenAmount': (p: MessageParams) => `选择 ${p.min} 到 ${p.max} 之间的整数个脉冲标记（现有 ${p.available} 个）${Number(p.min) === 0 ? '，选 0 即不消耗' : ''}，如有确认按钮再点击确认。`,
  'decision.help.selectCardsExact': (p: MessageParams) => `选择恰好 ${p.count} 张牌${Number(p.reorderable) ? '，并按你想要顺序排列' : ''}，如有确认按钮再点击确认。`,
  'decision.help.selectCardsRange': (p: MessageParams) => `选择 ${p.min} 至 ${p.max} 张牌；至少需要 ${p.min} 张${Number(p.reorderable) ? '，确认前可调整所选卡牌的顺序' : ''}。`,
  'decision.help.selectCardsOptional': (p: MessageParams) => (Number(p.max) === 0
    ? '当前没有可选的牌，选择跳过即可继续。'
    : `可选：选择至多 ${p.max} 张牌，也可以不选并跳过${Number(p.reorderable) ? '；所选卡牌可调整顺序' : ''}。`),
  'decision.help.distributeCards': (p: MessageParams) => `确认前把全部 ${p.cards} 张牌分配给列出的玩家；每张牌会进入${p.destination === 'deck_top' ? '该玩家牌库顶' : '该玩家的弃牌堆'}。`,
  'decision.help.placeSpecificDeckCard': (p: MessageParams) => `从剩余的 ${p.count} 张已揭示卡牌中选择一张，放到法师专属牌库顶或牌库底。`,
  'decision.help.selectPreppedSpell': (p: MessageParams) => {
    if (Number(p.repeat)) return '再次确认同一张已准备法术，以第二次施放它。'
    return Number(p.allowSkip)
      ? `从 ${p.count} 张已准备法术中选择一张施放，或跳过以不施放。`
      : `从 ${p.count} 张已准备法术中选择一张施放；此选择为必需。`
  },
  'decision.help.selectBreach': (p: MessageParams) => {
    if (p.action === 'focus') return `从 ${p.count} 座裂隙中选择一座进行调整。`
    if (p.action === 'attach') return `从 ${p.count} 座裂隙中选择一张卡牌要附着的裂隙。`
    return `从 ${p.count} 座符合条件的裂隙中选择一座。`
  },
  'decision.help.selectConjureBreach': '选择一座符合条件的裂隙以准备被召唤的法术，或跳过并将它放回牌库顶。',
  'decision.help.selectExhaustBreach': '选择要在此精疲力尽步骤中摧毁的裂隙；此选择为必需。',
  'decision.help.selectPreppedSpells': (p: MessageParams) => {
    const rule = Number(p.min) === Number(p.max) && Number(p.min) > 0
      ? `选择恰好 ${p.min} 张已准备法术`
      : Number(p.min) === 0
        ? `可选：选择至多 ${p.max} 张已准备法术，也可以不选并跳过`
        : `选择 ${p.min} 至 ${p.max} 张已准备法术；至少需要 ${p.min} 张`
    return `${rule}${Number(p.confirmSelection) ? '，然后按确认结算选择' : ''}。`
  },
  'decision.help.selectCollectiveCards': (p: MessageParams) => {
    if (Number(p.repeat)) return '再次确认高亮的法术，以第二次施放它。'
    if (Number(p.min) === Number(p.max) && Number(p.min) > 0) return `为此共同效果选择恰好 ${p.min} 张牌，如有确认按钮再点击确认。`
    if (Number(p.min) === 0) return `可选：为此共同效果选择至多 ${p.max} 张牌，也可以不选并跳过。`
    return `为此共同效果选择 ${p.min} 至 ${p.max} 张牌；至少需要 ${p.min} 张。`
  },
  'decision.help.selectLifeTarget': (p: MessageParams) => `从 ${p.count} 个可选目标中选择一个恢复生命。`,
  'decision.help.selectPlayerTarget': (p: MessageParams) => {
    const details = [
      Number(p.damage) ? '每名玩家将承受的伤害显示在其选项上' : '',
      Number(p.discard) ? '所选玩家需按提示弃牌' : '',
    ].filter(Boolean)
    return `从 ${p.count} 名符合条件的玩家中选择一名${details.length ? `：${details.join('；')}` : ''}；只能选择一名玩家。`
  },
  'decision.help.confirmOracleTarget': '确认将继续以天罚为目标，取消则可改选其他伤害目标。',
  'decision.help.selectMarketPile': (p: MessageParams) => `从列出的 ${p.count} 个供牌堆中选择一个；此选择为必需。`,
  'decision.help.selectSetupDevourPile': (p: MessageParams) => `选择要吞噬的供牌堆；包含本次在内还需选择 ${p.remaining} 次。`,
  'decision.help.selectSetupExiledPile': '从费用最高的供牌堆中选择一个，作为放逐牌堆的起始牌。',
  'decision.help.selectSetupSupplyReplacement': (p: MessageParams) => `选择一个供牌堆，用替换牌替换它${Number(p.more) ? '；之后还有一次替换' : ''}。`,
  'decision.help.reorderTurnOrder': (p: MessageParams) => `把已揭示的 ${p.count} 张回合顺序卡拖动排列成你想要的顺序；每张卡都必须恰好使用一次。`,
  'decision.help.selectTurnOrderCard': (p: MessageParams) => `从弃牌堆的 ${p.count} 张玩家回合顺序卡中选择一张，洗回回合顺序牌库。`,
  'decision.help.confirmTurnOrderReveal': '确认以揭示回合顺序牌库顶的牌并继续。',
  'decision.help.chooseTurnOrderPosition': '将已揭示的回合顺序卡放到回合顺序牌库顶或牌库底。',
  'decision.help.confirmNemesisDraw': (p: MessageParams) => (p.source === 'specific_deck'
    ? '揭示抽到的天罚专属牌，然后确认以结算其效果。'
    : '揭示抽到的天罚牌，然后确认以继续。'),
  'decision.help.confirmNemesisPower': '确认后推进这张天罚力量牌的倒计时。移除最后一个力量标记时才结算力量效果。',
  'decision.help.confirmNemesisPersistent': '确认以结算此天罚持续效果。',
  'decision.help.confirmNemesisEffect': '确认以结算这张天罚牌的效果。',
  'decision.help.confirmRevealedCard': '确认以结算已揭示卡牌的效果并继续。',
  'decision.help.confirmPreppedEffect': '确认以结算高亮已准备法术的效果。',
  'decision.help.confirmPlayerCardEffect': '确认以结算高亮触发卡牌的效果。',
  'decision.help.selectDamageTarget': (p: MessageParams) => `从 ${p.count} 个符合条件的敌人中选择一个承受伤害；只能选择列出的目标。`,
  'decision.help.allocateDividedDamage': (p: MessageParams) => (p.mode === 'players'
    ? `在玩家之间分配全部 ${p.total} 点伤害：左键增加 1 点，右键取消 1 点。必须分配完所有伤害才能结算。`
    : `检查在敌人之间分配的 ${p.total} 点伤害：左键增加 1 点，右键取消 1 点。结算前必须保持所有伤害都已分配。`),
  'decision.help.nemesisPowerCost': '选择用于支付这张天罚力量牌“弃置”代价的卡牌；完成支付后弃置该力量牌。',
  'decision.help.awaitCardMotions': '正在等待卡牌移动完成，无需选择。',
}
