import type {
  DamageTargetRef, DividedDamageTargetScope, GameState, LifeTargetRef, LifeTargetScope,
  PendingEffectResolution, PlayerSelectionRule, PlayerState, PlayerTargetRef, PlayerTargetScope,
} from '../types'
import { getCard, getNemesisDefinition, MAGES } from '../data'
import { getNemesisRules } from '../nemesis/registry'
import { getSubBoardTokens } from './sub-board'
import { isPresentBreach } from './breaches'
import { getPlayer } from './zones'
import { recordHealthChange } from './health-feedback'
import { logMessage } from './action-log'
import { finishGame } from './combat'

/** In true solo the sole player is their own ally; in multiplayer only other players are allies. */
export function isAlly(game: GameState, sourceId: string, candidateId: string): boolean {
  if (!game.players.some(player => player.id === candidateId)) return false
  if (candidateId !== sourceId) return true
  return game.players.length === 1
}

export function getLifeTargets(
  game: GameState, sourcePlayerId: string, scope: LifeTargetScope,
): LifeTargetRef[] {
  if (scope === 'nemesis') return [{ kind: 'nemesis' }]
  if (scope === 'gravehold') return [{ kind: 'gravehold' }]
  if (scope === 'self') {
    const player = getPlayer(game, sourcePlayerId)
    return player.exhausted ? [] : [{ kind: 'player', playerId: sourcePlayerId }]
  }
  if (scope === 'ally') {
    return game.players
      .filter(player => isAlly(game, sourcePlayerId, player.id) && !player.exhausted)
      .map(player => ({ kind: 'player', playerId: player.id }))
  }
  return game.players
    .filter(player => !player.exhausted)
    .map(player => ({ kind: 'player', playerId: player.id }))
}

/** Resolve a source Minion to the active physical card copy when available. */
export function getSourceMinion(game: GameState, sourceCardId?: string) {
  const resolution = game.nemesisResolution
  const cardId = sourceCardId ?? resolution?.activeCardId
  if (!cardId) return undefined

  const activeInstanceId = resolution?.activeCardId === cardId
    ? resolution.activeCardInstanceId
    : undefined
  if (activeInstanceId) {
    return game.nemesis.playArea.find(card =>
      card.cardType === 'minion' && card.cardId === cardId &&
      (card.instanceId ?? `${card.cardId}:${card.placedAt}`) === activeInstanceId,
    )
  }
  const matches = game.nemesis.playArea.filter(card => card.cardType === 'minion' && card.cardId === cardId)
  return matches.length === 1 ? matches[0] : undefined
}

export function getPlayerTargets(
  game: GameState, sourcePlayerId: string, scope: PlayerTargetScope,
): PlayerTargetRef[] {
  if (scope === 'self') return [{ kind: 'player', playerId: sourcePlayerId }]
  if (scope === 'ally') {
    return game.players
      .filter(player => isAlly(game, sourcePlayerId, player.id))
      .map(player => ({ kind: 'player', playerId: player.id }))
  }
  return game.players.map(player => ({ kind: 'player', playerId: player.id }))
}

/** Keep fully resolvable targets when any exist; otherwise keep the targets with the greatest available amount. */
export function retainFullyResolvableOrMaximumTargets<T extends PlayerTargetRef>(
  targets: T[],
  requiredAmount: number,
  availableAmount: (target: T) => number,
): T[] {
  if (targets.length === 0) return []
  const required = Math.max(0, requiredAmount)
  const amounts = targets.map(target => Math.max(0, availableAmount(target)))
  const full = targets.filter((_, index) => amounts[index]! >= required)
  if (full.length > 0) return full
  const maximum = Math.max(...amounts)
  return targets.filter((_, index) => amounts[index] === maximum)
}

