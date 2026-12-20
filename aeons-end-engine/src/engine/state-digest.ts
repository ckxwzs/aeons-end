import type { GameState } from '../types'

/** Compact divergence check, not authentication. Retain decision barriers and all rule state. */
export function stateDigest(game: GameState): string {
  const { healthChangeEvents, chargeGainEvents, ...rules } = game
  const canonical = JSON.stringify(rules, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
  })
  let a = 0x811c9dc5
  let b = 5381
  for (let i = 0; i < canonical.length; i++) {
    const code = canonical.charCodeAt(i)
    a = Math.imul(a ^ code, 16777619)
    b = Math.imul(b, 33) ^ code
  }
  return [a, b].map(word => (word >>> 0).toString(16).padStart(8, '0')).join('')
}
