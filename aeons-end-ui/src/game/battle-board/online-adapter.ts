import type { OnlineAction } from '../../components/battle-board/types'
import type { BoardSnapshot } from '../../components/battle-board/types'
import type { BattleBoardAdapter } from './adapter'

export function createOnlineBattleAdapter(
  snapshot: BoardSnapshot,
  disabled: boolean,
  act: (command: OnlineAction) => void,
): BattleBoardAdapter {
  return {
    mode: 'online',
    view: snapshot.view,
    seatIndex: snapshot.seatIndex,
    seq: snapshot.seq,
    connected: snapshot.connected,
    disabled,
    submit(command) {
      act(command)
    },
  }
}
