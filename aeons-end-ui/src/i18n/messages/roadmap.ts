import type { MessageParams } from './en'

export const roadmapEn = {
  'roadmap.boxKind.standalone': 'Standalone',
  'roadmap.boxKind.expansion': 'Expansion',
  'roadmap.boxKind.digital': 'Digital',
  'roadmap.boxKind.promo': 'Promo',
  'roadmap.boxStatus.available': 'Available',
  'roadmap.boxStatus.partial': 'Partially available',
  'roadmap.boxStatus.coming-soon': 'Coming soon',
  'roadmap.stat.mages': (p: MessageParams) => `Mages ${p.available}/${p.total}`,
  'roadmap.stat.nemeses': (p: MessageParams) => `Nemeses ${p.available}/${p.total}`,
  'roadmap.stat.supplySets': (p: MessageParams) => `Supply sets ${p.count}`,
  'roadmap.stat.treasures': (p: MessageParams) => `Treasures ${p.count}`,
  'roadmap.stat.upgradedBasics': (p: MessageParams) => `Upgraded basics ${p.count}`,
  'roadmap.stat.friends': (p: MessageParams) => `Friends ${p.count}`,
  'roadmap.stat.foes': (p: MessageParams) => `Foes ${p.count}`,
  'roadmap.stat.banners': (p: MessageParams) => `Banners ${p.count}`,
  'roadmap.stat.blankMages': (p: MessageParams) => `Blank Mages ${p.count}`,
} as const

export const roadmapZh = {
  'roadmap.boxKind.standalone': '独立盒',
  'roadmap.boxKind.expansion': '扩展',
  'roadmap.boxKind.digital': '数字版',
  'roadmap.boxKind.promo': '促销',
  'roadmap.boxStatus.available': '已收录',
  'roadmap.boxStatus.partial': '部分收录',
  'roadmap.boxStatus.coming-soon': '敬请期待',
  'roadmap.stat.mages': (p: MessageParams) => `法师 ${p.available}/${p.total}`,
  'roadmap.stat.nemeses': (p: MessageParams) => `天罚 ${p.available}/${p.total}`,
  'roadmap.stat.supplySets': (p: MessageParams) => `供给组 ${p.count}`,
  'roadmap.stat.treasures': (p: MessageParams) => `宝藏 ${p.count}`,
  'roadmap.stat.upgradedBasics': (p: MessageParams) => `升级基础天罚 ${p.count}`,
  'roadmap.stat.friends': (p: MessageParams) => `朋友 ${p.count}`,
  'roadmap.stat.foes': (p: MessageParams) => `敌人 ${p.count}`,
  'roadmap.stat.banners': (p: MessageParams) => `旗帜 ${p.count}`,
  'roadmap.stat.blankMages': (p: MessageParams) => `空白法师 ${p.count}`,
} as const
