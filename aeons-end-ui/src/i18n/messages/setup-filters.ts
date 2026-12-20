import type { MessageParams } from './en'

export const setupFiltersEn = {
  'setupFilters.marketExpansionNoSets': (p: MessageParams) =>
    `No market expansion is enabled. Select ${p.base} to fill the nine market slots.`,
  'setupFilters.marketExpansionMissingSlots': (p: MessageParams) =>
    `Enabled market expansions cannot fill all nine Template One market slots. Select ${p.base} or add another expansion.`,
} as const

export const setupFiltersZh = {
  'setupFilters.marketExpansionNoSets': (p: MessageParams) =>
    `尚未启用任何市场牌扩展。请选择“${p.base}”以填满九个市场槽位。`,
  'setupFilters.marketExpansionMissingSlots': (p: MessageParams) =>
    `已启用的市场牌扩展无法填满模板一的九个市场槽位。请选择“${p.base}”或启用其他扩展。`,
} as const
