import type { GameState, PlayerState } from '../types'

export interface LogPart {
  text: string
  messageKey?: string
  params?: Record<string, string | number>
}

export interface ActionLog {
  text: string
  parts?: LogPart[]
}

// Only synchronous UI calls opt in. Outside capture, engine callers still receive plain English.
const captures = new WeakMap<GameState, LogPart[]>()

export function logMessage(game: GameState, text: string, messageKey: string, params: LogPart['params'] = {}): string {
  const parts = captures.get(game)
  if (!parts) return text
  // Keep boundaries through legacy action APIs that concatenate multiple messages.
  const index = parts.push({ text, messageKey, params }) - 1
  return `\u0000${index}\u0000`
}

export function chargeLog(game: GameState, player: PlayerState, amount: number): string {
  return logMessage(game, `${player.mageType} gains ${amount} charge (${player.charge}/${player.chargeThreshold})`,
    'log.effect.charge', { playerMageType: player.mageType, amount, charge: player.charge, threshold: player.chargeThreshold })
}

export function captureLogs(game: GameState, run: () => string[]): ActionLog[] {
  const captured: LogPart[] = []
  const previous = captures.get(game)
  captures.set(game, captured)
  try {
    return run().map(line => {
      if (!line.includes('\u0000')) return { text: line }
      const parts = line.split(/\u0000(\d+)\u0000/).map((text, index) =>
        index % 2 ? captured[Number(text)] ?? { text } : { text },
      ).filter(part => part.text)
      return { text: parts.map(part => part.text).join(''), parts }
    })
  } finally {
    if (previous) captures.set(game, previous)
    else captures.delete(game)
  }
}
