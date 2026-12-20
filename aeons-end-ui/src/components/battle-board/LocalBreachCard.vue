<script setup lang="ts">
import type { BreachState, PreppedSpellChoice } from '@engine/types'
import { cardImageUrl, cardThumbUrl } from '../../card-images'
import { displayCardName } from '../../i18n/display'
import { useI18n } from '../../i18n'
import { toRoman } from '@engine/engine'
import BreachArtwork from '../BreachArtwork.vue'
import CardHoverPreview from '../CardHoverPreview.vue'
import CardSurface from '../CardSurface.vue'
import BreachActionButtons from './BreachActionButtons.vue'
import BreachMustCastBadge from './BreachMustCastBadge.vue'
import BreachSpellSlot from './BreachSpellSlot.vue'
import type { BreachDisplayBindings, DualPrepInfo } from '../../game/battle-board/use-local-breach'

const props = withDefaults(defineProps<{
  breach: BreachState
  ownerId: string
  cardInstanceIdsByBreach: Record<number, { spells: string[]; attachedRelic?: string }>
  canActMain: boolean
  hasPendingDecision: boolean
  draggingSpell: boolean
  draggedSpellId: string | null
  draggedConjuredCard: boolean
  ui: BreachDisplayBindings
  embedded?: boolean
}>(), {
  embedded: false,
})

const emit = defineEmits<{
  'click-breach': [breach: BreachState]
  'click-focus': [breach: BreachState]
  'open-breach': [breachIndex: number]
  'click-spell': [breach: BreachState, spellIndex: number]
  'confirm-divided-damage': []
}>()

const { t } = useI18n()

function cardThumb(cardId: string): string | undefined {
  return cardThumbUrl(cardId) ?? cardImageUrl(cardId)
}

function dualPartnerIndex(breach: BreachState, spellIndex: number): number | null {
  const partner = breach.prepSpellPartnerBreach?.[spellIndex]
  return typeof partner === 'number' ? partner : null
}

function dualReservation(breach: BreachState): NonNullable<BreachState['dualBreachReservation']> | null {
  return breach.dualBreachReservation ?? null
}

function dualOccupation(breach: BreachState): 'primary' | 'partner' | 'both' | null {
  const primary = breach.prepSpells.some((_, spellIndex) => dualPartnerIndex(breach, spellIndex) !== null)
  const partner = dualReservation(breach) !== null
  if (primary && partner) return 'both'
  if (primary) return 'primary'
  if (partner) return 'partner'
  return null
}

function dualReservationMustCast(breach: BreachState): boolean {
  return dualReservation(breach) !== null && props.ui.isMustCastBreach(breach)
}

function dualPrepInfo(breach: BreachState): DualPrepInfo | null {
  return props.ui.dualPrepInfo(breach)
}

function dualPrepRole(breach: BreachState): 'primary' | 'partner' | undefined {
  return dualPrepInfo(breach)?.role
}

function dualPrepPair(breach: BreachState): string | undefined {
  const info = dualPrepInfo(breach)
  return info ? `${info.primaryIndex}-${info.partnerIndex}` : undefined
}

function dualPrepPairs(breach: BreachState): string | undefined {
  return dualPrepInfo(breach)?.pairs.join(',')
}
</script>