export function getSelectedPlayerTargets(
  game: GameState,
  sourcePlayerId: string,
  scope: PlayerTargetScope,
  selection?: PlayerSelectionRule,
): PlayerTargetRef[] {
  let targets = getPlayerTargets(game, sourcePlayerId, scope)
  if (!selection || targets.length === 0) return targets
  // Effects that choose the player with the lowest life never target an
  // exhausted Mage; explicit damage targets may still affect one.
  if (selection === 'lowest_hp') targets = targets.filter(target => !getPlayer(game, target.playerId).exhausted)
  if (targets.length === 0) return []
  const values = targets.map(target => {
    const player = getPlayer(game, target.playerId)
    if (selection === 'most_prepped_spells') {
      return player.breaches.reduce((sum, breach) => sum + breach.prepSpells.length, 0)
    }
    if (selection === 'lowest_hp') return -player.hp
    if (selection === 'highest_hp') return player.hp
    if (selection === 'most_charges') return player.charge
    if (selection === 'fewest_cards_in_deck') return -player.deck.length
    if (selection === 'most_crystals') return player.hand.filter(cardId => {
      const card = getCard(cardId)
      return card.type === 'gem' && card.name.trim().toLowerCase() === 'crystal'
    }).length
    if (selection === 'most_misaligned_prepped_spells' || selection === 'has_aligned_prepped_spell' ||
      selection === 'at_least_two_misaligned_prepped_spells') {
      const rules = getNemesisRules(getNemesisDefinition(game.nemesis.definitionId)?.rulesModuleId ?? game.nemesis.definitionId)
      if (selection === 'most_misaligned_prepped_spells') {
        return rules?.misalignedPreppedSpellCount?.(game, player.id) ?? 0
      }
      if (selection === 'at_least_two_misaligned_prepped_spells') {
        return (rules?.misalignedPreppedSpellCount?.(game, player.id) ?? 0) >= 2 ? 1 : 0
      }
      const aligned = player.breaches.some(breach => isPresentBreach(breach) &&
        breach.prepSpells.some((cardId, spellIndex) => rules?.isSpellAligned?.(game, {
          playerId: player.id, breachIndex: breach.index, spellIndex, cardId,
          cardName: getCard(cardId).name,
          partnerBreachIndex: breach.prepSpellPartnerBreach?.[spellIndex] ?? undefined,
        }, { kind: 'nemesis', id: 'nemesis', label: 'Nemesis' })))
      return aligned ? 1 : 0
    }
    return player.breaches.filter(breach => isPresentBreach(breach) && breach.opened).length
  })
  const best = Math.max(...values)
  if ((selection === 'has_aligned_prepped_spell' || selection === 'at_least_two_misaligned_prepped_spells') && best === 0) return []
  return targets.filter((_, index) => values[index] === best)
}

/** Resolve ally relative to the effect initiator, independently of card owner and target. */
export function effectTargetPlayerId(
  resolution: PendingEffectResolution,
  currentPlayerId: string,
  scope: PlayerTargetScope,
  relativeToSource = false,
): string {
  return relativeToSource || scope === 'ally'
    ? resolution.sourcePlayerId ?? currentPlayerId
    : currentPlayerId
}

export function getEffectPlayerTargets(
  game: GameState,
  resolution: PendingEffectResolution,
  currentPlayerId: string,
  scope: PlayerTargetScope,
  selection?: PlayerSelectionRule,
  relativeToSource = false,
): PlayerTargetRef[] {
  return getSelectedPlayerTargets(
    game,
    effectTargetPlayerId(resolution, currentPlayerId, scope, relativeToSource),
    scope,
    selection,
  )
}

export function getDoomOwner(game: GameState): PlayerState | undefined {
  return game.players.find(player => MAGES[player.mageType]?.tracksDoom)
}

export function getSelectedDamagePlayerTargets(
  game: GameState,
  sourcePlayerId: string,
  scope: PlayerTargetScope | 'doom_owner',
  selection?: PlayerSelectionRule,
): PlayerTargetRef[] {
  if (scope === 'doom_owner') {
    const player = getDoomOwner(game)
    return player ? [{ kind: 'player', playerId: player.id }] : []
  }
  return getSelectedPlayerTargets(game, sourcePlayerId, scope, selection)
}

