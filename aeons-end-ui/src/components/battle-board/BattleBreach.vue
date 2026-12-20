<script setup lang="ts">
import { computed, inject, onMounted, ref, watchEffect } from 'vue'
import type { BreachState, Direction } from '@engine/types'
import { useI18n } from '../../i18n'
import { breachPresentation } from '../../breach-images'
import BreachArtwork from '../BreachArtwork.vue'
import LocalBreachCard from './LocalBreachCard.vue'
import { BATTLE_BOARD_ADAPTER_KEY } from '../../game/battle-board/adapter'
import { useLocalBreach } from '../../game/battle-board/use-local-breach'
import { ensureLocalSpellDragTracker } from '../../game/battle-board/local-spell-drag'
import BreachActionButtons from './BreachActionButtons.vue'
import BreachSpellSlot from './BreachSpellSlot.vue'
import {
  useBoardText,
  type BoardActionEntry,
  type BoardBreach,
  type BoardZoomTarget,
  type BreachActionGroup,
} from './types'

const props = defineProps<{
  breach: BoardBreach
  breachIndex: number
  breachNumber: number
  seatIndex: number
  preppedEntries: Record<string, BoardActionEntry[]>
  actionGroup: BreachActionGroup
  disabled: boolean
}>()

const emit = defineEmits<{
  (event: 'act', entry: BoardActionEntry): void
  (event: 'zoom', target: BoardZoomTarget): void
}>()

const { t } = useI18n()
const bt = useBoardText()
const board = inject(BATTLE_BOARD_ADAPTER_KEY, null)
const isLocal = computed(() => board?.mode === 'local')
const local = useLocalBreach(() => props.seatIndex)
const {
  playerId: localPlayerId,
  cardInstanceIdsByBreach: localCardInstanceIdsByBreach,
  canActMain: localCanActMain,
  draggingSpell: localDraggingSpell,
  draggedSpellId: localDraggedSpellId,
  draggedConjuredCard: localDraggedConjuredCard,
  state: localState,
  bindings: localBindings,
  breachAt: localBreachAt,
} = local
const localBreach = computed(() => localBreachAt(props.breachNumber))
const localHasPendingDecision = computed(() => !!localState.game?.pendingDecision)
const localRoot = ref<HTMLElement | null>(null)
const outerBreachEl = ref<HTMLElement | null>(null)
const localSuppressed = ref(false)

const localDualPrepInfo = computed(() =>
  localBreach.value ? localBindings.dualPrepInfo(localBreach.value) : null)
const localDualReservation = computed(() => localBreach.value?.dualBreachReservation ?? null)
const localDualOccupation = computed(() => {
  const breach = localBreach.value
  if (!breach) return null
  const primary = breach.prepSpells.some((_, spellIndex) => {
    const partner = breach.prepSpellPartnerBreach?.[spellIndex]
    return typeof partner === 'number'
  })
  const partner = localDualReservation.value !== null
  if (primary && partner) return 'both'
  if (primary) return 'primary'
  if (partner) return 'partner'
  return null
})
const localDualPrepRole = computed(() => localDualPrepInfo.value?.role)
const localDualPrepPair = computed(() => {
  const info = localDualPrepInfo.value
  return info ? `${info.primaryIndex}-${info.partnerIndex}` : undefined
})
const localDualPrepPairs = computed(() => localDualPrepInfo.value?.pairs.join(','))
const localMustCast = computed(() =>
  !!localBreach.value && localBindings.isMustCastBreach(localBreach.value))
const localClasses = computed(() => {
  const breach = localBreach.value
  if (!breach) return {}
  return {
    absent: breach.present === false,
    open: breach.opened,
    castable: localBindings.isCastableBreach(breach),
    'must-cast': localMustCast.value,
    'drag-target': localDraggingSpell.value && (localDraggedConjuredCard.value
      ? !!localBindings.conjureBreachChoice(breach)
      : localBindings.canPrep(breach)),
    'mandatory-prepped-effect': localBindings.isMandatoryPreppedEffect(breach),
    'dual-prep-target': !!localDualPrepInfo.value,
    'dual-prep-primary': localDualPrepRole.value === 'primary',
    'dual-prep-partner': localDualPrepRole.value === 'partner',
    'dual-breach-primary': localDualOccupation.value === 'primary' || localDualOccupation.value === 'both',
    'dual-breach-partner': localDualOccupation.value === 'partner' || localDualOccupation.value === 'both',
    'dual-must-cast': !!localDualOccupation.value && localMustCast.value,
  }
})
const localAttrs = computed(() => {
  const breach = localBreach.value
  if (!breach) return {}
  return {
    'aria-hidden': breach.present === false ? 'true' : undefined,
    'data-breach-index': String(breach.index),
    'data-battle-breach': String(breach.index),
    'data-dual-prep-role': localDualPrepRole.value,
    'data-dual-prep-pair': localDualPrepPair.value,
    'data-dual-prep-pairs': localDualPrepPairs.value,
    'data-dual-occupation': localDualOccupation.value ?? undefined,
    'data-dual-must-cast': localMustCast.value ? 'true' : undefined,
  }
})
const LOCAL_CLASS_KEYS = [
  'absent', 'open', 'castable', 'must-cast', 'drag-target', 'mandatory-prepped-effect',
  'dual-prep-target', 'dual-prep-primary', 'dual-prep-partner',
  'dual-breach-primary', 'dual-breach-partner', 'dual-must-cast',
]

