import type { CardEffect, DamageTargetRef, GameState, NemesisCardDef, PendingEffectResolution } from '../types'
import { getCard, getNemesisDefinition } from '../data'
import { isPresentBreach } from './breaches'
import { getPlayer } from './zones'
import { insertCardInstanceAt } from './card-instances'
import { recordHealthChange } from './health-feedback'
import { logMessage } from './action-log'
import { getNemesisRules } from '../nemesis/registry'
import { getDualBreachPrimarySpellForReservation } from './dual-breach'
import { getSubBoardTokenByInstance, removeSubBoardToken, syncSubBoardTokenLife } from './sub-board'
import {
  destroyCardFromZone, getBreachAttachedRelicZone, getBreachCardInstanceZone,
  getNemesisCardInstanceZone, getPlayerCardInstanceZone, moveCardBetweenZones, recordCardMove,
} from './card-movement'

function activeRules(game: GameState) {
  const definition = getNemesisDefinition(game.nemesis.definitionId)
  return getNemesisRules(definition?.rulesModuleId ?? game.nemesis.definitionId)
}

export function damageNemesis(game: GameState, amount: number, sourceCardId?: string): void {
  const definition = getNemesisDefinition(game.nemesis.definitionId)
  const allowedSources = definition?.damageOnlyFromCardIds
  const allowedValue = allowedSources && !allowedSources.includes(sourceCardId ?? '')
    ? 0
    : Math.max(0, amount)
  const value = activeRules(game)?.preventDamageToNemesis?.(game)
    ? 0
    : activeRules(game)?.modifyDamageTaken?.(game, allowedValue, sourceCardId) ?? allowedValue
  if (value > 0) recordHealthChange(game, { kind: 'damage', targetId: 'nemesis', amount: value })
  game.nemesis.hp -= value
  if (game.nemesis.hp <= 0) {
    game.nemesis.hp = 0
    finishGame(game, 'players')
  }
}

