<script setup lang="ts">
import { computed } from 'vue'
import type { BreachState, PreppedSpellChoice } from '@engine/types'
import { toRoman } from '@engine/engine'
import { cardImageUrl, cardThumbUrl, playerCardBackUrl } from '../../card-images'
import { displayCardName } from '../../i18n/display'
import { useI18n } from '../../i18n'
import CardHoverPreview from '../CardHoverPreview.vue'
import BattleCard from './BattleCard.vue'
import BoardActionButton from './BoardActionButton.vue'
import BreachMustCastBadge from './BreachMustCastBadge.vue'
import {
  useBoardText,
  type BoardActionEntry,
  type BoardBreach,
  type BoardZoomTarget,
} from './types'

interface BreachDisplayBindings {
  isFaceDownPreppedSpell: (breach: BreachState, spellIndex: number) => boolean
  isPendingConjureBreachArrival: (breach: BreachState, spellIndex: number) => boolean
  displayedSpellStackIndex: (breach: BreachState, spellIndex: number) => number
  isCastableBreach: (breach: BreachState) => boolean
  isMustCastBreach: (breach: BreachState) => boolean
  isMandatoryPreppedEffect: (breach: BreachState, spellIndex?: number) => boolean
  preppedSpellCastChoice: (breach: BreachState, spellIndex?: number) => PreppedSpellChoice | null
  isRepeatCastConfirmation: (breach: BreachState, spellIndex?: number) => boolean
  pendingPreppedSpellChoice: (breach: BreachState, spellIndex?: number) => PreppedSpellChoice | null
  isPendingPreppedSpellSelected: (choice: PreppedSpellChoice) => boolean
  pendingCastSpell: (breach: BreachState, spellIndex: number) => boolean
  isPreppedSpellAction: (breach: BreachState, spellIndex: number) => boolean
  isRepeatablePreppedSpell: (breach: BreachState, spellIndex: number) => boolean
  preppedPassiveBadge: (breach: BreachState, spellIndex?: number) => string | null
  preppedPassiveTooltip: (breach: BreachState, spellIndex?: number) => string | null
  spellDamagePreviewLabel: (breach: BreachState, spellIndex?: number) => string | null
  isEndTurnActionTarget: (targetId: string) => boolean
}

const props = withDefaults(defineProps<{
  variant?: 'local' | 'online'
  spellId: string
  spellIndex: number
  breachIndex: number
  breach?: BreachState
  ownerId?: string
  instanceId?: string
  ui?: BreachDisplayBindings
  hidden?: boolean
  boardBreach?: BoardBreach
  breachNumber?: number
  actions?: BoardActionEntry[]
  disabled?: boolean
}>(), {
  variant: 'local',
  hidden: false,
  disabled: false,
})

const emit = defineEmits<{
  (event: 'click-spell', breach: BreachState, spellIndex: number): void
  (event: 'act', entry: BoardActionEntry): void
  (event: 'zoom', target: BoardZoomTarget): void
}>()

const { t, locale } = useI18n()
const bt = useBoardText()

function dualPartnerIndex(breach: BreachState, spellIndex: number): number | null {
  const partner = breach.prepSpellPartnerBreach?.[spellIndex]
  return typeof partner === 'number' ? partner : null
}

function cardThumb(cardId: string): string | undefined {
  return cardThumbUrl(cardId) ?? cardImageUrl(cardId)
}

