import { getCard } from '../data'
import { createCardInstance, removeCardInstanceAt } from '../engine/card-instances'
import { getNemesisCardInstanceZone, recordCardMove } from '../engine/card-movement'
import { troggMinionsInPlay } from '../engine/minion-tags'
import { usesIncreasedDifficulty } from '../types'
import type { DamageTargetRef, GameState, NemesisCardDef } from '../types'
import type { NemesisDamageTargetContext, NemesisRuleModule } from './types'

const TROGG_DECK_ID = 'horde_crone'

function setupStartingTrogg(game: GameState): void {
  const deck = getNemesisCardInstanceZone(game, 'strike_deck')
  const removed = removeCardInstanceAt(game, deck.cards, deck.instanceIds, 0)
  if (!removed) return
  const definition = getCard(removed.cardId) as NemesisCardDef
  const placedAt = (game.nemesis.cardInstanceCounter ?? 0) + 1
  game.nemesis.cardInstanceCounter = placedAt
  const lifeBonus = usesIncreasedDifficulty(game.nemesis.difficulty)
    ? definition.increasedDifficultyLifeBonus ?? 0
    : 0
  createCardInstance(game, removed.cardId, true, removed.instanceId)
  game.nemesis.playArea.push({
    cardId: removed.cardId,
    cardType: 'minion',
    placedAt,
    instanceId: removed.instanceId,
    ...(game.nemesis.nemesisTurnNumber !== undefined
      ? { enteredOnNemesisTurn: game.nemesis.nemesisTurnNumber }
      : {}),
    lifeTokens: (definition.life ?? 0) + lifeBonus,
    ...(definition.minionTag ? { minionTag: definition.minionTag } : {}),
  })
  recordCardMove(game, removed.instanceId, removed.cardId,
    { zoneId: deck.zoneId, zone: 'strike_deck', ownerId: 'nemesis', index: 0 },
    { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: game.nemesis.playArea.length - 1 },
    'setup')
}

function troggTargetRefs(game: GameState, context: NemesisDamageTargetContext): DamageTargetRef[] {
  const troggs = troggMinionsInPlay(game)
  if (troggs.length === 0) return []
  return troggs.map(minion => {
    const existing = context.targets.find(target => target.kind === 'minion' && target.placedAt === minion.placedAt)
    return existing ?? {
      kind: 'minion' as const,
      id: `minion:${minion.placedAt}`,
      placedAt: minion.placedAt,
      cardId: minion.cardId,
      label: getCard(minion.cardId).name,
    }
  })
}

export const hordeCroneRules: NemesisRuleModule = {
  id: TROGG_DECK_ID,
  unleashEffects: [{ kind: 'play_top_nemesis_specific_deck_card', shuffleDiscardFirst: true }],
  setup: ({ game }) => {
    setupStartingTrogg(game)
  },
  damageTargetConstraint: (game, context) => {
    if (!game.nemesis.playArea.some(card => card.cardId === 'underworld_totem')) {
      return { targets: context.targets }
    }
    if (context.scope !== 'nemesis' && context.scope !== 'minion' && context.scope !== 'nemesis_or_minion') {
      return { targets: context.targets }
    }
    const targets = troggTargetRefs(game, context)
    return { targets: targets.length > 0 ? targets : context.targets }
  },
}

