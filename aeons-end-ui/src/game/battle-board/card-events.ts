import type { GameState } from '@engine/types'
import type {
  BoardCardEvent,
  BoardCardEventBatch,
  BoardEventZone,
  BoardFeedbackEvent,
} from '../../components/battle-board/types'

type AnyRecord = Record<string, any>

const CARD_MOVE_KINDS = new Set([
  'move', 'create', 'destroy', 'reorder', 'shuffle', 'reveal', 'temporary',
])

const CARD_MOVE_REASONS = new Set([
  'play', 'discard', 'discard_cost', 'discard_phase', 'draw', 'gain', 'buy',
  'develop', 'swap', 'prep_spell', 'cast_spell', 'recall', 'destroy',
  'return', 'effect', 'nemesis_turn', 'setup', 'shuffle', 'reorder',
  'reveal', 'temporary',
])

function finitePositiveAmount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0
}

function projectEventZone(address: AnyRecord | undefined): BoardEventZone | undefined {
  if (!address || typeof address !== 'object') return undefined
  if (typeof address.zone !== 'string' || address.zone.length === 0) return undefined
  const zone: BoardEventZone = { zone: address.zone }
  if (typeof address.zoneId === 'string' && address.zoneId.length > 0 &&
    address.zoneId.length <= 160) zone.zoneId = address.zoneId
  if (address.ownerId === null) zone.ownerId = null
  else if (typeof address.ownerId === 'string' && address.ownerId.length > 0) zone.ownerId = address.ownerId
  return zone
}

function breachCardState(game: GameState, instanceId: unknown, cardId: unknown): string {
  if (!game || !Array.isArray(game.players)) return 'absent'
  let sawFaceUp = false
  for (const player of game.players) {
    const breaches = (player as unknown as AnyRecord).breaches
    for (const breach of Array.isArray(breaches) ? breaches : []) {
      const ids = Array.isArray(breach.preppedSpellInstanceIds) ? breach.preppedSpellInstanceIds : []
      const spells = Array.isArray(breach.prepSpells) ? breach.prepSpells : []
      const faceDown = Array.isArray(breach.preppedSpellFaceDown) ? breach.preppedSpellFaceDown : []
      if (instanceId) {
        const index = ids.indexOf(instanceId)
        if (index < 0) continue
        return faceDown[index] === true ? 'faceDown' : 'faceUp'
      }
      if (!cardId) continue
      for (let index = 0; index < spells.length; index += 1) {
        if (spells[index] !== cardId) continue
        if (faceDown[index] === true) return 'faceDown'
        sawFaceUp = true
      }
    }
  }
  return sawFaceUp ? 'faceUp' : 'absent'
}

function temporaryZoneIsPublic(address: AnyRecord, seatPlayerId: string | undefined): boolean {
  const zoneId = typeof address.zoneId === 'string' ? address.zoneId : ''
  if (zoneId === 'temporary:nemesis_draw' || zoneId === 'temporary:strike_resolution') return true
  if (
    zoneId.startsWith('temporary:deck_reveal:') ||
    zoneId.startsWith('temporary:conjure:') ||
    zoneId.startsWith('temporary:corruption:') ||
    zoneId.startsWith('temporary:in_hand:') ||
    zoneId.startsWith('temporary:specific_deck:')
  ) {
    return typeof address.ownerId === 'string' && address.ownerId === seatPlayerId
  }
  return false
}

function eventZoneIsPublic(
  game: GameState,
  address: AnyRecord | undefined,
  seatPlayerId: string | undefined,
  instanceId: unknown,
  cardId: unknown,
): boolean {
  if (!address || typeof address !== 'object') return false
  const zone = address.zone
  if (typeof zone !== 'string' || zone.length === 0) return false
  switch (zone) {
    case 'hand':
      return typeof address.ownerId === 'string' && address.ownerId === seatPlayerId
    case 'played_this_turn':
    case 'player_cards_in_play':
    case 'nemesis_play_area':
    case 'nemesis_set_aside':
    case 'supply':
    case 'develop':
      return true
    case 'breach':
      return breachCardState(game, instanceId, cardId) === 'faceUp'
    case 'temporary':
      return temporaryZoneIsPublic(address, seatPlayerId)
    default:
      return false
  }
}