/** Deal damage to a resolved target reference. */
export function dealDamage(game: GameState, target: DamageTargetRef, amount: number, sourceCardId?: string): string {
  const value = Math.max(0, amount)
  if (target.kind === 'nemesis') {
    const before = game.nemesis.hp
    damageNemesis(game, value, sourceCardId)
    return logMessage(game, `Nemesis takes ${before - game.nemesis.hp} damage (${game.nemesis.hp}/${game.nemesis.maxHp})`,
      'log.effect.damage', { nemesisType: game.nemesis.type, amount: before - game.nemesis.hp, hp: game.nemesis.hp, max: game.nemesis.maxHp })
  }

  if (target.kind === 'gravehold') {
    if (game.damagePrevention) return logMessage(game, 'Gravehold suffers no damage this turn',
      'log.effect.prevented')
    const before = game.gravehold.hp
    game.gravehold.hp = Math.max(0, before - value)
    recordHealthChange(game, { kind: 'damage', targetId: 'gravehold', amount: value })
    if (game.gravehold.hp <= 0) checkGameOver(game)
    return logMessage(game, `Gravehold takes ${before - game.gravehold.hp} damage (${game.gravehold.hp}/${game.gravehold.maxHp})`,
      'log.effect.damage', { amount: before - game.gravehold.hp, hp: game.gravehold.hp, max: game.gravehold.maxHp })
  }

  if (target.kind === 'player') return sufferPlayerDamage(game, target.playerId, value)

  if (target.kind === 'sub_board_token') {
    const token = getSubBoardTokenByInstance(game, target.instanceId)
    if (!token || token.tokenId !== target.tokenId) return `Target ${target.label} is no longer in play`
    syncSubBoardTokenLife(game, tokenId =>
      activeRules(game)?.subBoardTokenMaxLife?.(game, tokenId))
    const before = Math.max(0, token.lifeTokens ?? 0)
    const resolvedValue = Math.min(value, before)
    if (resolvedValue > 0) {
      recordHealthChange(game, { kind: 'damage', targetId: target.id, amount: resolvedValue })
    }
    token.lifeTokens = before - resolvedValue
    if (token.lifeTokens === 0) {
      removeSubBoardToken(game, token.instanceId)
      return logMessage(game, `${target.label} takes ${before} damage and is defeated`,
        'log.effect.defeated', { targetCardId: token.tokenId, amount: before })
    }
    return logMessage(game, `${target.label} takes ${before - token.lifeTokens} damage (${token.lifeTokens} life remaining)`,
      'log.effect.minion', { targetCardId: token.tokenId, amount: before - token.lifeTokens, hp: token.lifeTokens })
  }

  const minion = game.nemesis.playArea.find(card =>
    card.cardType === 'minion' && card.placedAt === target.placedAt,
  )
  if (!minion) return `Target ${target.label} is no longer in play`
  const definition = getCard(minion.cardId) as NemesisCardDef
  const prevented = activeRules(game)?.preventDamageToMinion?.(game, minion) === true
  // Damage reduction cannot turn a positive hit into less than 1 damage, but
  // it must not create damage when the original damage instance is zero.
  const reducedValue = value > 0
    ? Math.max(1, value - Math.max(0, definition.damageReductionPerInstance ?? 0))
    : 0
  const resolvedValue = prevented
    ? 0
    : definition.damagePerInstance === undefined
      ? reducedValue
      : Math.min(reducedValue, Math.max(0, definition.damagePerInstance))
  const before = Math.max(0, minion.lifeTokens ?? 0)
  recordHealthChange(game, { kind: 'damage', targetId: `minion:${minion.placedAt}`, amount: resolvedValue })
  minion.lifeTokens = Math.max(Math.max(0, definition.minimumLife ?? 0), before - resolvedValue)
  if (minion.lifeTokens === 0) {
    const playIndex = game.nemesis.playArea.indexOf(minion)
    const instanceId = minion.instanceId ?? `${minion.cardId}:${minion.placedAt}`
    game.nemesis.playArea = game.nemesis.playArea.filter(card => card !== minion)
    const discard = getNemesisCardInstanceZone(game,
      definition.returnToSpecificDiscardOnDefeat ? 'strike_discard' : 'nemesis_discard')
    insertCardInstanceAt(game, discard.cards, discard.instanceIds, {
      cardId: minion.cardId, instanceId, revealed: true,
    }, 0, true)
    minion.instanceId = instanceId
    recordCardMove(game, instanceId, minion.cardId,
      { zoneId: 'nemesis:play_area', zone: 'nemesis_play_area', ownerId: 'nemesis', index: playIndex },
      { zoneId: discard.zoneId, zone: discard.zone, ownerId: discard.ownerId, index: 0 }, 'effect')
    return logMessage(game, `${target.label} takes ${before} damage and is defeated`,
      'log.effect.defeated', { targetCardId: minion.cardId, amount: before })
  }
  return logMessage(game, `${target.label} takes ${before - minion.lifeTokens} damage (${minion.lifeTokens} life remaining)`,
    'log.effect.minion', { targetCardId: minion.cardId, amount: before - minion.lifeTokens, hp: minion.lifeTokens })
}

export function sufferPlayerDamage(game: GameState, playerId: string, damage: number): string {
  const player = getPlayer(game, playerId)
  const value = Number.isFinite(damage) ? Math.max(0, damage) : 0
  if (game.damagePrevention) return logMessage(game, `${player.mageType} suffers no damage this turn`,
    'log.effect.prevented', { playerMageType: player.mageType })
  if (player.exhausted) {
    const graveholdDamage = value * 2
    game.gravehold.hp = Math.max(0, game.gravehold.hp - graveholdDamage)
    recordHealthChange(game, { kind: 'damage', targetId: 'gravehold', amount: graveholdDamage })
    if (game.gravehold.hp <= 0) checkGameOver(game)
    return logMessage(game, `${player.mageType} is exhausted; Gravehold takes ${graveholdDamage} damage (${game.gravehold.hp}/${game.gravehold.maxHp})`,
      'log.effect.exhausted', { playerMageType: player.mageType, amount: graveholdDamage, hp: game.gravehold.hp, max: game.gravehold.maxHp })
  }
  player.hp -= value
  recordHealthChange(game, { kind: 'damage', targetId: `player:${player.id}`, amount: value })
  return logMessage(game, `${player.mageType} takes ${value} damage (${player.hp}/${player.maxHp})`,
    'log.effect.damage', { playerMageType: player.mageType, amount: value, hp: player.hp, max: player.maxHp })
}

