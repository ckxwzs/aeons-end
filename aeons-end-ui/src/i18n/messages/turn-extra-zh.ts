import type { Message } from './en'
import type { turnExtraEn } from './turn-extra-en'

export const turnExtraZh: Record<keyof typeof turnExtraEn, Message> = {
  'turnOrder.wild': '万能牌',
  'turnOrder.unknown': '未知',
}
