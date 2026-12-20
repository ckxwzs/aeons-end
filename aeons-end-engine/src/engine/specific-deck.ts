import { resetCardInstancesAfterShuffle } from './card-instances'
import { getNemesisCardInstanceZone, moveCardBetweenZones, recordCardShuffle } from './card-movement'
import { shuffle } from './decks'
import { gameRandom } from './random'
import type { GameState } from '../types'

/** Shuffle the Nemesis-specific discard pile into its specific deck and shuffle the whole deck. */
export function shuffleNemesisSpecificDeck(game: GameState): number {
  const deck = getNemesisCardInstanceZone(game, 'strike_deck')
  const discard = getNemesisCardInstanceZone(game, 'strike_discard')
  const moved = discard.cards.length
  while (discard.cards.length > 0) {
    moveCardBetweenZones(game, discard, discard.cards.length - 1, deck, deck.cards.length, 'shuffle')
  }
  if (moved === 0) return 0
  const shuffled = shuffle(deck.cards.map((cardId, index) => ({
    cardId, instanceId: deck.instanceIds[index]!,
  })), gameRandom(game))
  deck.cards.splice(0, deck.cards.length, ...shuffled.map(card => card.cardId))
  deck.instanceIds.splice(0, deck.instanceIds.length, ...shuffled.map(card => card.instanceId))
  resetCardInstancesAfterShuffle(game, deck.instanceIds)
  deck.instanceIds.forEach((instanceId, index) => {
    recordCardShuffle(game, instanceId, deck.cards[index]!, {
      zoneId: deck.zoneId, zone: deck.zone, ownerId: deck.ownerId, index,
    })
  })
  return moved
}