<template>
  <div
    :class="[embedded ? 'breach-content' : ['breach', {
      absent: breach.present === false,
      open: breach.opened,
      castable: ui.isCastableBreach(breach),
      'must-cast': ui.isMustCastBreach(breach),
      'drag-target': draggingSpell && (draggedConjuredCard
          ? !!ui.conjureBreachChoice(breach)
          : ui.canPrep(breach)),
      'mandatory-prepped-effect': ui.isMandatoryPreppedEffect(breach),
      'dual-prep-target': !!dualPrepInfo(breach),
      'dual-prep-primary': dualPrepRole(breach) === 'primary',
      'dual-prep-partner': dualPrepRole(breach) === 'partner',
      'dual-breach-primary': dualOccupation(breach) === 'primary' || dualOccupation(breach) === 'both',
      'dual-breach-partner': dualOccupation(breach) === 'partner' || dualOccupation(breach) === 'both',
      'dual-must-cast': !!dualOccupation(breach) && ui.isMustCastBreach(breach),
    }]]"
    :style="embedded ? { display: 'contents' } : undefined"
    :aria-hidden="!embedded && breach.present === false ? 'true' : undefined"
    :data-breach-index="embedded ? undefined : breach.index"
    :data-battle-breach="embedded ? undefined : breach.index"
    :data-dual-prep-role="embedded ? undefined : dualPrepRole(breach)"
    :data-dual-prep-pair="embedded ? undefined : dualPrepPair(breach)"
    :data-dual-prep-pairs="embedded ? undefined : dualPrepPairs(breach)"
    :data-dual-occupation="embedded ? undefined : (dualOccupation(breach) ?? undefined)"
    :data-dual-must-cast="!embedded && ui.isMustCastBreach(breach) ? 'true' : undefined"
    @click="!embedded && emit('click-breach', breach)"
  >
    <template v-if="breach.present !== false">
      <div
        v-if="dualPrepInfo(breach)"
        class="dual-prep-badge"
        :class="`dual-prep-badge--${dualPrepRole(breach)}`"
        :data-dual-prep-role="dualPrepRole(breach)"
        :data-dual-prep-pair="dualPrepPair(breach)"
      >
        <span>{{ t(dualPrepRole(breach) === 'primary' ? 'breach.dualPrepPrimary' : 'breach.dualPrepPartner') }}</span>
        <span>{{ t('breach.dualPrepPairBadge', {
          primary: toRoman(dualPrepInfo(breach)!.primaryIndex),
          partner: toRoman(dualPrepInfo(breach)!.partnerIndex),
        }) }}</span>
      </div>
      <div
        class="breach-token-wrap"
        :class="{
          'decision-breach-target': ui.isDecisionBreachTarget(breach),
          'game-highlight': true,
          'game-highlight--choice': ui.isDecisionBreachTarget(breach),
          'game-highlight--context': draggingSpell && (draggedConjuredCard ? !!ui.conjureBreachChoice(breach) : ui.canPrep(breach)),
          'end-turn-attention': ui.isEndTurnActionTarget(`breach-art:${ownerId}:${breach.index}`),
        }"
        :data-main-action-id="ui.isEndTurnActionTarget(`breach-art:${ownerId}:${breach.index}`) ? `breach-art:${ownerId}:${breach.index}` : undefined"
      >
        <BreachArtwork
          :key="`${ownerId}-${breach.index}`"
          :breach="breach"
          :owner-id="ownerId"
          :alt="t('breach.alt', { index: toRoman(breach.index), state: t(breach.opened ? 'breach.open' : 'breach.closed') })"
          :disabled="draggedSpellId !== null"
        />
        <CardHoverPreview v-if="breach.attachedRelic" :card-id="breach.attachedRelic.cardId" @click.stop>
          <CardSurface
            :card-id="breach.attachedRelic.cardId"
            size="hand"
            class="breach-attached-relic"
            :data-attached-relic-id="breach.attachedRelic.cardId"
            data-card-motion-zone="breach"
            :data-card-motion-card-id="breach.attachedRelic.cardId"
            :data-card-motion-owner-id="ownerId"
            :data-card-motion-key="`breach-${ownerId}-${breach.index}-attached`"
            :data-card-instance-id="cardInstanceIdsByBreach[breach.index]?.attachedRelic"
            :image-alt="displayCardName(breach.attachedRelic.cardId)"
          />
        </CardHoverPreview>
        <div
          v-if="breach.installedUpgrades?.length"
          class="breach-upgrade-strip"
          :aria-label="t('breach.upgradesAria', { index: toRoman(breach.index) })"
        >
          <CardHoverPreview
            v-for="(upgradeId, upgradeIndex) in breach.installedUpgrades"
            :key="`${upgradeId}:${upgradeIndex}`"
            :card-id="upgradeId"
          >
            <CardSurface
              :card-id="upgradeId"
              size="hand"
              class="breach-upgrade-card"
              :image-alt="displayCardName(upgradeId)"
            />
          </CardHoverPreview>
        </div>
        <BreachSpellSlot
          v-for="(spellId, spellIndex) in breach.prepSpells"
          :key="`${spellId}:${spellIndex}`"
          variant="local"
          :spell-id="spellId"
          :spell-index="spellIndex"
          :breach-index="breach.index"
          :breach="breach"
          :owner-id="ownerId"
          :instance-id="cardInstanceIdsByBreach[breach.index]?.spells[spellIndex]"
          :ui="ui"
          @click-spell="(hitBreach: BreachState, hitIndex: number) => emit('click-spell', hitBreach, hitIndex)"
        />
        <div
          v-if="dualReservation(breach)"
          class="dual-breach-reservation"
          :class="{
            'game-highlight': true,
            'game-highlight--required': dualReservationMustCast(breach),
            'must-cast-spell': dualReservationMustCast(breach),
            'dual-breach-reservation-must-cast': dualReservationMustCast(breach),
          }"
          :data-dual-breach-role="'partner'"
          :data-dual-reserved-card-id="dualReservation(breach)!.cardId"
          :data-dual-primary-breach-index="dualReservation(breach)!.primaryBreachIndex"
          :data-dual-primary-spell-index="dualReservation(breach)!.primarySpellIndex"
          :data-dual-must-cast="dualReservationMustCast(breach) ? 'true' : undefined"
          role="img"
          :aria-label="t('breach.dualReservationAria', {
            index: toRoman(breach.index),
            name: displayCardName(dualReservation(breach)!.cardId),
            primary: toRoman(dualReservation(breach)!.primaryBreachIndex),
          })"
        >
          <CardHoverPreview :card-id="dualReservation(breach)!.cardId">
            <div class="dual-breach-reservation-frame">
              <img
                v-if="cardThumb(dualReservation(breach)!.cardId)"
                :src="cardThumb(dualReservation(breach)!.cardId)"
                :alt="displayCardName(dualReservation(breach)!.cardId)"
                draggable="false"
              />
              <span v-else>{{ displayCardName(dualReservation(breach)!.cardId) }}</span>
            </div>
          </CardHoverPreview>
          <div class="dual-reservation-label" data-dual-badge="partner">
            {{ t('breach.dualOccupiedBadge', {
              name: displayCardName(dualReservation(breach)!.cardId),
              index: toRoman(dualReservation(breach)!.primaryBreachIndex),
            }) }}
          </div>
          <BreachMustCastBadge
            v-if="dualReservationMustCast(breach)"
            context="dual-partner"
          />
        </div>
        <template v-for="pendingSpell in [ui.dividedDamageConfirmationSpell(breach)]" :key="pendingSpell?.cardId">
          <div
            v-if="pendingSpell"
            class="spell"
            :style="{ '--spell-stack-index': pendingSpell.spellIndex, zIndex: pendingSpell.spellIndex + 3 }"
          >
            <button
              type="button"
              class="breach-spell-card-frame divided-damage-confirm-spell game-highlight game-highlight--choice"
              :aria-label="t('breach.confirmDamageAllocationAria', { name: displayCardName(pendingSpell.cardId) })"
              @click.stop="emit('confirm-divided-damage')"
            >
              <img v-if="cardThumb(pendingSpell.cardId)" :src="cardThumb(pendingSpell.cardId)" :alt="displayCardName(pendingSpell.cardId)" draggable="false" />
              <span v-else>{{ displayCardName(pendingSpell.cardId) }}</span>
            </button>
          </div>
        </template>
      </div>
      <BreachActionButtons
        variant="local"
        :opened="breach.opened"
        :breach-index="breach.index"
        :owner-id="ownerId"
        :effect-focus="!!ui.effectFocusChoice(breach)"
        :can-act-main="canActMain"
        :has-pending-decision="hasPendingDecision"
        :costs="ui.breachCosts(breach)"
        :is-end-turn-action-target="ui.isEndTurnActionTarget"
        @focus="emit('click-focus', breach)"
        @open="emit('open-breach', breach.index)"
      />
    </template>
  </div>
