import { getCard } from '../data'
import { addSubBoardToken } from '../engine/sub-board'
import { usesIncreasedDifficulty } from '../types'
import type {
  DamageTargetRef, GameState, NemesisCardDef, PendingSpellCast, PreppedSpellChoice,
} from '../types'
import type { NemesisRuleModule } from './types'

export const WAYWARD_ONE_SUB_BOARD_ID = 'wayward_one'
export const WAYWARD_TOKEN_ID = 'wayward'
export const WAYWARD_POSITIONS = ['p1', 'p2', 'p3', 'p4'] as const
const NEMESIS_TARGET: DamageTargetRef = { kind: 'nemesis', id: 'nemesis', label: 'Nemesis' }

/** Current Position Chart space (1-4) of the Wayward One token. */
export function waywardPosition(game: GameState): number | undefined {
  const token = (game.nemesis.subBoardTokens ?? []).find(candidate => candidate.tokenId === WAYWARD_TOKEN_ID)
  if (!token) return undefined
  const match = /^p(\d+)$/.exec(token.regionId)
  return match ? Number(match[1]) : undefined
}

/** Position a target is aligned to; undefined means every spell is aligned to it. */
function targetAlignedPosition(game: GameState, target: DamageTargetRef): number | undefined {
  if (target.kind === 'nemesis') return waywardPosition(game)
  if (target.kind === 'minion') {
    const definition = getCard(target.cardId) as NemesisCardDef | undefined
    return definition?.alignedPosition
  }
  return undefined
}

function partnerBreachForSpell(game: GameState, playerId: string, breachIndex: number, spellIndex: number): number | undefined {
  const owner = game.players.find(player => player.id === playerId)
  const breach = owner?.breaches.find(candidate => candidate.index === breachIndex)
  const partner = breach?.prepSpellPartnerBreach?.[spellIndex]
  return partner === null ? undefined : partner
}

function choiceBreachIndices(game: GameState, choice: PreppedSpellChoice): number[] {
  const indices = [choice.breachIndex]
  const partner = choice.partnerBreachIndex ??
    partnerBreachForSpell(game, choice.playerId, choice.breachIndex, choice.spellIndex)
  if (partner !== undefined && !indices.includes(partner)) indices.push(partner)
  return indices
}

function isChoiceAlignedWithTarget(game: GameState, choice: PreppedSpellChoice, target: DamageTargetRef): boolean {
  const position = targetAlignedPosition(game, target)
  if (position === undefined) return true
  return choiceBreachIndices(game, choice).includes(position)
}

function castChoice(game: GameState, cast: PendingSpellCast): PreppedSpellChoice {
  return {
    playerId: cast.playerId,
    breachIndex: cast.breachIndex,
    spellIndex: cast.spellIndex,
    cardId: cast.cardId,
    cardName: getCard(cast.cardId)?.name ?? cast.cardId,
    partnerBreachIndex: cast.partnerBreachIndex ??
      partnerBreachForSpell(game, cast.playerId, cast.breachIndex, cast.spellIndex),
  }
}

function netherspawnPreventsDamage(game: GameState): boolean {
  return game.nemesis.playArea.some(card => card.cardType === 'minion' && card.cardId === 'netherspawn')
}

export const waywardOneRules: NemesisRuleModule = {
  id: WAYWARD_ONE_SUB_BOARD_ID,
  unleashEffects: [
    { kind: 'advance_sub_board_token', tokenId: WAYWARD_TOKEN_ID },
    {
      kind: 'choose_one',
      prompt: 'Choose the Wayward One effect',
      promptKey: 'engine.wayward.unleash.prompt',
      options: [
        {
          id: 'discard_aligned',
          label: 'Any player discards an aligned spell',
          labelKey: 'engine.wayward.unleash.discardAligned',
          condition: {
            kind: 'aligned_prepped_spell_count', playerScope: 'any_player', comparison: 'at_least', count: 1,
          },
          effects: [{ kind: 'discard_prepped_spells', amount: 1, target: 'any_player', prepAlignment: 'aligned' }],
        },
        {
          id: 'gravehold',
          label: 'Gravehold suffers 3 damage',
          labelKey: 'engine.wayward.unleash.gravehold',
          autoSelectIfSoleAvailable: true,
          effects: [{ kind: 'deal_damage', amount: 3, target: 'gravehold' }],
        },
      ],
    },
  ],
  setup: ({ game }) => {
    addSubBoardToken(game, WAYWARD_TOKEN_ID, WAYWARD_POSITIONS[0], `${WAYWARD_ONE_SUB_BOARD_ID}:position`)
  },
  subBoard: {
    id: WAYWARD_ONE_SUB_BOARD_ID,
    tokenRoute: tokenId => tokenId === WAYWARD_TOKEN_ID ? WAYWARD_POSITIONS : undefined,
    cycleRoute: true,
    effectsForRegion: () => [],
  },
  isSpellAligned: (game, choice, target) => isChoiceAlignedWithTarget(game, choice, target),
  misalignedPreppedSpellCount: (game, playerId) => {
    const player = game.players.find(candidate => candidate.id === playerId)
    if (!player) return 0
    let count = 0
    for (const breach of player.breaches) {
      if (breach.present === false) continue
      for (const [spellIndex, cardId] of breach.prepSpells.entries()) {
        const choice: PreppedSpellChoice = {
          playerId, breachIndex: breach.index, spellIndex, cardId,
          cardName: getCard(cardId).name,
          partnerBreachIndex: breach.prepSpellPartnerBreach?.[spellIndex] ?? undefined,
        }
        if (!isChoiceAlignedWithTarget(game, choice, NEMESIS_TARGET)) count++
      }
    }
    return count
  },
  modifyDamageDealtToTarget: (game, context) => {
    if (!context.pendingSpellCast || context.amount <= 0) return context.amount
    if (context.target.kind !== 'nemesis' && context.target.kind !== 'minion') return context.amount
    if (isChoiceAlignedWithTarget(game, castChoice(game, context.pendingSpellCast), context.target)) {
      return context.amount
    }
    return usesIncreasedDifficulty(game.nemesis.difficulty) ? 1 : Math.ceil(context.amount / 2)
  },
  damageTargetConstraint: (game, context) => {
    const warper = game.nemesis.playArea.find(card => card.cardType === 'minion' && card.cardId === 'warper')
    if (!warper) return { targets: context.targets }
    const enemyScope = context.scope === 'nemesis' || context.scope === 'minion' ||
      context.scope === 'nemesis_or_minion'
    if (!enemyScope) return { targets: context.targets }
    const warperTarget = context.targets.find(target =>
      target.kind === 'minion' && target.placedAt === warper.placedAt) ?? {
      kind: 'minion' as const,
      id: `minion:${warper.placedAt}`,
      placedAt: warper.placedAt,
      cardId: 'warper',
      label: 'Warper',
    }
    if (context.divided) {
      const targets = context.targets.some(target =>
        target.kind === 'minion' && target.placedAt === warper.placedAt)
        ? context.targets
        : [...context.targets, warperTarget]
      return {
        targets,
        minAllocation: target => target.kind === 'minion' && target.placedAt === warper.placedAt ? 1 : 0,
      }
    }
    return { targets: [warperTarget] }
  },
  preventDamageToNemesis: game => netherspawnPreventsDamage(game),
}