const outcomeText = {
  defeated: 'VICTORY! Nemesis defeated!',
  threshold: 'DEFEAT! The Nemesis has reached its life threshold!',
  deck: 'DEFEAT! The Nemesis deck is empty!',
  gravehold: 'DEFEAT! Gravehold destroyed!',
  exhausted: 'DEFEAT! All mages exhausted!',
  devoured: 'DEFEAT! All supply piles have been Devoured!',
  rule: 'DEFEAT! The Nemesis wins!',
} as const

const deckDepletedOutcomeText = 'VICTORY! The Nemesis deck is empty and no Minions or Powers remain!'

/** Rulebook p20 #64: at the end of any turn, an empty deck with no Minion or Power is a win. */
export function isNemesisDeckDepletedVictory(game: GameState): boolean {
  return game.nemesis.deck.length === 0 &&
    !game.nemesis.playArea.some(card => card.cardType === 'minion' || card.cardType === 'power') &&
    !(game.nemesis.subBoardTokens ?? []).some(token =>
      token.lifeTokens !== undefined && token.lifeTokens > 0)
}

/** Read-only so restored games can explain the outcome without applying it again. */
export function gameOverReason(game: GameState): keyof typeof outcomeText | null {
  if (game.nemesis.hp <= 0 || (game.gameOver && game.winner === 'players')) return 'defeated'
  const definition = getNemesisDefinition(game.nemesis.definitionId)
  if (definition?.lifeLossThreshold != null && game.nemesis.hp >= definition.lifeLossThreshold) return 'threshold'
  if (definition?.deckEmptyLoses && game.nemesis.deck.length === 0) return 'deck'
  if (game.gravehold.hp <= 0) return 'gravehold'
  if (game.playersLostByRule) return 'rule'
  if (game.players.length > 1 && game.players.every(player => player.exhausted)) return 'exhausted'
  if (definition?.specificPileKind === 'devoured' && game.market.piles.every(pile => pile.remaining <= 0)) return 'devoured'
  return null
}

/** Check immediate outcomes and the rulebook's end-of-turn deck-depletion victory. */
export function checkTurnEndGameOver(game: GameState): string | null {
  if (game.gameOver) return null
  const immediate = checkGameOver(game)
  if (immediate) return immediate
  if (isNemesisDeckDepletedVictory(game)) {
    finishGame(game, 'players')
    return logMessage(game, deckDepletedOutcomeText, 'log.outcome.deckDepleted')
  }
  return null
}

export function checkGameOver(game: GameState): string | null {
  const reason = gameOverReason(game)
  if (!reason) return null
  finishGame(game, reason === 'defeated' ? 'players' : 'nemesis')
  return logMessage(game, outcomeText[reason], `log.outcome.${reason}`)
}

export function finishGame(game: GameState, winner: string): void {
  game.gameOver = true
  game.winner = winner
  for (const player of game.players) player.pulseTokens = 0
}

/** End the game through a rule printed on the Nemesis mat or one of its cards. */
export function playersLoseByRule(game: GameState): string {
  game.playersLostByRule = true
  finishGame(game, 'nemesis')
  return logMessage(game, outcomeText.rule, 'log.outcome.rule')
}

/** Effects of prepped spells that trigger when their owner suffers damage. */
export function playerDamageTriggerEffects(
  game: GameState, playerId: string, outerContext?: CardEffect,
): CardEffect[] {
  const player = game.players.find(candidate => candidate.id === playerId)
  if (!player) return []
  const restoreOuter: CardEffect = outerContext
    ? { ...outerContext, kind: 'restore_effect_context', preserveSpellDamageState: true }
    : { kind: 'restore_effect_context', sourcePlayerId: playerId, preserveSpellDamageState: true }
  return player.breaches
    .filter(isPresentBreach)
    .flatMap(breach => breach.prepSpells.flatMap(cardId =>
      (getCard(cardId).effects ?? [])
        .filter(block => block.trigger.kind === 'while_prepped' && block.trigger.phase === 'on_suffer_damage')
        .flatMap(block => [
          {
            kind: 'restore_effect_context' as const,
            sourcePlayerId: playerId,
            sourceCardOwnerId: playerId,
            sourceCardId: cardId,
            effectPlayerId: playerId,
            preserveSpellDamageState: true,
          },
          ...block.effects,
          restoreOuter,
        ]),
    ))
}

