import type { MessageParams } from './en'

export const upcomingContentEn = {
  'upcoming.open': 'Coming Soon',
  'upcoming.openHint': 'All seasons at a glance: included and upcoming content',
  'upcoming.title': 'Coming Soon',
  'upcoming.subtitle': 'Every released box, Mage and Nemesis through Season 9 and Digital. Available entries are marked; the rest are placeholders from the wiki.',
  'upcoming.close': 'Close coming soon list',
  'upcoming.summary': (p: MessageParams) => `${p.total} entries · ${p.mages} Mages · ${p.nemeses} Nemeses · ${p.expansions} expansions`,
  'upcoming.summarySeasons': (p: MessageParams) => `${p.seasons} seasons · ${p.boxes} boxes · Mages ${p.mages} (${p.magesAvailable} available) · Nemeses ${p.nemeses} (${p.nemesesAvailable} available)`,
  'upcoming.noRoster': 'This box lists no Mages or Nemeses.',
  'upcoming.type.mage': 'Mage',
  'upcoming.type.nemesis': 'Nemesis',
  'upcoming.type.expansion': 'Expansion',
  'upcoming.chineseName': 'Chinese name',
  'upcoming.chineseNamePlaceholder': 'N/A',
  'upcoming.status': 'Coming Soon',
} as const

export const upcomingContentZh = {
  'upcoming.open': '敬请期待',
  'upcoming.openHint': '按赛季总览全部内容：已收录与敬请期待',
  'upcoming.title': '敬请期待',
  'upcoming.subtitle': '收录第 1 季至第 9 季及数字版的全部扩展盒、法师与天罚；已实现的条目标记为已收录，其余为 Wiki 占位数据。',
  'upcoming.close': '关闭敬请期待列表',
  'upcoming.summary': (p: MessageParams) => `共 ${p.total} 条 · 法师 ${p.mages} · 天罚 ${p.nemeses} · 扩展 ${p.expansions}`,
  'upcoming.summarySeasons': (p: MessageParams) => `${p.seasons} 个赛季/分类 · ${p.boxes} 个盒/扩展 · 法师 ${p.mages}（已收录 ${p.magesAvailable}）· 天罚 ${p.nemeses}（已收录 ${p.nemesesAvailable}）`,
  'upcoming.noRoster': '此盒未列出法师或天罚。',
  'upcoming.type.mage': '法师',
  'upcoming.type.nemesis': '天罚',
  'upcoming.type.expansion': '扩展',
  'upcoming.chineseName': '中文名',
  'upcoming.chineseNamePlaceholder': '暂无',
  'upcoming.status': '敬请期待',
} as const
