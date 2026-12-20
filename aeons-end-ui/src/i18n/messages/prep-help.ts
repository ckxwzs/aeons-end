import type { Message, MessageParams } from './en'

export const prepHelpEn = {
  'prepHelp.mustCast.title': 'Cast mandatory spells before the Main Phase',
  'prepHelp.mustCast.detail': (p: MessageParams) =>
    `Spells prepped on closed Breaches must be cast during the Casting Phase: ${p.spells}. Spells prepped on opened Breaches may stay prepped and you can enter the Main Phase without casting them.`,
  'prepHelp.mustCast.item': (p: MessageParams) => `${p.card} (Breach ${p.breach}, closed)`,
  'prepHelp.mustCast.badge': 'Must cast',
  'prepHelp.mustCast.tooltip': 'Prepped on a closed Breach: cast this spell before entering the Main Phase.',
  'prepHelp.castingEnd.title': 'End of Casting Phase choice',
  'prepHelp.castingEnd.detail': (p: MessageParams) =>
    `Choose Activate to resolve ${p.card}'s end-of-Casting-Phase effect, or Skip to leave it unused. Skipping does not resolve or consume the effect.`,
  'prepHelp.castingEnd.item': (p: MessageParams) => `${p.card} — ${p.effects}`,
  'prepHelp.passive.chargeBadge': (p: MessageParams) => `On damage: +${p.amount} charge`,
  'prepHelp.passive.damageBadge': 'On damage: triggers',
  'prepHelp.passive.tooltip': (p: MessageParams) =>
    `${p.card} is a while-prepped effect that triggers automatically only when its owner suffers damage.`,
  'prepHelp.passive.clickHint': (p: MessageParams) =>
    `${p.card} gains ${p.amount} charge automatically only when its owner suffers damage while it is prepped. It cannot be activated manually and does not trigger without damage.`,
  'prepHelp.passive.triggerHint': (p: MessageParams) =>
    `${p.card} triggered automatically from suffering damage.`,
} as const satisfies Record<string, Message>

export type PrepHelpKey = keyof typeof prepHelpEn

export const prepHelpZh: Record<PrepHelpKey, Message> = {
  'prepHelp.mustCast.title': '进入主要阶段前须先施放必须施放的法术',
  'prepHelp.mustCast.detail': (p: MessageParams) =>
    `准备在关闭裂隙上的法术必须在施法阶段施放：${p.spells}。准备在已开启裂隙上的法术可以保留，无需施放即可进入主要阶段。`,
  'prepHelp.mustCast.item': (p: MessageParams) => `${p.card}（裂隙 ${p.breach}，未开启）`,
  'prepHelp.mustCast.badge': '必须施放',
  'prepHelp.mustCast.tooltip': '准备在关闭的裂隙上：进入主要阶段前必须施放此法术。',
  'prepHelp.castingEnd.title': '施法阶段结束选择',
  'prepHelp.castingEnd.detail': (p: MessageParams) =>
    `选择“激活”以结算${p.card}在施法阶段结束时的效果，或选择“跳过”保留不用。跳过不会结算或消耗该效果。`,
  'prepHelp.castingEnd.item': (p: MessageParams) => `${p.card}：${p.effects}`,
  'prepHelp.passive.chargeBadge': (p: MessageParams) => `受伤时：+${p.amount} 充能`,
  'prepHelp.passive.damageBadge': '受伤时触发',
  'prepHelp.passive.tooltip': (p: MessageParams) =>
    `${p.card} 是准备状态下的触发效果，仅当其拥有者受到伤害时自动结算。`,
  'prepHelp.passive.clickHint': (p: MessageParams) =>
    `${p.card} 仅在准备状态下其拥有者受到伤害时自动获得 ${p.amount} 点充能。不能手动发动，也不会在没有受伤时触发。`,
  'prepHelp.passive.triggerHint': (p: MessageParams) =>
    `${p.card} 因拥有者受到伤害而自动触发。`,
}

export function prepHelpText(
  locale: 'en' | 'zh',
  key: PrepHelpKey,
  params: MessageParams = {},
): string {
  const message = (locale === 'zh' ? prepHelpZh : prepHelpEn)[key]
  return typeof message === 'function' ? message(params) : message
}