</template>

<style scoped>
.dual-prep-badge {
  position: absolute;
  top: 2px;
  left: 50%;
  z-index: calc(var(--z-board-spell) + 2);
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(20, 26, 36, .88);
  box-shadow: 0 0 0 1px var(--game-highlight-context);
  color: #ffe1a6;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}
.dual-prep-badge--partner {
  box-shadow: 0 0 0 1px rgba(160, 205, 255, .85);
  color: #cfe8ff;
}
.dual-breach-reservation {
  position: absolute;
  top: calc(50% + var(--breach-spell-offset-y));
  left: 50%;
  z-index: var(--z-board-spell);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 100%;
  transform: translate(calc(-50% + var(--breach-spell-offset-x)), -50%);
  pointer-events: none;
}
.dual-breach-reservation-frame {
  position: relative;
  width: var(--breach-spell-width);
  aspect-ratio: var(--card-aspect-ratio);
  margin-inline: auto;
  overflow: hidden;
  border-radius: var(--card-radius);
  background: rgba(14, 20, 28, .78);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .28);
  opacity: .78;
}
.dual-breach-reservation .card-hover-wrap { pointer-events: auto; }
.dual-breach-reservation-frame img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}
.dual-breach-reservation-frame span {
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  padding: 6px;
  color: #fff;
  font-size: 11px;
  text-align: center;
}
.dual-reservation-label {
  max-width: 100%;
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(14, 20, 28, .88);
  color: #fff;
  font-size: 10px;
  line-height: 1.2;
  overflow-wrap: anywhere;
  text-align: center;
}
</style>
