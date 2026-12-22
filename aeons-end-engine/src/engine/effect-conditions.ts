import type {
  BreachChoice, CardEffectBlock, CardEffectCondition, CardEffectOption, CardEffectTrigger,
  CardZone, GameState, NemesisCardDef, PendingEffectResolution, PlayerState, PreppedSpellChoice,
} from '../types'
import { getCard, getNemesisDefinition, MAGES } from '../data'
import { getNemesisRules } from '../nemesis/registry'
import { difficultySatisfies } from '../types'
import { isPresentBreach } from './breaches'
import { MAX_PULSE_TOKENS, ensurePlayerCollections } from './player-state'
import { getZoneCards } from './player-state'
import { getSpendableAether } from './aether'
import { getDevelopZoneCards, getPlayer } from './zones'
import { countMinionsInPlay } from './minion-tags'
import { getDoomOwner, getSelectedPlayerTargets, getSourceMinion, isAlly } from './targets'

export interface EffectConditionServices {
  hasRecallChoices(game: GameState, sourcePlayerId?: string): boolean
  getPreppedSpellChoices(game: GameState): PreppedSpellChoice[]
  getPreppedSpellCost(game: GameState, playerId: string, breachIndex: number, spellIndex: number): number | null
  getBreachChoices(
    game: GameState,
    target: 'self' | 'ally' | 'any_player',
    playerId: string,
  ): BreachChoice[]
  findPlayerCardInPlayIndex(player: PlayerState, cardId: string, preferredIndex?: number): number
  playerCardSupplyTarget(player: PlayerState, cardIndex: number): number | null
}

/** Resolve conditional OR choices, with an explicit best-effort fallback when none are fully resolvable. */
export function availableCardEffectOptionIds(
  options: CardEffectOption[],
  conditionIsMet: (condition: CardEffectCondition) => boolean,
): Set<string> {
  const fullyResolvable = options.filter(option => !option.condition || conditionIsMet(option.condition))
  if (fullyResolvable.length > 0) return new Set(fullyResolvable.map(option => option.id))

  const fallbackOptions = options.filter(option => option.fallbackPriority !== undefined)
  if (fallbackOptions.length === 0) return new Set()
  const bestPriority = Math.max(...fallbackOptions.map(option => option.fallbackPriority!))
  return new Set(fallbackOptions
    .filter(option => option.fallbackPriority === bestPriority)
    .map(option => option.id))
}

