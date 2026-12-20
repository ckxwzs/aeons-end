import { getCard } from '../data'
import type { GameState, NemesisCardDef, NemesisCardInPlay } from '../types'

export const TROGG_MINION_TAGS = ['orp', 'yud', 'zom'] as const

export function minionTagOf(game: GameState, minion: NemesisCardInPlay): string | undefined {
  if (minion.minionTag) return minion.minionTag
  const definition = getCard(minion.cardId) as NemesisCardDef | undefined
  return definition?.minionTag
}

export function minionMatchesTags(
  game: GameState,
  minion: NemesisCardInPlay,
  minionTags?: string[],
  cardIds?: string[],
): boolean {
  if (minion.cardType !== 'minion') return false
  if (cardIds && !cardIds.includes(minion.cardId)) return false
  if (!minionTags || minionTags.length === 0) return true
  const tag = minionTagOf(game, minion)
  if (!tag) return false
  return minionTags.some(candidate =>
    candidate === tag ||
    (candidate === 'trogg' && (TROGG_MINION_TAGS as readonly string[]).includes(tag)),
  )
}

export function matchingMinionsInPlay(
  game: GameState,
  minionTags?: string[],
  cardIds?: string[],
): NemesisCardInPlay[] {
  return game.nemesis.playArea.filter(minion => minionMatchesTags(game, minion, minionTags, cardIds))
}

export function countMinionsInPlay(
  game: GameState,
  minionTags?: string[],
  cardIds?: string[],
): number {
  return matchingMinionsInPlay(game, minionTags, cardIds).length
}

export function isTroggMinion(game: GameState, minion: NemesisCardInPlay): boolean {
  return minionMatchesTags(game, minion, ['trogg'])
}

export function troggMinionsInPlay(game: GameState): NemesisCardInPlay[] {
  return matchingMinionsInPlay(game, ['trogg'])
}
