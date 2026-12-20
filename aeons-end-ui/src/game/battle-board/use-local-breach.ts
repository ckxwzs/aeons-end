import { computed } from 'vue'
import {
  getBreachActionCosts,
  getBreachAttachedRelicZone,
  getBreachCardInstanceZone,
  getCastableSpells,
  getSpellBreachTargets,
  getSpellDamagePreviewRange,
} from '@engine/engine'
import { getCard } from '@engine/data'
import type { BreachState, PreppedSpellChoice } from '@engine/types'
import { useGame } from '../useGame'
import { prepHelpEn, prepHelpZh, type PrepHelpKey } from '../../i18n/messages/prep-help'
import { displayCardName } from '../../i18n/display'
import { useI18n } from '../../i18n'
import {
  consumeLocalSpellDragClick,
  localDraggedConjuredCard,
  localDraggedSpellId,
  localSpellDragging,
} from './local-spell-drag'

export interface BreachActionCosts {
  focus: number
  open: number
}

export interface DualPrepInfo {
  primaryIndex: number
  partnerIndex: number
  role: 'primary' | 'partner'
  pairs: string[]
}

export interface PendingDamageCast {
  cardId: string
  spellIndex: number
}

export interface BreachDisplayBindings {
  canPrep: (breach: BreachState, cardId?: string) => boolean
  dualPrepInfo: (breach: BreachState) => DualPrepInfo | null
  conjureBreachChoice: (breach: BreachState) => unknown | null
  isCastableBreach: (breach: BreachState) => boolean
  isMustCastBreach: (breach: BreachState) => boolean
  isMandatoryPreppedEffect: (breach: BreachState, spellIndex?: number) => boolean
  preppedSpellCastChoice: (breach: BreachState, spellIndex?: number) => PreppedSpellChoice | null
  isRepeatCastConfirmation: (breach: BreachState, spellIndex?: number) => boolean
  pendingPreppedSpellChoice: (breach: BreachState, spellIndex?: number) => PreppedSpellChoice | null
  pendingCastSpell: (breach: BreachState, spellIndex: number) => boolean
  isPreppedSpellAction: (breach: BreachState, spellIndex: number) => boolean
  isRepeatablePreppedSpell: (breach: BreachState, spellIndex: number) => boolean
  preppedPassiveBadge: (breach: BreachState, spellIndex?: number) => string | null
  preppedPassiveTooltip: (breach: BreachState, spellIndex?: number) => string | null
  isAwaitingDividedDamageConfirmation: (breach: BreachState, spellIndex: number) => boolean
  dividedDamageConfirmationSpell: (breach: BreachState) => PendingDamageCast | null
  displayedSpellStackIndex: (breach: BreachState, spellIndex: number) => number
  isDecisionBreachTarget: (breach: BreachState) => boolean
  effectFocusChoice: (breach: BreachState) => unknown | null
  breachCosts: (breach: BreachState) => BreachActionCosts
  isFaceDownPreppedSpell: (breach: BreachState, spellIndex: number) => boolean
  isPendingConjureBreachArrival: (breach: BreachState, spellIndex: number) => boolean
  isPendingPreppedSpellSelected: (choice: PreppedSpellChoice) => boolean
  spellDamagePreviewLabel: (breach: BreachState, spellIndex?: number) => string | null
  isEndTurnActionTarget: (targetId: string) => boolean
}