export function gainLife(game: GameState, target: LifeTargetRef, amount: number): string | null {
  const value = Math.max(0, amount)
  if (target.kind === 'player') {
    const player = getPlayer(game, target.playerId)
    if (!player) return 'Invalid life target'
    if (player.exhausted) return logMessage(game, `${player.mageType} cannot gain life while exhausted`,
      'log.effect.noHeal', { playerMageType: player.mageType })
    const before = player.hp
    player.hp = Math.min(player.maxHp, before + value)
    const gained = player.hp - before
    recordHealthChange(game, { kind: 'healing', targetId: `player:${player.id}`, amount: gained })
    return logMessage(game, `${player.mageType} gains ${gained} life (${player.hp}/${player.maxHp})`,
      'log.effect.heal', { playerMageType: player.mageType, amount: gained, hp: player.hp, max: player.maxHp })
  }

  if (target.kind === 'nemesis') {
    const before = game.nemesis.hp
    const hasNoMaximum = getNemesisDefinition(game.nemesis.definitionId)?.noLifeMaximum === true
    game.nemesis.hp = hasNoMaximum ? before + value : Math.min(game.nemesis.maxHp, before + value)
    const gained = game.nemesis.hp - before
    recordHealthChange(game, { kind: 'healing', targetId: 'nemesis', amount: gained })
    const lossThreshold = getNemesisDefinition(game.nemesis.definitionId)?.lifeLossThreshold
    if (lossThreshold != null && game.nemesis.hp >= lossThreshold) finishGame(game, 'nemesis')
    return logMessage(game, `Nemesis gains ${gained} life (${game.nemesis.hp}/${game.nemesis.maxHp})`,
      'log.effect.heal', { nemesisType: game.nemesis.type, amount: gained, hp: game.nemesis.hp, max: game.nemesis.maxHp })
  }

  const before = game.gravehold.hp
  game.gravehold.hp = Math.min(game.gravehold.maxHp, before + value)
  const gained = game.gravehold.hp - before
  recordHealthChange(game, { kind: 'healing', targetId: 'gravehold', amount: gained })
  return logMessage(game, `Gravehold gains ${gained} life (${game.gravehold.hp}/${game.gravehold.maxHp})`,
    'log.effect.heal', { amount: gained, hp: game.gravehold.hp, max: game.gravehold.maxHp })
}

export interface DamageTargetContextOptions {
  resolution?: PendingEffectResolution
  divided?: boolean
}

export function getDamageTargets(
  game: GameState,
  scope: DividedDamageTargetScope,
  sourceCardId?: string,
  options?: DamageTargetContextOptions,
): DamageTargetRef[] {
  const targets: DamageTargetRef[] = []
  if (scope === 'nemesis' || scope === 'nemesis_or_minion') {
    targets.push({ kind: 'nemesis', id: 'nemesis', label: 'Nemesis' })
  }
  if (scope === 'minion' || scope === 'nemesis_or_minion' || scope === 'source_minion') {
    const sourceMinion = scope === 'source_minion' ? getSourceMinion(game, sourceCardId) : undefined
    const minions = scope === 'source_minion'
      ? sourceMinion ? [sourceMinion] : []
      : game.nemesis.playArea
    for (const minion of minions) {
      if (minion.cardType !== 'minion') continue
      targets.push({
        kind: 'minion',
        id: `minion:${minion.placedAt}`,
        placedAt: minion.placedAt,
        cardId: minion.cardId,
        label: getCard(minion.cardId).name,
      })
    }
  }
  if (scope === 'minion' || scope === 'nemesis_or_minion' || scope === 'sub_board_token') {
    for (const token of game.nemesis.subBoardTokens ?? []) {
      if ((token.lifeTokens ?? 0) <= 0) continue
      targets.push({
        kind: 'sub_board_token', id: `sub-board:${token.instanceId}`,
        instanceId: token.instanceId, tokenId: token.tokenId, regionId: token.regionId,
        label: `${token.tokenId} ${token.regionId}`,
      })
    }
  }
  if (scope === 'gravehold') {
    targets.push({ kind: 'gravehold', id: 'gravehold', label: 'Gravehold' })
  }
  if (scope === 'all_players') {
    for (const player of game.players) {
      targets.push({
        kind: 'player',
        id: `player:${player.id}`,
        playerId: player.id,
        label: player.mageType,
      })
    }
  }
  const rules = getNemesisRules(
    getNemesisDefinition(game.nemesis.definitionId)?.rulesModuleId ?? game.nemesis.definitionId,
  )
  const constraint = rules?.damageTargetConstraint?.(game, {
    scope,
    targets,
    sourceCardId,
    pendingSpellCast: options?.resolution?.pendingSpellCast,
    ...(options?.divided ? { divided: true } : {}),
  })
  return constraint ? constraint.targets : targets
}