watchEffect(() => {
  const outer = outerBreachEl.value
  if (!outer) return
  const classes = localClasses.value as Record<string, boolean>
  for (const key of LOCAL_CLASS_KEYS) outer.classList.toggle(key, !!classes[key])
  const attrs = localAttrs.value as Record<string, string | undefined>
  for (const key of [
    'aria-hidden', 'data-breach-index', 'data-battle-breach', 'data-dual-prep-role',
    'data-dual-prep-pair', 'data-dual-prep-pairs', 'data-dual-occupation', 'data-dual-must-cast',
  ]) {
    const value = attrs[key]
    if (value === undefined) outer.removeAttribute(key)
    else outer.setAttribute(key, value)
  }
})

onMounted(() => {
  if (!isLocal.value) return
  ensureLocalSpellDragTracker()
  const parent = localRoot.value?.parentElement
  if (parent && parent.classList.contains('breach')) {
    outerBreachEl.value = parent
    localSuppressed.value = true
  }
})

function onLocalClickBreach(event: BreachState) {
  if (props.disabled) return
  local.clickBreach(event)
}

function onLocalClickFocus(event: BreachState) {
  if (props.disabled) return
  local.clickFocusButton(event)
}

function onLocalOpenBreq(breachIndex: number) {
  if (props.disabled) return
  void local.openBreach(breachIndex)
}

function onLocalClickSpell(breach: BreachState, spellIndex: number) {
  if (props.disabled) return
  local.clickSpellFrame(breach, spellIndex)
}

function onLocalConfirmDividedDamage() {
  if (props.disabled) return
  local.confirmDividedDamageAllocation()
}

const DIRECTION_SET = new Set<Direction>(['north', 'east', 'south', 'west'])

const artworkBreach = computed(() => {
  const direction = DIRECTION_SET.has(props.breach.focusDirection as Direction)
    ? props.breach.focusDirection as Direction
    : 'north'
  const faceDown = props.breach.preppedSpells.map((cardId) => cardId === 'unknown')
  return {
    index: typeof props.breach.index === 'number' ? props.breach.index : props.breachIndex + 1,
    present: props.breach.present !== false,
    opened: props.breach.status === 'open',
    prepSpells: props.breach.preppedSpells,
    preppedThisTurn: [],
    preppedSpellFaceDown: faceDown,
    prepSpellPartnerBreach: props.breach.preppedSpellPartnerBreaches ?? [],
    focusDirection: direction,
    focusCost: 0,
    focusCount: props.breach.focusCount ?? 0,
    focusToOpen: props.breach.focusToOpen ?? 0,
    openCost: { east: 0, south: 0, west: 0, north: 0 },
    focusedThisTurn: false,
    damageBonus: 0,
    special: props.breach.special as BreachState['special'],
  } satisfies BreachState
})

const presentation = computed(() => breachPresentation(artworkBreach.value))
const opened = computed(() => props.breach.status === 'open')
const breachAlt = computed(() => bt('onlineBoard.breachAlt', {
  index: props.breachNumber,
  status: t(opened.value ? 'online.breach.open' : 'online.breach.closed'),
}))
const focusDots = computed(() => Array.from(
  { length: Math.max(0, Math.min(8, props.breach.focusToOpen ?? 0)) },
  (_, index) => index < (props.breach.focusCount ?? 0),
))

function isHiddenCard(cardId: string | undefined): boolean {
  return !cardId || cardId === 'unknown'
}

const actualIndex = computed(() => artworkBreach.value.index)

function preppedActions(spellIndex: number): BoardActionEntry[] {
  return props.preppedEntries[`${actualIndex.value}:${spellIndex}`] ?? []
}