export function conditionMatches(
  game: GameState,
  playerId: string | undefined,
  condition: CardEffectCondition | undefined,
  resolution: PendingEffectResolution | undefined,
  sourceCardId: string | undefined,
  sourceCardIndex: number | undefined,
  sourcePlayerId: string | undefined,
  pendingPlayCardId: string | undefined,
  services: EffectConditionServices,
): boolean {
  if (!condition) return true
  if (condition.kind === 'all_of') {
    return condition.conditions.every(item => conditionMatches(
      game, playerId, item, resolution, sourceCardId, sourceCardIndex, sourcePlayerId, pendingPlayCardId, services,
    ))
  }
  if (condition.kind === 'nemesis_difficulty_is') {
    return difficultySatisfies(game.nemesis.difficulty, condition.difficulty)
  }
  if (condition.kind === 'develop_zone_card_count') {
    const cardId = condition.cardId === 'source'
      ? sourceCardId ?? resolution?.sourceCardId
      : condition.cardId
    if (!cardId) return false
    const count = getDevelopZoneCards(game).filter(candidate => candidate === cardId).length
    return condition.comparison === 'equals' ? count === condition.count : count >= condition.count
  }
  if (condition.kind === 'last_selection_nonempty') return (resolution?.lastSelectedCardCount ?? 0) > 0
  if (condition.kind === 'last_optional_accepted') return resolution?.lastOptionalAccepted === true
  if (condition.kind === 'has_recall_in_any_discard') {
    return services.hasRecallChoices(game, resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId)
  }
  if (condition.kind === 'has_last_selected_card_cost') {
    const value = resolution?.lastSelectedCardCost ?? 0
    if (condition.comparison === 'equals') return value === condition.amount
    if (condition.comparison === 'at_most') return value <= condition.amount
    if (condition.comparison === 'greater_than') return value > condition.amount
    return value >= condition.amount
  }
  if (condition.kind === 'nemesis_discard_minion_count') {
    const value = game.nemesis.discard.filter(cardId => getCard(cardId).type === 'minion').length
    if (condition.comparison === 'equals') return value === condition.amount
    if (condition.comparison === 'at_most') return value <= condition.amount
    if (condition.comparison === 'greater_than') return value > condition.amount
    return value >= condition.amount
  }
  if (condition.kind === 'nemesis_turn_order_discard_count') {
    const value = game.turnOrderDiscard.filter(cardId => cardId === 'nemesis').length
    return condition.comparison === 'equals' ? value === condition.count : value >= condition.count
  }
  if (condition.kind === 'collective_hand_card_count') {
    const value = game.players.reduce((total, owner) => total + owner.hand.filter(cardId => {
      const card = getCard(cardId)
      return (!condition.cardTypes || condition.cardTypes.includes(card.type)) &&
        card.cost >= (condition.minCost ?? 0)
    }).length, 0)
    if (condition.comparison === 'equals') return value === condition.count
    if (condition.comparison === 'at_most') return value <= condition.count
    if (condition.comparison === 'greater_than') return value > condition.count
    return value >= condition.count
  }
  if (condition.kind === 'has_nonempty_market_pile') {
    return game.market.piles.some(pile => pile.remaining > 0 &&
      (!condition.cardType || getCard(pile.cardId).type === condition.cardType))
  }
  if (condition.kind === 'any_player_below_max_life') {
    return game.players.some(owner => owner.hp < owner.maxHp)
  }
  if (condition.kind === 'any_player_charge') {
    return game.players.some(owner => owner.charge >= Math.max(0, condition.amount))
  }
  if (condition.kind === 'has_bottom_nemesis_discard_attack_with_effect') {
    const attackId = [...game.nemesis.discard].reverse().find(cardId => getCard(cardId).type === 'attack')
    if (!attackId) return false
    const attack = getCard(attackId) as NemesisCardDef
    return attack.nemesisEffects?.some(block => block.trigger === 'immediately' && block.effects.length > 0) ?? false
  }
  if (condition.kind === 'specific_deck_card_count') {
    const count = game.nemesis.strikeDeck.length
    if (condition.comparison === 'equals') return count === condition.count
    if (condition.comparison === 'at_most') return count <= condition.count
    if (condition.comparison === 'greater_than') return count > condition.count
    return count >= condition.count
  }
  if (condition.kind === 'specific_deck_top_card_cost') {
    const topCardId = game.nemesis.strikeDeck[0]
    const cost = topCardId ? getCard(topCardId).cost : 0
    if (condition.comparison === 'equals') return cost === condition.amount
    if (condition.comparison === 'at_most') return cost <= condition.amount
    if (condition.comparison === 'greater_than') return cost > condition.amount
    return cost >= condition.amount
  }
  if (condition.kind === 'player_count') {
    const count = game.players.length
    if (condition.comparison === 'equals') return count === condition.count
    if (condition.comparison === 'at_most') return count <= condition.count
    if (condition.comparison === 'greater_than') return count > condition.count
    return count >= condition.count
  }
  if (condition.kind === 'nemesis_life') {
    if (condition.comparison === 'equals') return game.nemesis.hp === condition.amount
    if (condition.comparison === 'at_most') return game.nemesis.hp <= condition.amount
    if (condition.comparison === 'greater_than') return game.nemesis.hp > condition.amount
    return game.nemesis.hp >= condition.amount
  }
  if (condition.kind === 'aligned_prepped_spell_count' || condition.kind === 'misaligned_prepped_spell_count') {
    const rules = getNemesisRules(
      getNemesisDefinition(game.nemesis.definitionId)?.rulesModuleId ?? game.nemesis.definitionId,
    )
    const nemesisTarget = { kind: 'nemesis' as const, id: 'nemesis' as const, label: 'Nemesis' }
    const countFor = (ownerId: string): number => {
      if (condition.kind === 'misaligned_prepped_spell_count') {
        return rules?.misalignedPreppedSpellCount?.(game, ownerId) ?? 0
      }
      return services.getPreppedSpellChoices(game).filter(choice =>
        choice.playerId === ownerId &&
        rules?.isSpellAligned?.(game, choice, nemesisTarget) === true,
      ).length
    }
    const value = condition.playerScope === 'any_player'
      ? Math.max(0, ...game.players.map(player => countFor(player.id)))
      : (
          () => {
            const ownerId = playerId ?? resolution?.effectPlayerId ?? resolution?.sourcePlayerId ?? sourcePlayerId
            return ownerId ? countFor(ownerId) : 0
          }
        )()
    if (condition.comparison === 'equals') return value === condition.count
    if (condition.comparison === 'at_most') return value <= condition.count
    if (condition.comparison === 'greater_than') return value > condition.count
    return value >= condition.count
  }
  if (condition.kind === 'sub_board_token_count') {
    const count = (game.nemesis.subBoardTokens ?? []).filter(token =>
      token.tokenId === condition.tokenId &&
      (!condition.regionIds || condition.regionIds.includes(token.regionId)),
    ).length
    if (condition.comparison === 'equals') return count === condition.count
    if (condition.comparison === 'at_most') return count <= condition.count
    if (condition.comparison === 'greater_than') return count > condition.count
    return count >= condition.count
  }
  if (condition.kind === 'nemesis_specific_deck_accepts_cards') {
    return !game.nemesis.playArea.some(card =>
      (getCard(card.cardId) as NemesisCardDef).blocksPlacementIntoSpecificDeck === true,
    )
  }
  if (condition.kind === 'minion_in_play_count') {
    const count = countMinionsInPlay(game, condition.minionTags, condition.cardIds)
    if (condition.comparison === 'equals') return count === condition.count
    if (condition.comparison === 'at_most') return count <= condition.count
    if (condition.comparison === 'greater_than') return count > condition.count
    return count >= condition.count
  }
  if (condition.kind === 'source_minion_life') {
    const sourceId = resolution?.sourceCardId ?? sourceCardId
    const minion = getSourceMinion(game, sourceId)
    const life = minion?.lifeTokens ?? 0
    if (condition.comparison === 'equals') return life === condition.amount
    if (condition.comparison === 'at_most') return life <= condition.amount
    if (condition.comparison === 'greater_than') return life > condition.amount
    return life >= condition.amount
  }
  if (condition.kind === 'has_player_turn_order_card') {
    return Boolean(playerId && game.turnOrderDiscard.some(cardId => cardId === playerId))
  }
  if (condition.kind === 'has_doom') {
    return (getDoomOwner(game)?.doomTokens ?? 0) >= Math.max(0, condition.amount)
  }
  if (condition.kind === 'player_relation_to_source') {
    if (!playerId || !sourcePlayerId) return false
    return condition.relation === 'same'
      ? playerId === sourcePlayerId
      : isAlly(game, sourcePlayerId, playerId)
  }
  if (!playerId) return false
  const player = getPlayer(game, playerId)
  if (condition.kind === 'mage_form_is') {
    const targetId = condition.player === 'source'
      ? resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
      : playerId
    return getPlayer(game, targetId).mageFormSide === condition.form
  }
  if (condition.kind === 'has_ally_prepped_spell') {
    const sourceId = resolution?.sourcePlayerId ?? playerId
    return services.getPreppedSpellChoices(game).some(choice => isAlly(game, sourceId, choice.playerId))
  }
  if (condition.kind === 'has_prepped_spell') {
    const sourceId = resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
    const pendingCast = resolution?.pendingSpellCast
    const rules = condition.prepAlignment
      ? getNemesisRules(getNemesisDefinition(game.nemesis.definitionId)?.rulesModuleId ?? game.nemesis.definitionId)
      : null
    return services.getPreppedSpellChoices(game).some(choice => {
      if (condition.ownerScope === 'ally' && !isAlly(game, sourceId, choice.playerId)) return false
      if (condition.ownerScope === 'self' && choice.playerId !== sourceId) return false
      if (condition.excludeSourceSpell && pendingCast &&
        choice.playerId === pendingCast.playerId &&
        choice.breachIndex === pendingCast.breachIndex &&
        choice.spellIndex === pendingCast.spellIndex &&
        choice.cardId === pendingCast.cardId) return false
      const cost = services.getPreppedSpellCost(game, choice.playerId, choice.breachIndex, choice.spellIndex)
      if (condition.prepAlignment) {
        const aligned = rules?.isSpellAligned?.(game, choice, { kind: 'nemesis', id: 'nemesis', label: 'Nemesis' }) === true
        if (aligned !== (condition.prepAlignment === 'aligned')) return false
      }
      return cost !== null && cost >= (condition.minCost ?? 0)
    })
  }
  if (condition.kind === 'spells_cast_this_turn') {
    const value = player.spellsCastThisTurn ?? 0
    return condition.comparison === 'equals' ? value === condition.count : value >= condition.count
  }
  if (condition.kind === 'has_opened_breach') {
    const targetContext = condition.target === 'ally'
      ? resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
      : playerId
    return getSelectedPlayerTargets(game, targetContext, condition.target).some(target =>
      getPlayer(game, target.playerId).breaches.some(breach =>
        isPresentBreach(breach) && breach.opened &&
        (!condition.breachIndices || condition.breachIndices.includes(breach.index)),
      ),
    )
  }
  if (condition.kind === 'has_eligible_card_in_zone') {
    const sourceId = resolution?.sourcePlayerId ?? sourcePlayerId
    const targets = condition.target === 'source'
      ? sourceId ? [{ kind: 'player' as const, playerId: sourceId }] : []
      : getSelectedPlayerTargets(game,
        condition.target === 'ally' ? sourceId ?? playerId : playerId,
        condition.target ?? 'self')
    return targets.some(target => {
      const owner = getPlayer(game, target.playerId)
      const zones: CardZone[] = condition.zone === 'hand_or_discard'
        ? ['hand', 'discard']
        : [condition.zone]
      return zones.some(zone => getZoneCards(owner, zone).some(cardId => {
        const card = getCard(cardId)
        return condition.cardTypes.includes(card.type) &&
          (!condition.cardIds || condition.cardIds.includes(cardId)) &&
          card.cost >= (condition.minimumCost ?? 0) &&
          (condition.treasureLevel === undefined || card.treasureLevel === condition.treasureLevel)
      }))
    })
  }
  if (condition.kind === 'has_unopened_breach') {
    const sourceId = resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
    const targetContext = condition.target === 'ally' ? sourceId : playerId
    return getSelectedPlayerTargets(game, targetContext, condition.target ?? 'self').some(target =>
      getPlayer(game, target.playerId).breaches.some(breach => isPresentBreach(breach) && !breach.opened),
    )
  }
  if (condition.kind === 'all_breaches_opened') {
    const present = player.breaches.filter(isPresentBreach)
    return present.length > 0 && present.every(breach => breach.opened)
  }
  if (condition.kind === 'has_charge') return player.charge >= Math.max(0, condition.amount)
  if (condition.kind === 'has_pulse_token_capacity') return (player.pulseTokens ?? 0) < MAX_PULSE_TOKENS
  if (condition.kind === 'has_focusable_breach') {
    const target = condition.target === 'ally'
      ? (resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId)
      : playerId
    const scope = condition.target === 'ally' && isAlly(game, target, target) ? 'self' : condition.target
    return services.getBreachChoices(game, scope, target).length > 0
  }
  if (condition.kind === 'has_knowledge') {
    const targetId = condition.player === 'source'
      ? resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
      : playerId
    return (getPlayer(game, targetId).knowledge ?? 0) >= Math.max(0, condition.amount)
  }
  if (condition.kind === 'has_pulse_tokens') {
    const targetId = condition.player === 'source'
      ? resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
      : playerId
    return (getPlayer(game, targetId).pulseTokens ?? 0) >= Math.max(0, condition.amount)
  }
  if (condition.kind === 'has_aether') return getSpendableAether(player, 'general') >= Math.max(0, condition.amount)
  if (condition.kind === 'has_card_in_zone') {
    return getZoneCards(player, condition.zone).some(cardId =>
      (!condition.cardType || getCard(cardId).type === condition.cardType) &&
      (!condition.cardId || cardId === condition.cardId),
    )
  }
  if (condition.kind === 'zone_card_count') {
    const count = getZoneCards(player, condition.zone).filter(cardId =>
      (!condition.cardId || cardId === condition.cardId) &&
      (!condition.cardType || getCard(cardId).type === condition.cardType),
    ).length
    if (condition.comparison === 'equals') return count === condition.count
    if (condition.comparison === 'at_most') return count <= condition.count
    if (condition.comparison === 'greater_than') return count > condition.count
    return count >= condition.count
  }
  if (condition.kind === 'has_affordable_card_in_specific_deck') {
    const targetId = condition.player === 'source'
      ? resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
      : playerId
    const target = getPlayer(game, targetId)
    const resource = condition.payment === 'knowledge' ? target.knowledge ?? 0 : 0
    return (target.specificDeck ?? []).some(cardId => {
      const card = getCard(cardId)
      return card.type === condition.cardType && card.cost <= resource
    })
  }
  if (condition.kind === 'has_mage_specific_deck_card') {
    const targetId = condition.player === 'source'
      ? resolution?.sourcePlayerId ?? sourcePlayerId ?? playerId
      : playerId
    return (getPlayer(game, targetId).specificDeck?.length ?? 0) > 0
  }
  if (condition.kind === 'has_installed_breach_upgrade') {
    const owner = resolution?.pendingSpellCast
      ? getPlayer(game, resolution.pendingSpellCast.playerId)
      : player
    const breach = owner.breaches.find(item => item.index === condition.breachIndex)
    return (breach?.installedUpgrades?.length ?? 0) > 0
  }
  if (condition.kind === 'has_card_in_hand') {
    return player.hand.some(cardId => getCard(cardId).type === condition.cardType)
  }
  if (condition.kind === 'hand_card_count') {
    const count = player.hand.filter(cardId => {
      const card = getCard(cardId)
      return condition.cardTypes.includes(card.type as 'gem' | 'relic' | 'spell') && card.cost >= condition.minCost
    }).length
    return condition.comparison === 'equals' ? count === condition.count : count >= condition.count
  }
  if (condition.kind === 'set_supply_pile_empty') {
    if (!sourceCardId || sourceCardIndex === undefined) return false
    const sourceOwner = getPlayer(game, sourcePlayerId ?? playerId)
    const index = services.findPlayerCardInPlayIndex(sourceOwner, sourceCardId, sourceCardIndex)
    const pileIndex = index < 0 ? null : services.playerCardSupplyTarget(sourceOwner, index)
    return pileIndex !== null && (game.market.piles[pileIndex]?.remaining ?? 0) <= 0
  }
  if (condition.kind === 'supply_pile_empty') {
    const pile = game.market.piles.find(candidate => candidate.cardId === condition.cardId)
    return !pile || pile.remaining <= 0
  }
  let value = 0
  let expected = 0
  if (condition.kind === 'card_play_count_this_turn') {
    ensurePlayerCollections(player)
    value = player.cardPlayCountsThisTurn[condition.cardId] ?? 0
    if (condition.cardId === pendingPlayCardId) value++
    expected = condition.count
  } else if (condition.kind === 'open_breach_count') {
    value = player.breaches.filter(breach => isPresentBreach(breach) && breach.opened).length
    expected = condition.count
  } else if (condition.kind === 'prepped_spell_count') {
    value = services.getPreppedSpellChoices(game).filter(choice => {
      if (choice.playerId !== player.id) return false
      const cost = services.getPreppedSpellCost(game, choice.playerId, choice.breachIndex, choice.spellIndex)
      return cost !== null && cost >= (condition.minCost ?? 0)
    }).length
    expected = condition.count
  }
  if (condition.comparison === 'equals') return value === expected
  if (condition.comparison === 'at_most') return value <= expected
  if (condition.comparison === 'greater_than') return value > expected
  return value >= expected
}

export function matchingBlocks(
  cardId: string,
  playerId: string,
  game: GameState,
  trigger: CardEffectTrigger,
  sourceCardIndex: number | undefined,
  conditionPlayerId: string,
  pendingPlayCardId: string | undefined,
  effectSourcePlayerId: string,
  services: EffectConditionServices,
): CardEffectBlock[] {
  return (getCard(cardId).effects ?? []).filter(block => {
    if (block.trigger.kind !== trigger.kind) return false
    if (block.trigger.kind === 'while_prepped' && trigger.kind === 'while_prepped') {
      if (block.trigger.phase !== trigger.phase) return false
    }
    if (block.trigger.kind === 'while_in_play' && trigger.kind === 'while_in_play') {
      if (block.trigger.phase !== trigger.phase) return false
    }
    const blockEffectPlayerId = block.effectPlayerScope === 'owner' ? playerId : conditionPlayerId
    return conditionMatches(
      game, blockEffectPlayerId, block.condition, undefined, cardId, sourceCardIndex,
      effectSourcePlayerId, pendingPlayCardId, services,
    )
  })
}
