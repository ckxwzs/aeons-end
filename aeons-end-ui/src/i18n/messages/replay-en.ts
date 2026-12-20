import type { Message, MessageParams } from './en'

export const replayEn = {
  'replay.open': 'Open replay',
  'replay.export': 'Export',
  'replay.import': 'Import',
  'replay.invalid': 'Invalid replay file',
  'replay.empty': 'This replay has no steps',
  'replay.readonly': 'Replay is read-only',
  'replay.start': 'Start',
  'replay.mismatch': (p: MessageParams) => `Replay mismatch at step ${p.count}`,
  'replay.controls': 'Replay controls',
  'replay.prev': 'Previous step',
  'replay.next': 'Next step',
  'replay.play': 'Play',
  'replay.pause': 'Pause',
  'replay.speed': 'Playback speed',
  'replay.speedOption': (p: MessageParams) => `${p.speed}x`,
  'replay.progress': 'Replay progress',
  'replay.step': (p: MessageParams) => `Step ${p.index} / ${p.total}`,
  'replay.exit': 'Exit replay',
} as const satisfies Record<string, Message>

export type ReplayMessageKey = keyof typeof replayEn
