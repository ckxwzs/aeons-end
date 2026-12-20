import type { BreachState, CardDef, PlayerState } from '../types'
import { canPrepOnBreach, isPresentBreach } from './breaches'
import { getPrepSpellLimit } from './player-state'

/** Whether a card is a dual-breach spell that must occupy two adjacent Breaches. */
export function isDualBreachCard(card: Pick<CardDef, 'dualBreach'> | undefined | null): boolean {
  return card?.dualBreach === true
}

export function areAdjacentBreaches(a: number, b: number): boolean {
  return Math.abs(a - b) === 1
}

/** Keep the parallel partner-Breach slots aligned with prepSpells. */
export function ensureDualBreachCollections(breach: BreachState): Array<number | null> {
  const partners = breach.prepSpellPartnerBreach ?? (breach.prepSpellPartnerBreach = [])
  while (partners.length < breach.prepSpells.length) partners.push(null)
  if (partners.length > breach.prepSpells.length) partners.splice(breach.prepSpells.length)
  return partners
}

/** The partner-Breach index for a dual-breach slot, if the spell occupies one. */
export function getDualBreachPartnerIndex(breach: BreachState, spellIndex: number): number | undefined {
  const partner = breach.prepSpellPartnerBreach?.[spellIndex]
  return typeof partner === 'number' ? partner : undefined
}

/**
 * Resolve a dual-breach spell's active reservation on a Breach that only holds
 * the partner half of the occupation.
 */
export function getActiveDualBreachReservation(
  player: PlayerState,
  breach: BreachState,
): NonNullable<BreachState['dualBreachReservation']> | undefined {
  const reservation = breach.dualBreachReservation
  if (!reservation) return undefined
  const primary = player.breaches.find(candidate => candidate.index === reservation.primaryBreachIndex)
  if (!primary) return undefined
  let spellIndex = reservation.primarySpellIndex
  if (reservation.instanceId) {
    const byInstance = primary.preppedSpellInstanceIds?.indexOf(reservation.instanceId) ?? -1
    if (byInstance >= 0) spellIndex = byInstance
  }
  if (primary.prepSpells[spellIndex] !== reservation.cardId) return undefined
  return { ...reservation, primarySpellIndex: spellIndex }
}

/** Slots consumed on a Breach, including a partner reservation held for another Breach. */
export function getBreachPreppedSlotCount(player: PlayerState, breach: BreachState): number {
  return breach.prepSpells.length + (getActiveDualBreachReservation(player, breach) ? 1 : 0)
}

/** Whether any dual-breach spell currently occupies this Breach. */
export function isBreachOccupiedByDualBreach(player: PlayerState, breach: BreachState): boolean {
  if (getActiveDualBreachReservation(player, breach)) return true
  if ((breach.prepSpellPartnerBreach ?? []).some(partner => partner !== null && partner !== undefined)) return true
  return player.breaches.some(other => other.index !== breach.index &&
    (other.prepSpellPartnerBreach ?? []).some(partner => partner === breach.index))
}

/**
 * Whether `card` may be prepared at `breach` under the standard preparation
 * rules. Dual-breach spells use the smaller adjacent Breach as the primary
 * Breach and occupy `breach.index + 1` as their partner; both Breaches must be
 * eligible and free of another dual-breach spell.
 */
export function canPrepSpellAt(
  player: PlayerState,
  card: CardDef,
  breach: BreachState,
  openedOnly = false,
): boolean {
  if (!card || card.type !== 'spell' || !isPresentBreach(breach)) return false
  const allowClosed = card.prepToClosedBreach === true
  const isEligible = (candidate: BreachState) =>
    openedOnly ? candidate.opened === true : canPrepOnBreach(candidate, allowClosed)
  if (!isEligible(breach)) return false
  if (!isDualBreachCard(card)) {
    return getBreachPreppedSlotCount(player, breach) < getPrepSpellLimit(player, breach.index)
  }
  if (isBreachOccupiedByDualBreach(player, breach)) return false
  const partner = player.breaches.find(candidate => candidate.index === breach.index + 1)
  if (!partner || !isPresentBreach(partner) || !isEligible(partner)) return false
  if (isBreachOccupiedByDualBreach(player, partner)) return false
  return breach.prepSpells.length < getPrepSpellLimit(player, breach.index) &&
    partner.prepSpells.length < getPrepSpellLimit(player, partner.index)
}