const localView = computed(() => {
  if (props.variant !== 'local' || !props.breach || !props.ui) return null
  const breach = props.breach
  const ui = props.ui
  const spellIndex = props.spellIndex
  const ownerId = props.ownerId ?? ''
  const partner = dualPartnerIndex(breach, spellIndex)
  const castable = ui.isCastableBreach(breach)
  const mustCast = ui.isMustCastBreach(breach)
  const mandatory = ui.isMandatoryPreppedEffect(breach, spellIndex)
  const castChoice = ui.preppedSpellCastChoice(breach, spellIndex)
  const repeatConfirm = ui.isRepeatCastConfirmation(breach, spellIndex)
  const pendingChoice = ui.pendingPreppedSpellChoice(breach, spellIndex)
  const pendingSelected = !!pendingChoice && ui.isPendingPreppedSpellSelected(pendingChoice)
  const pendingCast = ui.pendingCastSpell(breach, spellIndex)
  const manualAction = ui.isPreppedSpellAction(breach, spellIndex)
  const repeatable = ui.isRepeatablePreppedSpell(breach, spellIndex)
  const faceDown = ui.isFaceDownPreppedSpell(breach, spellIndex)
  const stackIndex = ui.displayedSpellStackIndex(breach, spellIndex)
  const highlighted = castable
    || mustCast
    || mandatory
    || !!castChoice
    || repeatConfirm
    || !!pendingChoice
    || pendingCast
    || manualAction
    || repeatable
  const targetId = `prepped-spell:${ownerId}:${breach.index}:${spellIndex}`
  const cardName = displayCardName(props.spellId)
  return {
    breach,
    ownerId,
    partner,
    mustCast,
    faceDown,
    stackIndex,
    cardName,
    imageSrc: cardThumb(props.spellId),
    previewImageUrl: faceDown ? cardImageUrl(props.spellId) : undefined,
    damageLabel: ui.spellDamagePreviewLabel(breach, spellIndex),
    pendingCast,
    passiveBadge: ui.preppedPassiveBadge(breach, spellIndex),
    passiveTooltip: ui.preppedPassiveTooltip(breach, spellIndex),
    targetId,
    endTurnTarget: ui.isEndTurnActionTarget(targetId),
    partnerLabel: partner !== null
      ? t('breach.dualPartnerBadge', { index: toRoman(partner) })
      : '',
    outerClass: {
      'castable-spell': castable,
      'must-cast-spell': mustCast,
      'mandatory-prepped-effect': mandatory,
      'ability-prepped-spell': !!castChoice,
      'repeat-cast-confirmation': repeatConfirm,
      'pending-prepped-spell': !!pendingChoice,
      'pending-prepped-spell-selected': pendingSelected,
      'pending-cast-spell': pendingCast,
      'manual-prepped-action': manualAction,
      'repeatable-prepped-action': repeatable,
    },
    frameClass: {
      'game-highlight': highlighted,
      'player-card-hover-feedback': highlighted,
      'game-highlight--available': (castable && !mustCast && !mandatory)
        || manualAction
        || (repeatable && !repeatConfirm),
      'game-highlight--choice': (!!castChoice || !!pendingChoice || pendingCast)
        && !mustCast && !mandatory && !repeatConfirm,
      'game-highlight--required': mustCast || mandatory || repeatConfirm,
      'end-turn-attention': ui.isEndTurnActionTarget(targetId),
      'face-down-spell': faceDown,
      'pending-conjure-arrival': ui.isPendingConjureBreachArrival(breach, spellIndex),
      'castable-spell': castable,
      'must-cast-spell': mustCast,
      'mandatory-prepped-effect': mandatory,
      'ability-prepped-spell': !!castChoice,
      'repeat-cast-confirmation': repeatConfirm,
      'pending-prepped-spell': !!pendingChoice,
      'pending-prepped-spell-selected': pendingSelected,
      'pending-cast-spell': pendingCast,
      'manual-prepped-action': manualAction,
      'repeatable-prepped-action': repeatable,
      'dual-breach-spell': partner !== null,
      'dual-breach-spell-must-cast': partner !== null && mustCast,
    },
  }
})

const onlineHidden = computed(() =>
  props.hidden || !props.spellId || props.spellId === 'unknown')

const onlineCardId = computed(() => (onlineHidden.value ? undefined : props.spellId))

const onlineName = computed(() => {
  if (onlineHidden.value) return t('online.hiddenCard')
  try {
    return displayCardName(props.spellId, locale.value) || t('online.unknownCard')
  } catch {
    return t('online.unknownCard')
  }
})

const onlineDualLabel = computed(() => {
  const breach = props.boardBreach
  if (!breach) return undefined
  const partner = breach.preppedSpellPartnerBreaches?.[props.spellIndex]
  if (typeof partner !== 'number' || !Number.isInteger(partner) || partner <= 0) return undefined
  const current = props.breachNumber ?? props.breachIndex
  return t('online.dualBreach', { breach: Math.min(current, partner) + 1 })
})

const onlineActions = computed(() => props.actions ?? [])

const onlineMustCast = computed(() => {
  if (props.variant !== 'online' || !props.boardBreach) return false
  if (props.boardBreach.status === 'open') return false
  return onlineActions.value.some(entry => entry.type === 'cast')
})

function actionShortLabel(entry: BoardActionEntry): string {
  return entry.type === 'cast' ? bt('onlineBoard.cast') : bt('onlineBoard.activate')
}

