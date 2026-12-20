import type { Message } from './en'

export const turnExtraEn = {
  'turnOrder.wild': 'Wild',
  'turnOrder.unknown': 'Unknown',
} as const satisfies Record<string, Message>