/** Adjacent [primary, partner] Breach pairs that can receive a dual-breach spell. */
export function getDualBreachPrepPairs(
  player: PlayerState,
  card: CardDef,
  openedOnly = false,
): Array<[number, number]> {
  if (!isDualBreachCard(card)) return []
  return player.breaches
    .filter(breach => canPrepSpellAt(player, card, breach, openedOnly))
    .map(breach => [breach.index, breach.index + 1] as [number, number])
}

/** The partner Breach for a prepped slot, when it is present. */
export function getDualBreachPartnerBreach(
  player: PlayerState,
  breach: BreachState,
  spellIndex: number,
): BreachState | undefined {
  const partnerIndex = getDualBreachPartnerIndex(breach, spellIndex)
  if (partnerIndex === undefined) return undefined
  const partner = player.breaches.find(candidate => candidate.index === partnerIndex)
  return partner && isPresentBreach(partner) ? partner : undefined
}

/**
 * Record the partner side of a dual-breach occupation. Call after the card is
 * already stored on the primary Breach (for example by prepSpell or a Mage
 * ability that prepares a newly gained spell directly).
 */
export function attachDualBreachPartner(
  player: PlayerState,
  primaryBreach: BreachState,
  spellIndex: number,
  partnerBreachIndex: number,
  instanceId?: string,
): boolean {
  const cardId = primaryBreach.prepSpells[spellIndex]
  if (!cardId || partnerBreachIndex !== primaryBreach.index + 1) return false
  const partner = player.breaches.find(candidate => candidate.index === partnerBreachIndex)
  if (!partner || !isPresentBreach(partner)) return false
  ensureDualBreachCollections(primaryBreach)
  primaryBreach.prepSpellPartnerBreach![spellIndex] = partnerBreachIndex
  const resolvedInstanceId = instanceId ?? primaryBreach.preppedSpellInstanceIds?.[spellIndex]
  partner.dualBreachReservation = {
    cardId,
    ...(resolvedInstanceId ? { instanceId: resolvedInstanceId } : {}),
    primaryBreachIndex: primaryBreach.index,
    primarySpellIndex: spellIndex,
  }
  return true
}

/**
 * Clean up partner links after the card at `removedIndex` leaves a Breach's
 * prepSpells (cast, discard, destroy, or Breach destruction).
 */
export function handleDualBreachSlotRemoved(
  player: PlayerState,
  breach: BreachState,
  removedIndex: number,
): void {
  const partners = breach.prepSpellPartnerBreach
  if (partners && removedIndex >= 0 && removedIndex < partners.length) {
    partners.splice(removedIndex, 1)
  }
  for (const other of player.breaches) {
    const reservation = other.dualBreachReservation
    if (!reservation || reservation.primaryBreachIndex !== breach.index) continue
    if (reservation.primarySpellIndex === removedIndex) {
      other.dualBreachReservation = undefined
    } else if (reservation.primarySpellIndex > removedIndex) {
      reservation.primarySpellIndex -= 1
    }
  }
}

/** If a Breach holds only a reservation, find the spell on the primary Breach. */
export function getDualBreachPrimarySpellForReservation(
  player: PlayerState,
  breach: BreachState,
): { breach: BreachState; spellIndex: number; instanceId?: string } | undefined {
  const reservation = getActiveDualBreachReservation(player, breach)
  if (!reservation) return undefined
  const primary = player.breaches.find(candidate => candidate.index === reservation.primaryBreachIndex)
  if (!primary) return undefined
  return {
    breach: primary,
    spellIndex: reservation.primarySpellIndex,
    ...(reservation.instanceId ? { instanceId: reservation.instanceId } : {}),
  }
}