/** Minimum divided-damage points each legal target must receive under the active Nemesis rules. */
export function getDamageAllocationMinimums(
  game: GameState,
  scope: DividedDamageTargetScope,
  targets: DamageTargetRef[],
  sourceCardId?: string,
  resolution?: PendingEffectResolution,
): Record<string, number> {
  const rules = getNemesisRules(
    getNemesisDefinition(game.nemesis.definitionId)?.rulesModuleId ?? game.nemesis.definitionId,
  )
  const constraint = rules?.damageTargetConstraint?.(game, {
    scope,
    targets,
    sourceCardId,
    pendingSpellCast: resolution?.pendingSpellCast,
    divided: true,
  })
  const minimums: Record<string, number> = {}
  if (!constraint?.minAllocation) return minimums
  for (const target of targets) {
    const minimum = Math.max(0, Math.floor(constraint.minAllocation(target)))
    if (minimum > 0) minimums[target.id] = minimum
  }
  return minimums
}

function damageTargetCurrentHealth(game: GameState, target: DamageTargetRef): number {
  if (target.kind === 'nemesis') return Math.max(0, game.nemesis.hp)
  if (target.kind === 'gravehold') return Math.max(0, game.gravehold.hp)
  if (target.kind === 'player') return Math.max(0, getPlayer(game, target.playerId).hp)
  if (target.kind === 'sub_board_token') {
    return Math.max(0, getSubBoardTokens(game).find(token => token.instanceId === target.instanceId)?.lifeTokens ?? 0)
  }
  const minion = game.nemesis.playArea.find(card =>
    card.cardType === 'minion' && card.placedAt === target.placedAt,
  )
  return Math.max(0, minion?.lifeTokens ?? 0)
}

export function automaticallyAllocateDamage(
  game: GameState, targets: DamageTargetRef[], amount: number,
  minimums: Record<string, number> = {},
): Record<string, number> {
  const ordered = targets
    .map((target, index) => ({ target, index, health: damageTargetCurrentHealth(game, target) }))
    .sort((left, right) => left.health - right.health || left.index - right.index)
  const allocations: Record<string, number> = {}
  let remaining = Math.max(0, Math.floor(amount))

  for (const target of targets) {
    const minimum = Math.max(0, Math.floor(minimums[target.id] ?? 0))
    if (minimum <= 0 || remaining <= 0) continue
    const assigned = Math.min(remaining, minimum)
    allocations[target.id] = (allocations[target.id] ?? 0) + assigned
    remaining -= assigned
  }

  for (const { target, health } of ordered) {
    if (remaining <= 0) break
    const already = allocations[target.id] ?? 0
    const assigned = Math.min(remaining, Math.max(0, health - already))
    if (assigned > 0) allocations[target.id] = already + assigned
    remaining -= assigned
  }

  // Keep excess damage assigned after all targets' current life is covered.
  if (remaining > 0) {
    const overflowTarget = targets.find(target => target.kind === 'nemesis') ?? ordered[ordered.length - 1]?.target
    if (overflowTarget) allocations[overflowTarget.id] = (allocations[overflowTarget.id] ?? 0) + remaining
  }
  return allocations
}
