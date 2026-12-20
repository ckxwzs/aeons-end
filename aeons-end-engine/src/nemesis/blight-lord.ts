import { createCardInZone, getNemesisCardInstanceZone } from '../engine/card-movement'
import { addSubBoardToken } from '../engine/sub-board'
import { usesIncreasedDifficulty } from '../types'
import type { CardEffect, GameState } from '../types'
import type { NemesisRuleModule } from './types'

const TRACK_TOKEN_ID = 'blight'
const TRACK_ROUTE = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9'] as const
const SUB_BOARD_ID = 'blight_lord'

function trackEffects(regionId: string): CardEffect[] {
  if (regionId === 'b3') return [{ kind: 'deal_damage', amount: 7, target: 'gravehold' }]
  if (regionId === 'b5') {
    return [{
      kind: 'deal_player_damage', amount: 4, target: 'any_player', selection: 'lowest_hp',
    }]
  }
  if (regionId === 'b7') return [{ kind: 'gain_life', amount: 10, target: 'nemesis' }]
  if (regionId === 'b9') return [{ kind: 'players_lose' }]
  return []
}

/** Blight Lord's Tainted Jade supply, Tainted Track, and start-of-turn advance. */
export const blightLordRules: NemesisRuleModule = {
  id: SUB_BOARD_ID,
  unleashEffects: [{
    kind: 'gain_nemesis_supply_card',
    cardId: 'tainted_jade',
    amount: 1,
    recipient: 'any_player',
    destination: 'discard',
    emptyFallbackDamage: 1,
  }],
  setup: ({ game, definition }) => {
    const supply = getNemesisCardInstanceZone(game, 'strike_deck')
    const count = Math.max(0, game.players.length + 4 - (
      usesIncreasedDifficulty(game.nemesis.difficulty) ? 2 : 0
    ))
    for (let index = 0; index < count; index++) {
      createCardInZone(game, supply, 'tainted_jade', index, 'setup', true)
    }
    addSubBoardToken(game, TRACK_TOKEN_ID, TRACK_ROUTE[0], `${definition.type}:track`)
  },
  onNemesisTurnStart: (game) => {
    const count = game.nemesis.strikeDeck.length
    if (count === 1) {
      return [{ kind: 'conditional', condition: { kind: 'specific_deck_card_count', comparison: 'equals', count: 1 }, effects: [{ kind: 'advance_sub_board_token', tokenId: TRACK_TOKEN_ID }] }]
    }
    if (count === 0) {
      return [{
        kind: 'conditional',
        condition: { kind: 'specific_deck_card_count', comparison: 'equals', count: 0 },
        effects: [
          { kind: 'advance_sub_board_token', tokenId: TRACK_TOKEN_ID },
          { kind: 'advance_sub_board_token', tokenId: TRACK_TOKEN_ID },
        ],
      }]
    }
    return []
  },
  subBoard: {
    id: SUB_BOARD_ID,
    tokenRoute: tokenId => tokenId === TRACK_TOKEN_ID ? TRACK_ROUTE : undefined,
    effectsForRegion: (_game, tokenId, regionId) =>
      tokenId === TRACK_TOKEN_ID ? trackEffects(regionId) : [],
  },
}
