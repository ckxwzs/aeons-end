import type { Message, MessageParams } from './en'
import type { ReplayMessageKey } from './replay-en'

export const replayZh: Record<ReplayMessageKey, Message> = {
  'replay.open': '打开回放',
  'replay.export': '导出',
  'replay.import': '导入',
  'replay.invalid': '回放文件无效',
  'replay.empty': '此回放没有步骤',
  'replay.readonly': '回放为只读',
  'replay.start': '起始',
  'replay.mismatch': (p: MessageParams) => `回放第 ${p.count} 步出现不一致`,
  'replay.controls': '回放控制',
  'replay.prev': '上一步',
  'replay.next': '下一步',
  'replay.play': '播放',
  'replay.pause': '暂停',
  'replay.speed': '播放速度',
  'replay.speedOption': (p: MessageParams) => `${p.speed} 倍速`,
  'replay.progress': '回放进度',
  'replay.step': (p: MessageParams) => `第 ${p.index} / ${p.total} 步`,
  'replay.exit': '退出回放',
}