export function useLocalBreach(seatIndex: () => number) {
  const {
    state, canActMain, canCast, isCurrentSelected,
    focusBreach, openBreach, castSpell, activatePreppedSpellAction, preppedCardActions,
    isPendingPreppedSpellSelected, togglePendingPreppedSpell, resolveDecision, showPreppedPassiveHint,
  } = useGame()
  const { locale } = useI18n()

  function prepMessage(key: PrepHelpKey, params: Record<string, string | number> = {}): string {
    const message = (locale.value === 'zh' ? prepHelpZh : prepHelpEn)[key]
    return typeof message === 'function' ? message(params) : message
  }

  const player = computed(() => {
    const game = state.game
    if (!game) return null
    return game.players[seatIndex()]
      ?? game.players.find(candidate => candidate.id === state.selectedPlayer)
      ?? null
  })
  const playerId = computed(() => player.value?.id ?? '')
  const isMain = computed(() => state.phase === 'main')
  const isCasting = computed(() => state.phase === 'casting')
  const draggingSpell = localSpellDragging
  const draggedSpellId = localDraggedSpellId
  const draggedConjuredCard = localDraggedConjuredCard

  const cardInstanceIdsByBreach = computed(() => {
    const game = state.game
    const owner = player.value
    if (!game || !owner) return {}
    return Object.fromEntries(owner.breaches.map(breach => [breach.index, {
      spells: getBreachCardInstanceZone(game, owner.id, breach.index).instanceIds,
      attachedRelic: getBreachAttachedRelicZone(game, owner.id, breach.index)?.instanceIds[0],
    }]))
  })

  function breachAt(index: number): BreachState | null {
    const owner = player.value
    if (!owner) return null
    return owner.breaches.find(breach => breach.index === index)
      ?? owner.breaches[index - 1]
      ?? null
  }

  const isEndTurnActionTarget = (targetId: string) =>
    state.endTurnActionHint?.targetId === targetId

  function conjureBreachChoice(breach: BreachState) {
    const decision = state.game?.pendingDecision
    if (!decision || decision.kind !== 'select_conjure_breach') return null
    return decision.candidates.find(choice =>
      choice.playerId === player.value?.id && choice.breachIndex === breach.index) ?? null
  }

  function isDualBreachCardId(cardId: string): boolean {
    return getCard(cardId).dualBreach === true
  }

  function spellPrepTargetIndex(breach: BreachState, cardId = draggedSpellId.value ?? ''): number | null {
    const game = state.game
    if (!game || !player.value || !cardId || !canActMain.value) return null
    const targets = getSpellBreachTargets(game, player.value.id, cardId)
    if (targets.includes(breach.index)) return breach.index
    if (isDualBreachCardId(cardId) && targets.includes(breach.index - 1)) return breach.index - 1
    return null
  }

  const canPrep = (breach: BreachState, cardId = draggedSpellId.value ?? '') =>
    spellPrepTargetIndex(breach, cardId) !== null

  function dualPrepInfo(breach: BreachState): DualPrepInfo | null {
    const cardId = draggedSpellId.value ?? ''
    const game = state.game
    if (!draggingSpell.value || !game || !player.value || !cardId || !canActMain.value ||
      !isDualBreachCardId(cardId)) return null
    const targets = getSpellBreachTargets(game, player.value.id, cardId)
    if (targets.length === 0) return null
    const pairs = targets
      .filter(primary => primary === breach.index || primary + 1 === breach.index)
      .map(primary => `${primary}-${primary + 1}`)
    if (pairs.length === 0) return null
    const primaryIndex = targets.includes(breach.index) ? breach.index : breach.index - 1
    return {
      primaryIndex,
      partnerIndex: primaryIndex + 1,
      role: primaryIndex === breach.index ? 'primary' : 'partner',
      pairs,
    }
  }

  const isMustCastBreach = (breach: BreachState) => {
    const game = state.game
    const owner = player.value
    if (!canCast.value || !game || game.pendingDecision || !owner) return false
    if (breach.prepSpells.length === 0 && !breach.dualBreachReservation) return false
    return getCastableSpells(game, owner.id).some(spell => {
      if (!spell.mustCast) return false
      if (spell.breachIndex === breach.index) return true
      const primary = owner.breaches.find(candidate => candidate.index === spell.breachIndex)
      return primary?.prepSpellPartnerBreach?.[spell.spellIndex] === breach.index
    })
  }

  const isCastableBreach = (breach: BreachState) =>
    canCast.value && !state.game?.pendingDecision && breach.prepSpells.length > 0

  const isMandatoryPreppedEffect = (breach: BreachState, spellIndex = 0) => {
    const decision = state.game?.pendingDecision
    return decision?.kind === 'confirm_prepped_effect'
      && decision.cardId === breach.prepSpells[spellIndex]
      && decision.breachIndex === breach.index
      && decision.spellIndex === spellIndex
  }

  const preppedSpellCastChoice = (breach: BreachState, spellIndex = 0): PreppedSpellChoice | null => {
    const decision = state.game?.pendingDecision
    if (decision?.kind !== 'select_prepped_spell' || !breach.prepSpells[spellIndex] || !player.value) return null
    return decision.candidates.find(choice =>
      choice.playerId === player.value!.id &&
      choice.breachIndex === breach.index &&
      choice.spellIndex === spellIndex &&
      choice.cardId === breach.prepSpells[spellIndex],
    ) ?? null
  }

  const isRepeatCastConfirmation = (breach: BreachState, spellIndex = 0) => {
    const decision = state.game?.pendingDecision
    return decision?.kind === 'select_prepped_spell' && decision.repeat === true
      && !!preppedSpellCastChoice(breach, spellIndex)
  }

  const pendingPreppedSpellChoice = (breach: BreachState, spellIndex = 0): PreppedSpellChoice | null => {
    const decision = state.game?.pendingDecision
    if (decision?.kind !== 'select_prepped_spells' || !breach.prepSpells[spellIndex] || !player.value) return null
    return decision.candidates.find(choice =>
      choice.playerId === player.value!.id &&
      choice.breachIndex === breach.index &&
      choice.spellIndex === spellIndex &&
      choice.cardId === breach.prepSpells[spellIndex],
    ) ?? null
  }

  const pendingCastSpell = (breach: BreachState, spellIndex = 0) => {
    const pending = state.game?.pendingEffect?.pendingSpellCast
    if (!pending || !state.game?.pendingDecision || !breach.prepSpells[spellIndex] || !player.value) return false
    return pending.playerId === player.value.id
      && pending.breachIndex === breach.index
      && pending.spellIndex === spellIndex
      && pending.cardId === breach.prepSpells[spellIndex]
  }

  function isAwaitingDividedDamageConfirmation(breach: BreachState, spellIndex: number): boolean {
    const decision = state.game?.pendingDecision
    const pending = state.game?.pendingEffect?.pendingSpellCast
    return decision?.kind === 'allocate_divided_damage'
      && !!pending
      && !!player.value
      && pending.playerId === player.value.id
      && pending.breachIndex === breach.index
      && pending.spellIndex === spellIndex
      && pending.cardId === breach.prepSpells[spellIndex]
  }

  function dividedDamageConfirmationSpell(breach: BreachState): PendingDamageCast | null {
    const decision = state.game?.pendingDecision
    const pending = state.game?.pendingEffect?.pendingSpellCast
    if (decision?.kind !== 'allocate_divided_damage' || !pending || !player.value) return null
    if (pending.playerId !== player.value.id || pending.breachIndex !== breach.index) return null
    if (!pending.discard) return null
    return pending
  }

  function displayedSpellStackIndex(breach: BreachState, spellIndex: number): number {
    const pending = dividedDamageConfirmationSpell(breach)
    return pending && spellIndex >= pending.spellIndex ? spellIndex + 1 : spellIndex
  }

  const spellDamagePreview = (breach: BreachState, spellIndex = 0) => {
    const game = state.game
    const owner = player.value
    if (!game || !owner || !breach.prepSpells[spellIndex]) return null

    const pending = game.pendingEffect?.pendingSpellCast
    if (pendingCastSpell(breach, spellIndex) && pending) {
      const casterId = game.pendingEffect?.effectPlayerId ?? pending.playerId
      return getSpellDamagePreviewRange(game, casterId, owner.id, breach.index, spellIndex)
    }

    const castChoice = preppedSpellCastChoice(breach, spellIndex)
    const pendingChoice = pendingPreppedSpellChoice(breach, spellIndex)
    const decision = game.pendingDecision
    const awaitingEffect = game.pendingEffect?.awaiting
    const isCastingSelection = awaitingEffect?.kind === 'cast_prepped_spell'
      || awaitingEffect?.kind === 'cast_any_number_prepped_spells'
    if (isCastingSelection && ((castChoice && decision?.kind === 'select_prepped_spell')
      || (pendingChoice && decision?.kind === 'select_prepped_spells'))) {
      const choice = castChoice ?? pendingChoice!
      const casterId = game.pendingEffect?.effectPlayerId
        ?? game.pendingEffect?.sourcePlayerId
        ?? choice.playerId
      return getSpellDamagePreviewRange(game, casterId, owner.id, breach.index, spellIndex)
    }

    if (!isCasting.value || !canCast.value || game.pendingDecision) return null
    return getSpellDamagePreviewRange(game, owner.id, owner.id, breach.index, spellIndex)
  }

  const spellDamagePreviewLabel = (breach: BreachState, spellIndex = 0) => {
    const preview = spellDamagePreview(breach, spellIndex)
    if (!preview) return null
    return preview.min === preview.max ? `${preview.min}` : `${preview.min}/${preview.max}`
  }

  const isFaceDownPreppedSpell = (breach: BreachState, spellIndex: number) =>
    breach.preppedSpellFaceDown?.[spellIndex] === true

  const isPendingConjureBreachArrival = (breach: BreachState, spellIndex: number) => {
    const pending = state.pendingConjureBreachArrival
    const ids = cardInstanceIdsByBreach.value[breach.index]?.spells[spellIndex]
    return !!player.value && pending?.playerId === player.value.id && pending.breachIndex === breach.index &&
      ids === pending.instanceId
  }

  function breachCosts(breach: BreachState): BreachActionCosts {
    if (!state.game || !player.value) return { focus: 0, open: 0 }
    return getBreachActionCosts(state.game, player.value.id, breach.index) ?? { focus: 0, open: 0 }
  }

  function isPreppedSpellAction(breach: BreachState, spellIndex: number): boolean {
    return preppedCardActions.value.some(action =>
      action.kind === 'activate_effect'
        && action.breachIndex === breach.index
        && action.spellIndex === spellIndex)
  }

  function passivePreppedDamageBlocks(cardId: string) {
    return (getCard(cardId).effects ?? []).filter(block =>
      block.trigger.kind === 'while_prepped' && block.trigger.phase === 'on_suffer_damage')
  }

  function passivePreppedChargeAmount(cardId: string): number {
    const blocks = passivePreppedDamageBlocks(cardId)
    if (blocks.length === 0) return 0
    let total = 0
    for (const block of blocks) {
      for (const effect of block.effects) {
        if (effect.kind !== 'gain_charge') return 0
        total += Math.max(0, effect.amount)
      }
    }
    return total
  }

  function hasPreppedPassiveTrigger(breach: BreachState, spellIndex = 0): boolean {
    const cardId = breach.prepSpells[spellIndex]
    return !!cardId && passivePreppedDamageBlocks(cardId).length > 0
  }

  function preppedPassiveBadge(breach: BreachState, spellIndex = 0): string | null {
    const cardId = breach.prepSpells[spellIndex]
    if (!cardId || passivePreppedDamageBlocks(cardId).length === 0) return null
    const amount = passivePreppedChargeAmount(cardId)
    return amount > 0
      ? prepMessage('prepHelp.passive.chargeBadge', { amount })
      : prepMessage('prepHelp.passive.damageBadge')
  }

  function preppedPassiveTooltip(breach: BreachState, spellIndex = 0): string | null {
    const cardId = breach.prepSpells[spellIndex]
    if (!cardId || passivePreppedDamageBlocks(cardId).length === 0) return null
    return prepMessage('prepHelp.passive.tooltip', { card: displayCardName(cardId) })
  }

  function isRepeatablePreppedSpell(breach: BreachState, spellIndex: number): boolean {
    if (!isMain.value || !isCurrentSelected.value) return false
    const cardId = breach.prepSpells[spellIndex]
    if (!cardId) return false
    return (getCard(cardId).effects ?? []).some(block =>
      block.trigger.kind === 'while_prepped'
        && block.trigger.phase === 'main_phase'
        && block.manualActivation === true
        && block.oncePerTurn !== true)
  }

  function isDecisionBreachTarget(breach: BreachState): boolean {
    const decision = state.game?.pendingDecision
    return (decision?.kind === 'select_breach' || decision?.kind === 'select_exhaust_breach')
      && decision.candidates.some(choice =>
        choice.playerId === player.value?.id && choice.breachIndex === breach.index)
  }

  function effectFocusChoice(breach: BreachState) {
    const decision = state.game?.pendingDecision
    if (decision?.kind !== 'select_breach' || decision.action === 'attach' ||
      breach.opened || breach.focusCount >= breach.focusToOpen) return null
    return decision.candidates.find(choice =>
      choice.playerId === player.value?.id && choice.breachIndex === breach.index) ?? null
  }

  function clickBreach(breach: BreachState) {
    if (breach.present === false) return
    if (consumeLocalSpellDragClick()) return
    const breachDecision = state.game?.pendingDecision
    if (breachDecision?.kind === 'select_breach') {
      const choice = breachDecision.candidates.find(candidate =>
        candidate.playerId === player.value?.id && candidate.breachIndex === breach.index)
      if (choice) resolveDecision({ kind: 'select_breach', choice })
      return
    }
    if (breachDecision?.kind === 'select_exhaust_breach') {
      const choice = breachDecision.candidates.find(candidate =>
        candidate.playerId === player.value?.id && candidate.breachIndex === breach.index)
      if (choice) resolveDecision({ kind: 'select_exhaust_breach', choice })
      return
    }
    if (isMandatoryPreppedEffect(breach)) return
    if (state.game?.pendingDecision) return
    if (isCastableBreach(breach)) castSpell(breach.index)
  }

  function clickFocusButton(breach: BreachState) {
    if (breach.present === false || breach.opened) return
    const choice = effectFocusChoice(breach)
    if (choice) {
      resolveDecision({ kind: 'select_breach', choice } as never)
      return
    }
    if (state.game?.pendingDecision || !canActMain.value) return
    focusBreach(breach.index)
  }

  function confirmMandatoryPreppedEffect(breach: BreachState) {
    if (breach.present === false) return
    if (!isMandatoryPreppedEffect(breach)) return
    resolveDecision({ kind: 'confirm_prepped_effect', accepted: true })
  }

  function clickSpellFrame(breach: BreachState, spellIndex: number) {
    if (breach.present === false) return
    if (consumeLocalSpellDragClick()) return
    if (isAwaitingDividedDamageConfirmation(breach, spellIndex)) {
      resolveDecision({ kind: 'allocate_divided_damage', action: 'confirm' })
      return
    }
    const pendingChoice = pendingPreppedSpellChoice(breach, spellIndex)
    if (pendingChoice) {
      togglePendingPreppedSpell(pendingChoice)
      return
    }
    const castChoice = preppedSpellCastChoice(breach, spellIndex)
    if (castChoice) {
      resolveDecision({ kind: 'select_prepped_spell', choice: castChoice })
      return
    }
    if (isMandatoryPreppedEffect(breach, spellIndex)) {
      confirmMandatoryPreppedEffect(breach)
      return
    }
    if (isRepeatablePreppedSpell(breach, spellIndex) && !isPreppedSpellAction(breach, spellIndex)) return
    if (isPreppedSpellAction(breach, spellIndex)) {
      activatePreppedSpellAction(breach.index, spellIndex)
      return
    }
    if (isCastableBreach(breach)) {
      castSpell(breach.index, spellIndex)
      return
    }
    if (!state.game?.pendingDecision && hasPreppedPassiveTrigger(breach, spellIndex)) {
      const cardId = breach.prepSpells[spellIndex]
      if (cardId) showPreppedPassiveHint(cardId, breach.index, spellIndex)
    }
  }

  function confirmDividedDamageAllocation() {
    resolveDecision({ kind: 'allocate_divided_damage', action: 'confirm' })
  }

  const bindings: BreachDisplayBindings = {
    canPrep,
    dualPrepInfo,
    conjureBreachChoice,
    isCastableBreach,
    isMustCastBreach,
    isMandatoryPreppedEffect,
    preppedSpellCastChoice,
    isRepeatCastConfirmation,
    pendingPreppedSpellChoice,
    pendingCastSpell,
    isPreppedSpellAction,
    isRepeatablePreppedSpell,
    preppedPassiveBadge,
    preppedPassiveTooltip,
    isAwaitingDividedDamageConfirmation,
    dividedDamageConfirmationSpell,
    displayedSpellStackIndex,
    isDecisionBreachTarget,
    effectFocusChoice,
    breachCosts,
    isFaceDownPreppedSpell,
    isPendingConjureBreachArrival,
    isPendingPreppedSpellSelected,
    spellDamagePreviewLabel,
    isEndTurnActionTarget,
  }

  return {
    state,
    player,
    playerId,
    isMain,
    isCasting,
    canActMain,
    canCast,
    draggingSpell,
    draggedSpellId,
    draggedConjuredCard,
    cardInstanceIdsByBreach,
    breachAt,
    bindings,
    clickBreach,
    clickFocusButton,
    clickSpellFrame,
    confirmDividedDamageAllocation,
    openBreach,
  }
}