function onZoomArt() {
  emit('zoom', {
    imageUrl: presentation.value.imageUrl,
    alt: breachAlt.value,
    title: breachAlt.value,
    rotation: presentation.value.rotation,
  })
}
</script>

<template>
  <div
    v-if="isLocal && localBreach"
    ref="localRoot"
    :class="localSuppressed ? 'breach-proxy' : ['breach', localClasses]"
    :style="localSuppressed ? { display: 'contents' } : undefined"
    :aria-hidden="!localSuppressed && localBreach.present === false ? 'true' : undefined"
    :data-breach-index="localSuppressed ? undefined : localBreach.index"
    :data-battle-breach="localSuppressed ? undefined : localBreach.index"
    :data-dual-prep-role="localSuppressed ? undefined : localDualPrepRole"
    :data-dual-prep-pair="localSuppressed ? undefined : localDualPrepPair"
    :data-dual-prep-pairs="localSuppressed ? undefined : localDualPrepPairs"
    :data-dual-occupation="localSuppressed ? undefined : (localDualOccupation ?? undefined)"
    :data-dual-must-cast="!localSuppressed && localMustCast ? 'true' : undefined"
    @click="onLocalClickBreach(localBreach)"
  >
    <LocalBreachCard
      embedded
      :breach="localBreach"
      :owner-id="localPlayerId"
      :card-instance-ids-by-breach="localCardInstanceIdsByBreach"
      :can-act-main="localCanActMain"
      :has-pending-decision="localHasPendingDecision"
      :dragging-spell="localDraggingSpell"
      :dragged-spell-id="localDraggedSpellId"
      :dragged-conjured-card="localDraggedConjuredCard"
      :ui="localBindings"
      @click-breach="onLocalClickBreach"
      @click-focus="onLocalClickFocus"
      @open-breach="onLocalOpenBreq"
      @click-spell="onLocalClickSpell"
      @confirm-divided-damage="onLocalConfirmDividedDamage"
    />
  </div>
  <article
    v-else-if="breach.present !== false"
    class="ob-breach"
    :class="{ 'is-open': opened, 'is-target': actionGroup.focus || actionGroup.open }"
    :data-online-breach="breachNumber"
    :data-battle-breach="breachNumber"
    :data-online-breach-status="breach.status"
  >
    <div class="ob-breach__head">
      <span class="ob-breach__label">{{ t('online.breach', { breach: breachNumber }) }}</span>
      <span class="ob-breach__state">{{ t(opened ? 'online.breach.open' : 'online.breach.closed') }}</span>
    </div>
    <div class="ob-breach__art">
      <BreachArtwork
        :breach="artworkBreach"
        :owner-id="`online-${seatIndex}`"
        :alt="breachAlt"
        :disabled="true"
        :preview-width="315"
        :preview-height="315"
      />
      <button
        type="button"
        class="ob-breach__zoom"
        data-online-zoom
        :aria-label="bt('onlineBoard.zoomPreview')"
        :title="bt('onlineBoard.zoomPreview')"
        @click.stop="onZoomArt"
      >
        <span aria-hidden="true">⤢</span>
      </button>
    </div>
    <div v-if="!opened && focusDots.length" class="ob-focus-track" :aria-label="bt('onlineBoard.focusTrack', { count: breach.focusCount ?? 0, total: breach.focusToOpen ?? 0 })">
      <span
        v-for="(filled, dotIndex) in focusDots"
        :key="dotIndex"
        class="ob-focus-dot"
        :class="{ 'is-filled': filled }"
      />
    </div>
    <div v-if="breach.preppedSpells.length" class="ob-prepped-list" data-online-prepped>
      <BreachSpellSlot
        v-for="(spellId, spellIndex) in breach.preppedSpells"
        :key="`${spellIndex}-${spellId}`"
        variant="online"
        :spell-id="spellId"
        :spell-index="spellIndex"
        :breach-index="breachNumber"
        :breach-number="breachNumber"
        :board-breach="breach"
        :hidden="isHiddenCard(spellId)"
        :actions="preppedActions(spellIndex)"
        :disabled="disabled"
        @act="emit('act', $event)"
        @zoom="emit('zoom', $event)"
      />
    </div>
    <p v-else class="ob-empty ob-empty--tiny">{{ t('online.noPreppedSpells') }}</p>
    <BreachActionButtons
      variant="online"
      :opened="opened"
      :focus-entry="actionGroup.focus"
      :open-entry="actionGroup.open"
      :disabled="disabled"
      @act="emit('act', $event)"
    />
  </article>
</template>
