import { getCard } from '@engine/data'
import { getNemesisLivePreview, type NemesisLivePreview } from '@engine/nemesis/preview'
import type { GameState, NemesisCardInPlay, NemesisDifficulty } from '@engine/types'

const DIFFICULTIES = new Set<NemesisDifficulty>(['beginner', 'standard', 'increased', 'extinction'])
const HIDDEN_CARD = 'unknown'

export interface PublicNemesisLiveSource {
  type: string
  hp: number
  maxHp?: number
  difficulty?: string
  deckCount: number
  playArea: Array<{
    cardId: string
    lifeTokens?: number
    powerTokens?: number
    position?: number
    minionTag?: string
    underCards?: string[]
  }>
  counters?: Record<string, number>
  subBoardTokens?: Array<{
    tokenId: string
    regionId: string
    lifeTokens?: number
    maxLifeTokens?: number
  }>
  setAsideCards?: Array<{
    cardId: string
    lifeTokens?: number
    powerTokens?: number
    position?: number
    minionTag?: string
    underCards?: string[]
  }>
  specificDeckCount?: number
  specificDiscardCount?: number
  corruptionDeckCount?: number
}

function repeat(count: number | undefined, value: string): string[] {
  const total = typeof count === 'number' && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  return Array.from({ length: total }, () => value)
}

function cardTypeOf(cardId: string): 'minion' | 'power' | 'attack' {
  try {
    const type = getCard(cardId)?.type
    if (type === 'minion' || type === 'power') return type
  } catch {
    // Unknown projected identifiers fall back to a plain attack card.
  }
  return 'attack'
}

type PublicNemesisCard = PublicNemesisLiveSource['playArea'][number]

function publicPlayAreaCard(card: PublicNemesisCard, index: number): NemesisCardInPlay {
  return {
    cardId: card.cardId,
    cardType: cardTypeOf(card.cardId),
    placedAt: card.position ?? index + 1,
    instanceId: `public-nemesis-card-${index}`,
    lifeTokens: card.lifeTokens,
    powerTokens: card.powerTokens,
    ...(card.minionTag ? { minionTag: card.minionTag } : {}),
    ...(card.underCards ? { underCards: card.underCards } : {}),
  }
}

function publicSetAsideCard(card: PublicNemesisCard, index: number): NemesisCardInPlay {
  return {
    cardId: card.cardId,
    cardType: cardTypeOf(card.cardId),
    placedAt: card.position ?? -(index + 1),
    instanceId: `public-set-aside-${index}`,
    lifeTokens: card.lifeTokens,
    powerTokens: card.powerTokens,
    ...(card.minionTag ? { minionTag: card.minionTag } : {}),
    ...(card.underCards ? { underCards: card.underCards } : {}),
  }
}

function knownCardId(cardId: string | undefined): string | undefined {
  return typeof cardId === 'string' && cardId.length > 0 && cardId !== HIDDEN_CARD ? cardId : undefined
}

/**
 * Build the engine's live Nemesis preview from the public board projection only.
 * Private deck contents stay as counts/placeholders and are removed from the
 * returned preview; hidden information never reaches the rendered panel.
 */
export function buildProjectedLivePreview(
  source: PublicNemesisLiveSource,
  publicTopCardId?: string,
): NemesisLivePreview | null {
  if (!source || typeof source.type !== 'string' || source.type.length === 0) return null
  const difficulty = source.difficulty && DIFFICULTIES.has(source.difficulty as NemesisDifficulty)
    ? source.difficulty as NemesisDifficulty
    : 'standard'
  const corruption = source.type === 'crooked_mask' || source.type === 'crooked_mask_core'
  const specificCount = corruption
    ? source.corruptionDeckCount ?? source.specificDeckCount
    : source.specificDeckCount
  const strikePlaceholder = source.type === 'horde_crone'
    ? 'orp'
    : source.type === 'blight_lord'
      ? 'tainted_jade'
      : HIDDEN_CARD
  const publicTop = knownCardId(publicTopCardId)

  const game = {
    nemesis: {
      definitionId: source.type,
      name: '',
      type: source.type,
      hp: source.hp,
      maxHp: source.maxHp ?? source.hp,
      difficultyLevel: 0,
      difficulty,
      deck: repeat(source.deckCount, HIDDEN_CARD),
      discard: [],
      strikeDeck: repeat(specificCount, strikePlaceholder),
      strikeDiscard: repeat(source.specificDiscardCount, source.type === 'the_timeless' ? 'finality' : HIDDEN_CARD),
      ...(corruption ? { corruptionDeck: repeat(specificCount, HIDDEN_CARD) } : {}),
      counters: { ...(source.counters ?? {}) },
      playArea: (source.playArea ?? []).map(publicPlayAreaCard),
      setAsideCards: (source.setAsideCards ?? []).map(publicSetAsideCard),
      subBoardTokens: (source.subBoardTokens ?? []).map((token, index) => ({
        instanceId: `public-token-${index}`,
        tokenId: token.tokenId,
        regionId: token.regionId,
        lifeTokens: token.lifeTokens,
        maxLifeTokens: token.maxLifeTokens,
      })),
      tierAnnounced: [],
    },
    players: [],
    market: { piles: [] },
    gravehold: { hp: 0, maxHp: 0 },
    currentTurn: 'nemesis',
    currentPhase: 'nemesis_main',
    cardInstanceStates: {},
  } as unknown as GameState

  const preview = getNemesisLivePreview(game)
  if (!preview) return null
  if (preview.mechanic === 'gluttons') {
    preview.topCardId = publicTop
  } else if (preview.mechanic === 'timeless') {
    preview.topCardId = publicTop
  } else if (preview.mechanic === 'prophet') {
    preview.topProphecyCardId = publicTop
  } else if (preview.mechanic === 'horde') {
    preview.nextTroggCardId = publicTop
  }
  return preview
}
