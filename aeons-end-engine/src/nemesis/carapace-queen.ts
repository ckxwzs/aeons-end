import { getSubBoardTokens } from '../engine/sub-board'
import { addSubBoardToken } from '../engine/sub-board'
import { usesIncreasedDifficulty } from '../types'
import type { CardEffect, GameState } from '../types'
import type { NemesisRuleModule } from './types'

export const CARAPACE_QUEEN_ID = 'carapace_queen'
export const HUSK_TOKEN_ID = 'husk'
export const HUSK_TRACK = Array.from({ length: 15 }, (_, index) => `h${index + 1}`) as readonly string[]

const SWARM_RANGES: Record<string, { label: string; effect: string }> = {
  swarm_0_3: { label: '0-3', effect: 'place four husks' },
  swarm_4_6: { label: '4-6', effect: 'discard a prepped spell, then place two husks' },
  swarm_7_10: { label: '7-10', effect: 'Gravehold suffers 5 damage' },
  swarm_11_12: { label: '11-12', effect: 'the lowest-life player suffers 3 damage, then discard a husk' },
  swarm_13_plus: { label: '13+', effect: 'the players lose' },
}

function swarmHusksPerUnleash(game: GameState): number {
  return usesIncreasedDifficulty(game.nemesis.difficulty) ? 3 : 2
}

function foulMultitudesInPlay(game: GameState): boolean {
  return game.nemesis.playArea.some(card => card.cardId === 'foul_multitudes')
}

function husksInPlay(game: GameState): number {
  return getSubBoardTokens(game).filter(token => token.tokenId === HUSK_TOKEN_ID).length
}

export const carapaceQueenRules: NemesisRuleModule = {
  id: CARAPACE_QUEEN_ID,
  unleashEffects: [],
  unleashEffectsFor: game => [{
    kind: 'place_sub_board_token',
    tokenId: HUSK_TOKEN_ID,
    regionId: 'next_available',
    amount: swarmHusksPerUnleash(game),
    overflow: [{ kind: 'deal_damage', amount: 1, target: 'gravehold' }],
  }],
  unleashLog: (game, times) => {
    const amount = swarmHusksPerUnleash(game) * Math.max(1, times)
    const count = husksInPlay(game)
    return {
      text: `Carapace Queen unleashes: place ${amount} husk(s) (${count} currently in play)`,
      messageKey: 'log.swarm.unleash',
      params: { amount, count },
    }
  },
  autoSelectedOptionLog: (game, effect, option) => {
    if (effect.kind !== 'choose_one' || effect.promptKey !== 'engine.queen.swarm.prompt') return undefined
    const range = SWARM_RANGES[option.id]
    if (!range) return undefined
    const count = husksInPlay(game)
    return {
      text: `Carapace Queen Swarm (${count} husks, ${range.label}): ${range.effect}`,
      messageKey: 'log.swarm.trigger',
      params: { count, range: range.label },
    }
  },
  setup: ({ game }) => {
    addSubBoardToken(game, HUSK_TOKEN_ID, 'h1', `${CARAPACE_QUEEN_ID}:husk:1`, 1)
    addSubBoardToken(game, HUSK_TOKEN_ID, 'h2', `${CARAPACE_QUEEN_ID}:husk:2`, 1)
  },
  subBoard: {
    id: CARAPACE_QUEEN_ID,
    tokenRoute: tokenId => tokenId === HUSK_TOKEN_ID ? HUSK_TRACK : undefined,
  },
  subBoardTokenMaxLife: (game, tokenId) =>
    tokenId === HUSK_TOKEN_ID ? (foulMultitudesInPlay(game) ? 2 : 1) : 0,
  subBoardTokenDamageDistribution: { tokenId: HUSK_TOKEN_ID, cost: 1 },
  preventDamageToMinion: (game, minion) =>
    minion.cardId === 'broodwomb' && husksInPlay(game) > 0,
  onAnyTurnEnd: game => foulMultitudesInPlay(game)
    ? [{ kind: 'heal_sub_board_tokens', tokenId: HUSK_TOKEN_ID, amount: 'full' } satisfies CardEffect]
    : [],
}