function eventCardIsPublic(
  game: GameState,
  event: AnyRecord,
  seatPlayerId: string | undefined,
): boolean {
  const cardId = typeof event.cardId === 'string' && event.cardId.length > 0 ? event.cardId : undefined
  if (!cardId) return false
  const instanceId = typeof event.instanceId === 'string' && event.instanceId.length > 0
    ? event.instanceId
    : undefined
  if (event.kind === 'move' || event.kind === 'create' || event.kind === 'temporary') {
    if (!event.destination) return false
    return eventZoneIsPublic(game, event.destination, seatPlayerId, instanceId, cardId)
  }
  if (event.kind === 'destroy') {
    if (!event.source) return false
    return eventZoneIsPublic(game, event.source, seatPlayerId, instanceId, cardId)
  }
  if (event.kind === 'reveal') {
    if (!event.zone) return false
    return eventZoneIsPublic(game, event.zone, seatPlayerId, instanceId, cardId)
  }
  return false
}

function projectPublicEvent(
  game: GameState,
  event: AnyRecord,
  index: number,
  seatPlayerId: string | undefined,
): BoardCardEvent | null {
  if (!event || typeof event !== 'object' || !CARD_MOVE_KINDS.has(event.kind)) return null
  const item: BoardCardEvent = {
    seq: index + 1,
    kind: event.kind,
    reason: CARD_MOVE_REASONS.has(event.reason) ? event.reason : 'effect',
  }
  if (eventCardIsPublic(game, event, seatPlayerId)) {
    if (typeof event.cardId === 'string') item.cardId = event.cardId
  } else {
    item.hidden = true
  }
  const source = projectEventZone(event.source)
  if (source) item.source = source
  const destination = projectEventZone(event.destination)
  if (destination) item.destination = destination
  const zone = projectEventZone(event.zone)
  if (zone) item.zone = zone
  return item
}

function projectFeedback(feedback: AnyRecord | undefined, game: GameState): BoardFeedbackEvent[] {
  const result: BoardFeedbackEvent[] = []
  const players = new Set((Array.isArray(game.players) ? game.players : []).map((player) => player.id))
  const health = feedback && Array.isArray(feedback.health) ? feedback.health : []
  for (const raw of health) {
    if (!raw || typeof raw !== 'object') continue
    if (raw.kind !== 'damage' && raw.kind !== 'healing') continue
    if (typeof raw.targetId !== 'string' || raw.targetId.length === 0 || raw.targetId.length > 120) continue
    const amount = finitePositiveAmount(raw.amount)
    if (amount <= 0) continue
    result.push({ kind: raw.kind, targetId: raw.targetId, amount })
  }
  const charge = feedback && Array.isArray(feedback.charge) ? feedback.charge : []
  for (const raw of charge) {
    if (!raw || typeof raw !== 'object' || typeof raw.playerId !== 'string') continue
    if (!players.has(raw.playerId)) continue
    const amount = finitePositiveAmount(raw.amount)
    if (amount <= 0) continue
    result.push({ kind: 'charge', playerId: raw.playerId, amount })
  }
  return result
}

export function projectLocalCardEvents(
  game: GameState,
  events: readonly AnyRecord[],
  options: {
    seq: number
    seatIndex: number
    actorSeat?: number
    feedback?: AnyRecord
  },
): BoardCardEventBatch | undefined {
  if (!Number.isInteger(options.seq) || options.seq <= 0) return undefined
  const seatPlayerId = Array.isArray(game.players) && game.players[options.seatIndex]
    ? game.players[options.seatIndex]!.id
    : undefined
  const projected: BoardCardEvent[] = []
  let eventSeq = 0
  for (const raw of events) {
    const event = projectPublicEvent(game, raw, eventSeq, seatPlayerId)
    if (!event) continue
    eventSeq += 1
    projected.push(event)
  }
  const batch: BoardCardEventBatch = {
    seq: options.seq,
    events: projected,
    feedback: projectFeedback(options.feedback, game),
  }
  if (Number.isInteger(options.actorSeat)) batch.actorSeat = options.actorSeat
  return batch
}
