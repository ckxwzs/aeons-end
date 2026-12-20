import {
  canActivateAbilityDuringMain,
  canGainCharge,
  canPlaceNemesisSubBoardToken,
  getBreachActionCosts,
  getBuyableCards,
  getCastableSpells,
  getDevelopActions,
  getNemesisDiscardActions,
  getPlayer,
  getPlayerCardInPlayActions,
  getPreppedCardActions,
  getPreppedSpellChoices,
  getRecallActions,
  getSpendableAether,
  getSpellBreachTargets,
} from '@engine/engine'
import { getCard, getNemesisDefinition, MAGES } from '@engine/data'
import { getNemesisRules } from '@engine/nemesis/registry'
import type { GameState, PendingDecision } from '@engine/types'
import type { OnlineAction } from '../../components/battle-board/types'

const MAX_DECISION_ANSWERS = 1000
const HIDDEN_DECK_CARD = 'unknown'

type AnyRecord = Record<string, any>

function isPlayerId(game: GameState, playerId: unknown): playerId is string {
  return typeof playerId === 'string' && game.players.some((player) => player.id === playerId)
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value)
  }
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null'
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  if (typeof value === 'object' && value) {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record).sort().flatMap((key) => {
      const item = record[key]
      return item === undefined ? [] : [`${JSON.stringify(key)}:${canonicalize(item)}`]
    }).join(',')}}`
  }
  return 'null'
}

function combinationSelections<T>(items: T[], min: number, max: number): T[][] {
  const upper = Math.min(Math.max(0, max), items.length)
  const lower = Math.max(0, min)
  if (lower > upper) return []
  const results: T[][] = []
  function add(chosen: T[]) {
    results.push(chosen.slice())
    if (results.length > MAX_DECISION_ANSWERS) throw new Error('too many decision choices')
  }
  function walk(start: number, chosen: T[]) {
    if (chosen.length >= lower) add(chosen)
    if (chosen.length >= upper) return
    for (let index = start; index < items.length; index += 1) {
      chosen.push(items[index]!)
      walk(index + 1, chosen)
      chosen.pop()
    }
  }
  walk(0, [])
  return results
}

function permutationSelections<T>(items: T[]): T[][] {
  let total = 1
  for (let count = 2; count <= items.length; count += 1) {
    total *= count
    if (total > MAX_DECISION_ANSWERS) throw new Error('too many decision choices')
  }
  const results: T[][] = []
  const used = new Array(items.length).fill(false)
  const order: T[] = []
  function walk() {
    if (order.length === items.length) {
      results.push(order.slice())
      return
    }
    for (let index = 0; index < items.length; index += 1) {
      if (used[index]) continue
      used[index] = true
      order.push(items[index]!)
      walk()
      order.pop()
      used[index] = false
    }
  }
  walk()
  return results
}

function enabledCandidates(candidates: unknown): AnyRecord[] {
  return Array.isArray(candidates)
    ? candidates.filter((item): item is AnyRecord => !!item && item.disabled !== true)
    : []
}

function enabledCollectiveCandidates(candidates: unknown): AnyRecord[] {
  return Array.isArray(candidates)
    ? candidates.filter((item): item is AnyRecord => !!item && !!item.choice && item.choice.disabled !== true)
    : []
}

function distributeCardSelections(decision: AnyRecord, game: GameState): AnyRecord[] {
  const cards = Array.isArray(decision.cards) ? decision.cards : []
  const instanceIds = cards.map((card: AnyRecord) => card?.instanceId)
  if (instanceIds.some((id: unknown) => typeof id !== 'string' || id.length === 0) ||
    new Set(instanceIds).size !== instanceIds.length) return []
  const players: string[] = []
  for (const playerId of Array.isArray(decision.players) ? decision.players : []) {
    if (isPlayerId(game, playerId) && !players.includes(playerId)) players.push(playerId)
  }
  if (cards.length > 0 && players.length === 0) return []
  let total = 1
  for (let index = 0; index < cards.length; index += 1) {
    total *= players.length
    if (total > MAX_DECISION_ANSWERS) throw new Error('too many decision choices')
  }
  const results: AnyRecord[] = []
  const assignments: Array<{ instanceId: string; playerId: string }> = []
  function walk(index: number) {
    if (index === cards.length) {
      results.push({ kind: 'distribute_cards', assignments: assignments.map((item) => ({ ...item })) })
      return
    }
    for (const playerId of players) {
      assignments.push({ instanceId: cards[index].instanceId, playerId })
      walk(index + 1)
      assignments.pop()
    }
  }
  walk(0)
  return results
}

function preppedSpellSelections(decision: AnyRecord): AnyRecord[] {
  const candidates = Array.isArray(decision.candidates) ? decision.candidates : []
  const required = Array.isArray(decision.requiredChoices) ? decision.requiredChoices : []
  const keyOf = (choice: AnyRecord) =>
    `${choice.playerId}:${choice.breachIndex}:${choice.spellIndex}:${choice.cardId}`
  const requiredKeys = new Set(required.map(keyOf))
  const remaining = candidates.filter((choice: AnyRecord) => !requiredKeys.has(keyOf(choice)))
  const minExtra = Math.max(0, decision.min - required.length)
  const maxExtra = Math.max(minExtra, decision.max - required.length)
  return combinationSelections(remaining, minExtra, maxExtra)
    .map((extra) => ({ kind: 'select_prepped_spells', choices: [...required, ...extra] }))
}

function decisionAnswers(game: GameState, decision: PendingDecision): AnyRecord[] {
  const d = decision as unknown as AnyRecord
  switch (d.kind) {
    case 'choose_one':
      return enabledCandidates(d.options).map((option) => ({ kind: 'choose_one', optionId: option.id }))
    case 'choose_optional': {
      const answers: AnyRecord[] = []
      if (!d.accept || d.accept.disabled !== true) answers.push({ kind: 'choose_optional', accepted: true })
      if (!d.skip || d.skip.disabled !== true) answers.push({ kind: 'choose_optional', accepted: false })
      return answers
    }
    case 'choose_token_amount': {
      const answers: AnyRecord[] = []
      const min = Math.max(0, d.minAmount ?? 0)
      const max = d.maxAmount ?? min
      for (let amount = min; amount <= max; amount += 1) {
        answers.push({ kind: 'choose_token_amount', amount })
      }
      return answers
    }
    case 'select_cards': {
      const candidates = enabledCandidates(d.candidates)
      const combinations = combinationSelections(candidates, d.min, d.max)
      if (d.reorderable !== true) {
        return combinations.map((choices) => ({ kind: 'select_cards', choices }))
      }
      const orders = permutationSelections(candidates)
      if (combinations.length * orders.length > MAX_DECISION_ANSWERS) throw new Error('too many decision choices')
      const answers: AnyRecord[] = []
      for (const choices of combinations) {
        for (const order of orders) answers.push({ kind: 'select_cards', choices, order })
      }
      return answers
    }
    case 'select_collective_cards':
      return combinationSelections(enabledCollectiveCandidates(d.candidates), d.min, d.max)
        .map((choices) => ({ kind: 'select_collective_cards', choices }))
    case 'select_breach':
      return (d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_breach', choice }))
    case 'select_conjure_breach':
      return [
        ...(d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_conjure_breach', choice })),
        { kind: 'select_conjure_breach', choice: null },
      ]
    case 'distribute_cards':
      return distributeCardSelections(d, game)
    case 'reorder_turn_order': {
      const cards = Array.isArray(d.cards) ? d.cards : []
      const indexes = cards.map((card: AnyRecord) => card?.index)
      if (indexes.some((index: unknown) => !Number.isInteger(index)) || new Set(indexes).size !== indexes.length) {
        return []
      }
      return permutationSelections(indexes).map((order) => ({ kind: 'reorder_turn_order', order }))
    }
    case 'select_exhaust_breach':
      return (d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_exhaust_breach', choice }))
    case 'select_prepped_spell': {
      const answers = (d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_prepped_spell', choice }))
      if (d.allowSkip) answers.push({ kind: 'select_prepped_spell', choice: null })
      return answers
    }
    case 'select_prepped_spells':
      return preppedSpellSelections(d)
    case 'select_life_target':
      return (d.targets ?? []).map((target: unknown) => ({ kind: 'select_life_target', target }))
    case 'select_player_target':
      return (d.targets ?? []).map((target: unknown) => ({ kind: 'select_player_target', target }))
    case 'select_damage_target':
      return (d.targets ?? []).map((target: unknown) => ({ kind: 'select_damage_target', target }))
    case 'allocate_divided_damage': {
      const allocation = game.pendingEffect && (game.pendingEffect as AnyRecord).dividedDamageAllocation
      if (!allocation) return []
      const answers: AnyRecord[] = []
      const amounts = allocation.amounts ?? {}
      for (const target of d.targets ?? []) {
        if (allocation.remaining > 0) {
          answers.push({ kind: 'allocate_divided_damage', action: 'add', targetId: target.id })
        }
        if ((amounts[target.id] ?? 0) > 0) {
          answers.push({ kind: 'allocate_divided_damage', action: 'remove', targetId: target.id })
        }
      }
      const assigned = Object.values(amounts).reduce((sum: number, amount) => sum + Number(amount), 0)
      if (allocation.remaining === 0 && assigned === allocation.total) {
        answers.push({ kind: 'allocate_divided_damage', action: 'confirm' })
      }
      return answers
    }
    case 'confirm_oracle_nemesis_damage_target':
      return [
        { kind: 'confirm_oracle_nemesis_damage_target', accepted: true },
        { kind: 'confirm_oracle_nemesis_damage_target', accepted: false },
      ]
    case 'select_market_pile':
      return (d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_market_pile', choice }))
    case 'select_setup_devour_pile':
      return (d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_setup_devour_pile', choice }))
    case 'select_setup_exiled_pile':
      return (d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_setup_exiled_pile', choice }))
    case 'select_setup_supply_replacement':
      return (d.candidates ?? []).map((choice: unknown) => ({ kind: 'select_setup_supply_replacement', choice }))
    case 'select_turn_order_card':
      return (d.cards ?? []).map((choice: unknown) => ({ kind: 'select_turn_order_card', choice }))
    case 'confirm_turn_order_reveal':
      return [{ kind: 'confirm_turn_order_reveal', accepted: true }]
    case 'confirm_nemesis_draw':
      return [{ kind: 'confirm_nemesis_draw', accepted: true }]
    case 'confirm_nemesis_effect':
      return [{ kind: 'confirm_nemesis_effect', accepted: true }]
    case 'confirm_revealed_card':
      return [{ kind: 'confirm_revealed_card', accepted: true }]
    case 'choose_turn_order_position':
      return [
        { kind: 'choose_turn_order_position', position: 'top' },
        { kind: 'choose_turn_order_position', position: 'bottom' },
      ]
    case 'confirm_prepped_effect':
      return [{ kind: 'confirm_prepped_effect', accepted: true }]
    case 'confirm_player_card_effect':
      return [{ kind: 'confirm_player_card_effect', accepted: true }]
    case 'place_specific_deck_card': {
      const answers: AnyRecord[] = []
      for (const card of d.cards ?? []) {
        for (const placement of ['top', 'bottom']) {
          answers.push({ kind: 'place_specific_deck_card', cardId: card.cardId, placement, slot: card.slot })
        }
      }
      return answers
    }
    default:
      return []
  }
}

function availableAether(player: AnyRecord): number {
  const regular = Math.max(0, (player.bonusAether ?? 0) - (player.regularAetherSpent ?? 0))
  const earned = player.conditionalAetherEarned ?? {}
  const spent = player.condAetherSpent ?? {}
  let conditional = 0
  for (const [condition, amount] of Object.entries(earned)) {
    conditional += Math.max(0, Number(amount) - Number(spent[condition] ?? 0))
  }
  return regular + conditional + Math.max(0, player.aetherTokens ?? 0)
}

function canUseAbility(game: GameState, player: ReturnType<typeof getPlayer>): boolean {
  if (!player || player.charge < player.chargeThreshold) return false
  if (!canActivateAbilityDuringMain(game, player.id)) return false
  const definition = (MAGES as AnyRecord)[player.mageType]
  if (!definition || !Array.isArray(definition.abilityEffects) || definition.abilityEffects.length === 0 ||
    definition.abilityTrigger?.kind !== 'main_phase') return false
  if (definition.abilityEffects.some((effect: AnyRecord) => effect.kind === 'cast_prepped_spell') &&
    getPreppedSpellChoices(game).length === 0) return false
  return true
}

function canBuySpecificPile(game: GameState, player: ReturnType<typeof getPlayer>): boolean {
  if (!player) return false
  const pileKind = (getNemesisDefinition(game.nemesis.definitionId) as AnyRecord | undefined)?.specificPileKind
  if (pileKind !== 'devoured' && pileKind !== 'exiled') return false
  const cardId = game.nemesis.strikeDeck && game.nemesis.strikeDeck[0]
  if (!cardId) return false
  const card = getCard(cardId)
  const spendType = card.type === 'gem' ? 'gem'
    : card.type === 'spell' ? 'spell'
    : card.type === 'relic' ? 'relic' : 'general'
  const cost = card.cost + (pileKind === 'exiled' ? 1 : 0)
  return getSpendableAether(player, spendType) >= cost
}

function firethornCardIdFor(game: GameState, player: ReturnType<typeof getPlayer>): string | null {
  if (!player || player.mageType !== 'inco') return null
  const cardId = player.specificDeck && player.specificDeck[0]
  if (typeof cardId !== 'string' || cardId.length === 0) return null
  const card = getCard(cardId)
  const spendType = card.type === 'gem' || card.type === 'spell' || card.type === 'relic'
    ? card.type
    : 'gain'
  return getSpendableAether(player, spendType) >= 5 ? cardId : null
}

function activeSubBoardPlacement(game: GameState): AnyRecord | null {
  const definition = getNemesisDefinition(game.nemesis.definitionId)
  const rules = getNemesisRules(definition?.rulesModuleId ?? game.nemesis.definitionId) as AnyRecord | null
  return rules?.subBoard?.placement ?? null
}

function pushUnique(actions: OnlineAction[], seen: Set<string>, action: OnlineAction) {
  let key: string
  try {
    key = `${action.type}:${canonicalize(action.args)}`
  } catch {
    return
  }
  if (seen.has(key)) return
  seen.add(key)
  actions.push(action)
}

function hiddenDeckCandidateIndexes(game: GameState, decision: PendingDecision | null | undefined): Set<number> | null {
  if (!decision || decision.kind !== 'select_cards' || decision.reorderable !== true) return null
  const d = decision as unknown as AnyRecord
  const candidates = Array.isArray(d.candidates) ? d.candidates : []
  const deckCandidates = candidates.filter((candidate: AnyRecord) =>
    candidate && candidate.zone === 'deck' && Number.isInteger(candidate.index))
  if (deckCandidates.length === 0) return null
  let ownerId: string | undefined
  if (isPlayerId(game, d.ownerId)) ownerId = d.ownerId
  else {
    const pending = game.pendingEffect as AnyRecord | null
    if (isPlayerId(game, pending?.effectPlayerId)) ownerId = pending?.effectPlayerId
    else if (isPlayerId(game, pending?.sourcePlayerId)) ownerId = pending?.sourcePlayerId
    else if (isPlayerId(game, pending?.awaiting?.playerId)) ownerId = pending?.awaiting?.playerId
  }
  if (!ownerId) return null
  const owner = game.players.find((candidate) => candidate.id === ownerId)
  const hidden = new Set<number>()
  for (const candidate of deckCandidates) {
    const instanceId = (owner as AnyRecord | undefined)?.deckInstanceIds?.[candidate.index]
    if (typeof instanceId !== 'string' || (game as AnyRecord).cardInstanceStates?.[instanceId]?.revealed !== true) {
      hidden.add(candidate.index)
    }
  }
  return hidden
}

function redactDeckChoice(choice: unknown, hidden: Set<number>): unknown {
  if (!choice || typeof choice !== 'object' || Array.isArray(choice)) return choice
  const record = choice as AnyRecord
  if (record.zone !== 'deck' || !hidden.has(record.index)) return choice
  return { zone: 'deck', index: record.index, cardId: HIDDEN_DECK_CARD }
}

function redactHiddenDeckAnswer(answer: AnyRecord, hidden: Set<number>): AnyRecord {
  if (answer.kind !== 'select_cards') return answer
  const redacted: AnyRecord = { ...answer }
  if (Array.isArray(answer.choices)) {
    redacted.choices = answer.choices.map((choice: unknown) => redactDeckChoice(choice, hidden))
  }
  if (Array.isArray(answer.order)) {
    redacted.order = answer.order.map((choice: unknown) => redactDeckChoice(choice, hidden))
  }
  return redacted
}

export function localActionsFor(game: GameState, seatIndex: number): OnlineAction[] {
  const seat = game.players[seatIndex]
  if (!seat || game.gameOver) return []
  if (game.pendingDecision) {
    const decision = game.pendingDecision
    const ownerId = (decision as unknown as AnyRecord).ownerId
      ?? (decision as unknown as AnyRecord).playerId
      ?? (decision.kind === 'reorder_turn_order' ? (game.pendingEffect as AnyRecord | null)?.sourcePlayerId : undefined)
    const ownerSeat = isPlayerId(game, ownerId)
      ? game.players.findIndex((player) => player.id === ownerId)
      : game.players.findIndex((player) => player.id === game.currentTurn)
    if (ownerSeat >= 0 && ownerSeat !== seatIndex && ownerId !== undefined) return []
    const hidden = hiddenDeckCandidateIndexes(game, decision)
    return decisionAnswers(game, decision).map((answer) => ({
      type: 'decide',
      args: [
        decision.id,
        hidden && hidden.size > 0 ? redactHiddenDeckAnswer(answer, hidden) : answer,
      ],
    }))
  }
  if (!game.currentTurn || game.currentTurn === 'nemesis') return []
  const activeSeat = game.players.findIndex((player) => player.id === game.currentTurn)
  if (activeSeat < 0) return []
  const player = getPlayer(game, seat.id)
  if (!player) return []
  const actions: OnlineAction[] = []
  if (game.currentPhase === 'casting') {
    if (seatIndex === activeSeat) {
      const castable = getCastableSpells(game, player.id)
      for (const spell of castable) {
        actions.push({ type: 'cast', args: [player.id, spell.breachIndex, spell.spellIndex] })
      }
      if (castable.every((spell) => !spell.mustCast)) {
        actions.push({ type: 'main', args: [player.id] })
      }
    }
    return actions
  }
  if (game.currentPhase !== 'main') return []
  if (seatIndex === activeSeat) {
    for (let handIndex = 0; handIndex < player.hand.length; handIndex += 1) {
      const cardId = player.hand[handIndex]!
      const card = getCard(cardId)
      if (card.type === 'gem' || card.type === 'relic' || card.type === 'treasure') {
        actions.push({ type: 'play', args: [player.id, cardId, handIndex] })
      }
      if (card.type === 'spell') {
        const seenBreaches = new Set<number>()
        for (const breachIndex of getSpellBreachTargets(game, player.id, cardId)) {
          if (seenBreaches.has(breachIndex)) continue
          seenBreaches.add(breachIndex)
          actions.push({ type: 'prep', args: [player.id, cardId, breachIndex, handIndex] })
        }
      }
    }
    for (const buyable of getBuyableCards(game)) {
      if (buyable.affordable && buyable.remaining > 0) {
        actions.push({ type: 'buy', args: [player.id, buyable.pileIndex] })
      }
    }
    if (canBuySpecificPile(game, player)) actions.push({ type: 'buySpecific', args: [player.id] })
    for (const develop of getDevelopActions(game, player.id)) {
      actions.push({
        type: develop.source === 'supply' ? 'developSupply' : 'developZone',
        args: [player.id, develop.index, develop.cardId],
      })
    }
    for (const recall of getRecallActions(game, player.id)) {
      actions.push({ type: 'recall', args: [player.id, recall.discardIndex, recall.cardId] })
    }
    const firethornCardId = firethornCardIdFor(game, player)
    if (firethornCardId) actions.push({ type: 'firethorn', args: [player.id, firethornCardId] })
    const placement = activeSubBoardPlacement(game)
    if (placement && Array.isArray(placement.regionIds)) {
      for (const regionId of placement.regionIds) {
        if (canPlaceNemesisSubBoardToken(game, player.id, placement.tokenId, regionId)) {
          actions.push({ type: 'placeToken', args: [player.id, placement.tokenId, regionId] })
        }
      }
    }
    if (canGainCharge(game, player.id, 1)) actions.push({ type: 'charge', args: [player.id, 1] })
    const breachAether = getSpendableAether(player, 'breach')
    for (const breach of player.breaches) {
      if (breach.present === false) continue
      const costs = getBreachActionCosts(game, player.id, breach.index)
      if (!costs) continue
      if (!breach.opened && breach.focusCount < breach.focusToOpen && costs.focus <= breachAether) {
        actions.push({ type: 'focus', args: [player.id, breach.index] })
      }
      if (!breach.opened && costs.open <= breachAether) {
        actions.push({ type: 'open', args: [player.id, breach.index] })
      }
    }
    const seen = new Set<string>()
    for (const action of getPreppedCardActions(game, player.id)) {
      if (action.kind === 'return_card_to_hand') {
        for (const choice of action.choices) {
          pushUnique(actions, seen, { type: 'preppedCard', args: [player.id, JSON.parse(JSON.stringify(choice))] })
        }
      } else if (action.kind === 'activate_effect') {
        pushUnique(actions, seen, {
          type: 'preppedSpell',
          args: [player.id, action.breachIndex, action.spellIndex],
        })
      }
    }
    for (const action of getPlayerCardInPlayActions(game, player.id)) {
      pushUnique(actions, seen, { type: 'inPlay', args: [player.id, action.cardIndex] })
    }
    for (const action of getNemesisDiscardActions(game, player.id)) {
      pushUnique(actions, seen, { type: 'discardPower', args: [player.id, action.instanceId] })
    }
    actions.push({ type: 'endTurn', args: [player.id] })
  }
  if (canUseAbility(game, player)) actions.push({ type: 'ability', args: [player.id] })
  return actions
}

export function availableAetherForLocal(player: AnyRecord): number {
  return availableAether(player)
}