/** Apply player damage and queue prepped-spell damage triggers before the rest of the resolution. */
export function sufferPlayerDamageWithTriggers(
  game: GameState, playerId: string, damage: number, resolution?: PendingEffectResolution,
): string {
  const player = game.players.find(candidate => candidate.id === playerId)
  const prevented = game.damagePrevention
  const wasExhausted = player?.exhausted === true
  const hpBefore = player?.hp ?? 0
  const value = Number.isFinite(damage) ? Math.max(0, damage) : 0
  const message = sufferPlayerDamage(game, playerId, damage)
  if (!resolution || !player || prevented || wasExhausted || value <= 0 || player.exhausted || player.hp <= 0 ||
    player.hp >= hpBefore) {
    return message
  }
  const triggers = playerDamageTriggerEffects(game, playerId, {
    kind: 'restore_effect_context',
    sourcePlayerId: resolution.sourcePlayerId,
    sourceCardOwnerId: resolution.sourceCardOwnerId,
    sourceCardId: resolution.sourceCardId,
    effectPlayerId: resolution.effectPlayerId,
    pendingSpellCast: resolution.pendingSpellCast ? { ...resolution.pendingSpellCast } : undefined,
    spellDamageBonus: resolution.spellDamageBonus,
    spellAdditionalDamageBonus: resolution.spellAdditionalDamageBonus,
  })
  if (triggers.length > 0) {
    resolution.remainingEffects = [...triggers, ...resolution.remainingEffects]
  }
  return message
}

export function checkPlayerDeath(game: GameState, playerId: string, deferConsequences = false): string | null {
  const player = getPlayer(game, playerId)
  if (player.hp <= 0 && !player.exhausted) {
    const excess = Math.max(0, -player.hp)
    player.hp = 0
    player.exhausted = true
    // Preserve the direct helper behavior. Effect resolution passes true and
    // queues the ordered consequences so they can pause and resume safely.
    if (!deferConsequences) {
      game.gravehold.hp = Math.max(0, game.gravehold.hp - excess * 2)
      recordHealthChange(game, { kind: 'damage', targetId: 'gravehold', amount: excess * 2 })
      const openBreach = player.breaches.find(breach =>
        isPresentBreach(breach) && breach.opened && !breach.indestructible,
      )
      if (openBreach) {
        openBreach.opened = false
        const reservedPrimary = getDualBreachPrimarySpellForReservation(player, openBreach)
        if (reservedPrimary) {
          const primaryZone = getBreachCardInstanceZone(game, player.id, reservedPrimary.breach.index)
          const spellIndex = reservedPrimary.instanceId
            ? primaryZone.instanceIds.indexOf(reservedPrimary.instanceId)
            : reservedPrimary.spellIndex
          if (spellIndex >= 0 && primaryZone.cards[spellIndex]) {
            destroyCardFromZone(game, primaryZone, spellIndex, 'destroy', false)
          }
        }
        const spells = getBreachCardInstanceZone(game, player.id, openBreach.index)
        for (let index = spells.cards.length - 1; index >= 0; index -= 1) {
          destroyCardFromZone(game, spells, index, 'destroy', false)
        }
        openBreach.prepSpells = []
        openBreach.preppedThisTurn = []
        openBreach.preppedSpellFaceDown = []
        openBreach.prepSpellPartnerBreach = []
        openBreach.dualBreachReservation = undefined
        if (openBreach.attachedRelic) {
          const attachment = getBreachAttachedRelicZone(game, player.id, openBreach.index)
          const discard = getPlayerCardInstanceZone(game, openBreach.attachedRelic.ownerId, 'discard')
          if (attachment) moveCardBetweenZones(game, attachment, 0, discard, 0, 'destroy')
        }
        openBreach.present = false
      }
      player.charge = 0
      const gameOver = checkGameOver(game)
      const breachOutcome = openBreach ? 'Breach lost' : 'no Breach destroyed'
      return gameOver
        ? `${player.mageType} EXHAUSTED! ${breachOutcome}, Gravehold -${excess * 2}; ${gameOver}`
        : `${player.mageType} EXHAUSTED! ${breachOutcome}, Gravehold -${excess * 2}`
    }
    return logMessage(game, `${player.mageType} EXHAUSTED! Nemesis unleashes twice; choose a Breach to destroy`,
      'log.outcome.exhaustion', { playerMageType: player.mageType })
  }
  return null
}
