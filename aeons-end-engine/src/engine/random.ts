import type { GameState } from '../types'

const range = 0x100000000

export function isSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < range
}

export function newSeed(): number {
  return Math.floor(Math.random() * range)
}

/** Mulberry32. Keep the sequence stable for saved games, including seed zero. */
export function gameRandom(game: Pick<GameState, 'rngState'>): () => number {
  return () => {
    let x = game.rngState = (game.rngState + 0x6d2b79f5) >>> 0
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / range
  }
}