function onOnlineZoom() {
  if (onlineHidden.value) {
    emit('zoom', {
      imageUrl: playerCardBackUrl(),
      alt: t('online.hiddenCard'),
      title: t('online.hiddenCard'),
    })
    return
  }
  emit('zoom', {
    cardId: props.spellId,
    alt: onlineName.value,
    title: onlineName.value,
  })
}
</script>

<template>
  <div
    v-if="localView"
    class="spell"
    :style="{
      '--spell-stack-index': localView.stackIndex,
      zIndex: localView.stackIndex + 3,
    }"
    :class="localView.outerClass"
  >
    <CardHoverPreview :card-id="spellId" :image-url="localView.previewImageUrl">
      <div
        class="breach-spell-card-frame"
        data-card-motion-zone="breach"
        :data-card-motion-card-id="spellId"
        :data-card-instance-id="instanceId"
        :data-card-motion-owner-id="localView.ownerId"
        :data-card-motion-key="`breach-${localView.ownerId}-${localView.breach.index}-${spellIndex}`"
        :data-dual-breach-role="localView.partner !== null ? 'primary' : undefined"
        :data-dual-partner-breach-index="localView.partner ?? undefined"
        :data-dual-must-cast="localView.partner !== null && localView.mustCast ? 'true' : undefined"
        :class="localView.frameClass"
        :data-main-action-id="localView.endTurnTarget ? localView.targetId : undefined"
        @click.stop="emit('click-spell', localView.breach, spellIndex)"
      >
        <img v-if="localView.faceDown" :src="playerCardBackUrl()" :alt="t('breach.faceDownSpellAlt')" draggable="false" />
        <img v-else-if="localView.imageSrc" :src="localView.imageSrc" :alt="localView.cardName" draggable="false" />
        <span v-else>[{{ localView.cardName }}]</span>
        <span
          v-if="localView.damageLabel !== null"
          class="spell-damage-badge"
          :class="{ 'spell-damage-badge-hover': !localView.pendingCast, 'spell-damage-badge-active': localView.pendingCast }"
          :aria-label="t('breach.upcomingDamageAria', { damage: localView.damageLabel ?? '' })"
        >
          {{ localView.damageLabel }}
        </span>
        <div
          v-if="localView.partner !== null"
          class="dual-breach-badge"
          :data-dual-badge="'primary'"
          :data-dual-partner-breach-index="localView.partner ?? undefined"
        >
          {{ localView.partnerLabel }}
        </div>
        <BreachMustCastBadge
          v-if="localView.partner !== null && localView.mustCast"
          context="dual-primary"
        />
        <BreachMustCastBadge
          v-else-if="localView.mustCast"
          context="spell"
        />
        <span
          v-if="localView.passiveBadge"
          class="prep-passive-badge"
          data-prepped-passive-badge
          :title="localView.passiveTooltip ?? undefined"
          :aria-label="localView.passiveTooltip ?? undefined"
        >
          {{ localView.passiveBadge }}
        </span>
      </div>
    </CardHoverPreview>
  </div>
  <div v-else-if="variant === 'online' && boardBreach" class="ob-prepped-item">
    <BattleCard
      :card-id="onlineCardId"
      :hidden="onlineHidden"
      size="mini"
      :image-alt="onlineName"
      @zoom="onOnlineZoom"
    />
    <BreachMustCastBadge v-if="onlineMustCast" variant="online" />
    <span v-if="onlineDualLabel" class="ob-chip ob-chip--info" data-online-dual-breach>
      {{ onlineDualLabel }}
    </span>
    <div v-if="onlineActions.length" class="ob-card-actions">
      <BoardActionButton
        v-for="entry in onlineActions"
        :key="entry.key"
        class="ob-chip ob-chip--action"
        :label="actionShortLabel(entry)"
        :title="entry.label"
        :aria-label="entry.label"
        :action-type="entry.type"
        :online="true"
        :battle="true"
        :disabled="disabled"
        @press="emit('act', entry)"
      />
    </div>
  </div>
</template>

<style scoped>
.dual-breach-badge {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 4;
  padding: 2px 3px;
  background: rgba(14, 20, 28, .82);
  color: #ffe1a6;
  font-size: 10px;
  line-height: 1.15;
  text-align: center;
  pointer-events: none;
}
.prep-passive-badge {
  position: absolute;
  bottom: 2px;
  left: 2px;
  z-index: 5;
  max-width: calc(100% - 4px);
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(20, 34, 54, .92);
  box-shadow: 0 0 0 1px rgba(126, 176, 255, .7);
  color: #d7e9ff;
  font-size: 9px;
  font-weight: 700;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}
</style>
