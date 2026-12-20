import type { BreachChoice, GameState, PendingEffectResolution } from '../types'
import { getCard } from '../data'
import { attachDualBreachPartner, canPrepSpellAt } from './dual-breach'
import { ensurePlayerCollections } from './player-state'
import { getPlayer } from './zones'
import {
  getBreachCardInstanceZone, getPlayerCardInstanceZone, moveCardBetweenZones,
} from './card-movement'
import { logMessage } from './action-log'

function romanBreach(index: number): string {
  return ['', 'I', 'II', 'III', 'IV'][index] ?? String(index)
}

/**
 * Breaches where a spell may legally be prepped under the standard rule.
 * `getSpellBreachTargets` and Malastar's `prep_gained_spell` both share this
 * predicate so single- and dual-breach preparation stay compatible.
 */
export function getSpellPrepBreachIndices(
  game: GameState, playerId: string, cardId: string, openedOnly = false,
): number[] {
  const player = game.players.find(candidate => candidate.id === playerId)
  if (!player) return []
  const card = getCard(cardId)
  if (!card || card.type !== 'spell') return []
  return player.breaches
    .filter(breach => canPrepSpellAt(player, card, breach, openedOnly))
    .map(breach => breach.index)
}

export interface LocatedGainedSpell {
  cardId: string
  playerId: string
  index: number
  instanceId: string
}

/** Locate the physical copy gained by the most recent gain effect in a discard pile. */
export function locateGainedSpell(
  game: GameState, resolution: PendingEffectResolution,
): LocatedGainedSpell | null {
  const cardId = resolution.lastGainedCardId
  if (!cardId) return null
  const instanceId = resolution.lastGainedCardInstanceId
  const preferredId = resolution.lastGainedCardOwnerId ?? resolution.sourcePlayerId ?? resolution.effectPlayerId
  const orderedPlayers = [
    ...(preferredId ? game.players.filter(player => player.id === preferredId) : []),
    ...game.players.filter(player => player.id !== preferredId),
  ]
  if (instanceId) {
    for (const player of orderedPlayers) {
      const zone = getPlayerCardInstanceZone(game, player.id, 'discard')
      const index = zone.instanceIds.indexOf(instanceId)
      if (index >= 0 && zone.cards[index] === cardId) {
        return { cardId, playerId: player.id, index, instanceId }
      }
    }
    return null
  }
  if (!preferredId) return null
  const zone = getPlayerCardInstanceZone(game, preferredId, 'discard')
  const index = zone.cards[0] === cardId ? 0 : zone.cards.indexOf(cardId)
  if (index < 0) return null
  return { cardId, playerId: preferredId, index, instanceId: zone.instanceIds[index]! }
}

/** Legal Breaches for prepping the just-gained spell. */
export function getGainedSpellBreachChoices(
  game: GameState,
  resolution: PendingEffectResolution,
  sourcePlayerId: string,
  target: 'self' | 'any_player',
  openedOnly: boolean,
): BreachChoice[] {
  const located = locateGainedSpell(game, resolution)
  if (!located || getCard(located.cardId).type !== 'spell') return []
  const players = target === 'self'
    ? game.players.filter(player => player.id === sourcePlayerId)
    : game.players
  return players.flatMap(player =>
    getSpellPrepBreachIndices(game, player.id, located.cardId, openedOnly)
      .flatMap(breachIndex => {
        const breach = player.breaches.find(candidate => candidate.index === breachIndex)
        if (!breach) return []
        return [{
          playerId: player.id,
          breachIndex,
          playerName: player.mageType,
          focusCost: breach.focusCost,
          focusCount: breach.focusCount,
          focusToOpen: breach.focusToOpen,
        }]
      }))
}

/** Move the just-gained spell copy from its discard pile onto the chosen Breach. */
export function prepGainedSpellToBreach(
  game: GameState,
  resolution: PendingEffectResolution,
  choice: BreachChoice,
  openedOnly: boolean,
): string | null {
  const located = locateGainedSpell(game, resolution)
  if (!located) return null
  const card = getCard(located.cardId)
  if (card.type !== 'spell') return null
  if (!getSpellPrepBreachIndices(game, choice.playerId, located.cardId, openedOnly)
    .includes(choice.breachIndex)) return null
  const owner = getPlayer(game, choice.playerId)
  const breach = owner.breaches.find(candidate => candidate.index === choice.breachIndex)
  if (!breach) return null
  ensurePlayerCollections(owner)
  const source = getPlayerCardInstanceZone(game, located.playerId, 'discard')
  let sourceIndex = source.instanceIds.indexOf(located.instanceId)
  if (sourceIndex < 0) sourceIndex = source.cards.indexOf(located.cardId)
  if (sourceIndex < 0 || source.cards[sourceIndex] !== located.cardId) return null
  const breachZone = getBreachCardInstanceZone(game, owner.id, breach.index)
  const moved = moveCardBetweenZones(game, source, sourceIndex, breachZone, breachZone.cards.length, 'prep_spell')
  if (!moved) return null
  breach.preppedThisTurn ??= []
  breach.preppedThisTurn.push(true)
  breach.preppedSpellFaceDown ??= []
  breach.preppedSpellFaceDown.push(false)
  if (card.dualBreach) attachDualBreachPartner(owner, breach, breachZone.cards.length - 1, breach.index + 1, moved.instanceId)
  resolution.lastGainedCardInstanceId = undefined
  return logMessage(game,
    `Prepped ${card.name} on ${owner.mageType}'s Breach ${romanBreach(breach.index)}`,
    'log.cards.prep', { targetCardId: card.id, breach: romanBreach(breach.index) })
}
