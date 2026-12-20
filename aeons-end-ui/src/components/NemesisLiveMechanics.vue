<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type {
  NemesisLiveEffectSummary, NemesisLivePreview, NemesisLiveStep, NemesisLiveTier,
} from '@engine/nemesis/preview'
import { hasMessageKey, useI18n } from '../i18n'
import type { NemesisLiveMessageKey } from '../i18n/messages/nemesis-live'
import { displayCardName, displayNemesisName } from '../i18n/display'
import '../styles/nemesis-live.css'

const props = withDefaults(defineProps<{
  preview: NemesisLivePreview
  buyActionLabel?: string
  buyActionEnabled?: boolean
  projected?: boolean
}>(), {
  buyActionLabel: undefined,
  buyActionEnabled: false,
  projected: false,
})

const emit = defineEmits<{
  placeRegion: [regionId: string]
  buySpecific: []
  focusRegions: [regionIds: string[]]
}>()

const { t, locale } = useI18n()

interface StatVm { id: string; text: string; tone: 'normal' | 'warning' | 'danger' }
interface TrackStepVm {
  key: string
  label: string
  aria: string
  detail: string
  regionIds: string[]
  current: boolean
  next: boolean
  tone: 'idle' | 'active' | 'next' | 'danger' | 'action'
  occupied: boolean
  action?: { regionId: string; enabled: boolean; cost: number }
}
interface TrackVm { id: string; label: string; steps: TrackStepVm[] }

const selectedKey = ref<string | null>(null)
const separator = computed(() => locale.value === 'zh' ? '；' : '; ')
const nemesisName = computed(() => displayNemesisName(props.preview.nemesisType))

function mk(key: string, params: Record<string, string | number> = {}): string {
  return t(key as NemesisLiveMessageKey, params)
}

function summaryText(summary: NemesisLiveEffectSummary | undefined): string {
  if (!summary) return t('live.effect.none')
  const parts: string[] = []
  if (summary.graveholdDamage > 0) parts.push(t('live.effect.gravehold', { amount: summary.graveholdDamage }))
  if (summary.lowestPlayerDamage > 0) parts.push(t('live.effect.lowestPlayer', { amount: summary.lowestPlayerDamage }))
  if (summary.playerDamage > 0) parts.push(t('live.effect.player', { amount: summary.playerDamage }))
  if (summary.nemesisHeal > 0) parts.push(t('live.effect.nemesisHeal', { amount: summary.nemesisHeal }))
  if (summary.losesGame) parts.push(t('live.effect.lose'))
  return parts.length > 0 ? parts.join(separator.value) : t('live.effect.none')
}

function tierLabel(id: string): string {
  const key = `live.queen.tier.${id}`
  return hasMessageKey(key) ? t(key) : id
}

function tierEffect(id: string): string {
  const key = `live.queen.tierEffect.${id}`
  return hasMessageKey(key) ? t(key) : id
}

const stats = computed<StatVm[]>(() => {
  const preview = props.preview
  const list: StatVm[] = []
  const push = (id: string, text: string, tone: StatVm['tone'] = 'normal') => list.push({ id, text, tone })
  switch (preview.mechanic) {
    case 'rageborne':
      push('fury', t('live.rageborne.fury', { value: preview.fury, threshold: preview.threshold }),
        preview.fury >= preview.threshold ? 'danger' : preview.strikeAfterNext ? 'warning' : 'normal')
      push('strikeDeck', t('live.rageborne.strikeDeck', { count: preview.strikeCards }))
      break
    case 'gluttons':
      push('devoured', t('live.gluttons.devoured', { count: preview.devoured }),
        preview.shortfall > 0 ? 'warning' : 'normal')
      if (preview.topCardId) push('topDevoured', displayCardName(preview.topCardId))
      break
    case 'corruption':
      push('deck', t('live.corruption.deck', { count: preview.deckCount }),
        preview.nextEmpty ? 'danger' : preview.deckCount <= 2 ? 'warning' : 'normal')
      push('held', t('live.corruption.held', { count: preview.heldByPlayers }))
      break
    case 'oracle':
      push('pupil', preview.pupilInPlay
        ? t('live.oracle.pupil', { life: preview.pupilLife })
        : t('live.oracle.pupilAbsent'),
        preview.expungePending ? 'danger'
          : preview.pupilInPlay && preview.nextPupilLife >= preview.expungeThreshold ? 'warning' : 'normal')
      push('vortex', t('live.oracle.vortex', { deck: preview.vortexDeck }))
      break
    case 'timeless':
      push('tokens', t('live.timeless.tokens', { value: preview.tokens, threshold: preview.threshold }),
        preview.shortfall ? 'danger' : preview.nextTokens >= preview.threshold ? 'warning' : 'normal')
      push('finality', t('live.timeless.finality', { count: preview.finalityAvailable }))
      break
    case 'prophet':
      push('tokens', t('live.prophet.tokens', { value: preview.tokens, threshold: preview.threshold }),
        preview.prophecyReady ? 'danger' : preview.nextTokens >= preview.threshold ? 'warning' : 'normal')
      push('prophecyDeck', t('live.prophet.deck', { count: preview.prophecyDeck }))
      break
    case 'terror':
      push('armor', t('live.terror.armor', { covered: preview.armorCovered, total: preview.armorTotal }),
        preview.vulnerable ? 'danger' : 'normal')
      push('damage', preview.vulnerable
        ? t('live.terror.damageShort', { multiplier: preview.damageMultiplier })
        : t('live.terror.protectedShort'), preview.vulnerable ? 'danger' : 'warning')
      push('worldsplitter', t('live.terror.worldsplitter', {
        position: preview.worldsplitterPosition, total: preview.worldsplitterSteps.length,
      }))
      break
    case 'queen': {
      const tone: StatVm['tone'] = preview.currentTier === 'swarm_13_plus' ? 'danger'
        : preview.currentTier === 'swarm_11_12' ? 'warning' : 'normal'
      push('husks', t('live.queen.husks', { count: preview.husks, max: preview.maxHusks }), tone)
      push('huskLife', t('live.queen.huskLife', { life: preview.huskLife }), preview.huskLife > 1 ? 'warning' : 'normal')
      break
    }
    case 'horde':
      push('troggs', t('live.horde.troggs', { count: preview.troggsInPlay }))
      push('troggLife', t('live.horde.life', { life: preview.troggLife }))
      push('piles', t('live.horde.piles', { deck: preview.troggDeck, discard: preview.troggDiscard }))
      push('counts', t('live.horde.counts', {
        orp: preview.troggsByTag.orp ?? 0, yud: preview.troggsByTag.yud ?? 0, zom: preview.troggsByTag.zom ?? 0,
      }))
      break
    case 'blight':
      push('supply', t('live.blight.supply', { count: preview.jadeSupply }),
        preview.jadeSupply === 0 ? 'warning' : 'normal')
      push('position', t('live.blight.position', {
        position: preview.position, total: preview.steps.length,
      }), preview.nextSummary.losesGame ? 'danger' : 'normal')
      break
    case 'wayward':
      push('position', t('live.wayward.position', { position: preview.position, total: preview.steps.length }))
      push('aligned', t('live.wayward.aligned', { breach: preview.alignedBreachIndex }))
      push('spells', t('live.wayward.spells', {
        aligned: preview.alignedSpells,
        misaligned: preview.misalignedSpells,
        rule: preview.increased ? t('live.wayward.ruleIncreased') : t('live.wayward.ruleStandard'),
      }), preview.misalignedSpells > 0 ? 'warning' : 'normal')
      break
  }
  if (!props.projected) return list
  return list.filter(stat => {
    if (preview.mechanic === 'corruption' && stat.id === 'held') return false
    if (preview.mechanic === 'wayward' && stat.id === 'spells') return false
    return true
  })
})

const forecastLines = computed<string[]>(() => {
  const preview = props.preview
  switch (preview.mechanic) {
    case 'rageborne':
      return [
        t('live.rageborne.forecast', { gain: preview.nextFury - preview.fury, next: preview.nextFury, threshold: preview.threshold }),
        preview.strikeAfterNext
          ? t('live.rageborne.strike')
          : t('live.rageborne.noStrike', { remaining: Math.max(0, preview.threshold - preview.nextFury) }),
        t('live.rageborne.rule', { threshold: preview.threshold, loss: preview.furyLossAfterStrike }),
      ]
    case 'gluttons':
      if (props.projected) return []
      return [
        t('live.gluttons.forecast', { amount: preview.devourAmount }),
        preview.shortfall > 0
          ? t('live.gluttons.shortfall', { remaining: preview.cheapestRemaining, shortfall: preview.shortfall })
          : t('live.gluttons.safe', { remaining: preview.cheapestRemaining }),
      ]
    case 'corruption': {
      const lines: string[] = []
      if (preview.nextEmpty) lines.push(t('live.corruption.emptyNow'))
      else {
        lines.push(t('live.corruption.forecast'))
        if (preview.deckCount <= 2) lines.push(t('live.corruption.soon', { count: preview.deckCount }))
      }
      lines.push(preview.coreRules ? t('live.corruption.core') : t('live.corruption.btb'))
      return lines
    }
    case 'oracle': {
      const lines: string[] = []
      if (preview.pupilInPlay) {
        lines.push(t('live.oracle.forecast', { gain: preview.unleashLifeGain, next: preview.nextPupilLife }))
        if (preview.expungeThreshold > 0) {
          lines.push(t('live.oracle.expungeAt', { threshold: preview.expungeThreshold }))
        }
        if (preview.expungePending) {
          lines.push(t('live.oracle.expungePending', { threshold: preview.expungeThreshold }))
        }
      } else {
        lines.push(t('live.oracle.pupilAbsent'))
      }
      if (preview.damageOnlyCardId) {
        lines.push(t('live.oracle.onlyVortex', { card: displayCardName(preview.damageOnlyCardId) }))
      }
      return lines
    }
    case 'timeless': {
      const lines = [
        t('live.timeless.forecast', { next: preview.nextTokens, threshold: preview.threshold }),
        preview.nextTokens >= preview.threshold
          ? t('live.timeless.summon')
          : t('live.timeless.notYet', { remaining: Math.max(0, preview.threshold - preview.nextTokens) }),
      ]
      if (preview.shortfall) lines.push(t('live.timeless.shortfall'))
      if (preview.topCardId) lines.push(t('live.timeless.buyHint'))
      return lines
    }
    case 'prophet': {
      const lines = [
        t('live.prophet.forecast', { next: preview.nextTokens, threshold: preview.threshold }),
        preview.prophecyReady
          ? t('live.prophet.ready')
          : t('live.prophet.waiting', { threshold: preview.threshold, remaining: Math.max(0, preview.threshold - preview.nextTokens) }),
      ]
      if (preview.topProphecyCardId) {
        lines.push(t('live.prophet.top', { card: displayCardName(preview.topProphecyCardId) }))
      } else if (!props.projected || preview.prophecyDeck === 0) {
        lines.push(t('live.prophet.empty'))
      }
      if (preview.prophecyReady) lines.push(t('live.prophet.discardHint'))
      return lines
    }
    case 'terror': {
      const lines: string[] = []
      lines.push(preview.nextUnleashHeals
        ? t('live.terror.unleashHeals', { amount: preview.unleashHealAmount })
        : t('live.terror.unleashAdvance', { next: preview.nextWorldsplitterPosition }))
      if (preview.nextRegionId) {
        const nextStep = preview.worldsplitterSteps.find(step => step.id === preview.nextRegionId)
        lines.push(t('live.terror.nextSpace', {
          position: preview.nextWorldsplitterPosition,
          effect: summaryText(nextStep?.summary),
        }))
      }
      if (preview.armorEffectsSuppressed) lines.push(t('live.terror.armorSuppressed'))
      return lines
    }
    case 'queen': {
      const lines = [t('live.queen.forecast', { current: preview.husks, spawn: preview.spawnPerUnleash, next: preview.nextHusks })]
      if (preview.currentTier) {
        lines.push(t('live.queen.currentTier', {
          tier: tierLabel(preview.currentTier), effect: tierEffect(preview.currentTier),
        }))
      } else {
        lines.push(t('live.queen.noTier'))
      }
      lines.push(preview.overflowDamage > 0
        ? t('live.queen.overflow', {
          overflow: Math.ceil(preview.overflowDamage / Math.max(1, preview.overflowPerHusk)),
          per: preview.overflowPerHusk,
        })
        : t('live.queen.noOverflow'))
      return lines
    }
    case 'horde': {
      const lines: string[] = []
      if (preview.shuffleBeforeDraw) lines.push(t('live.horde.forecastShuffle'))
      else if (preview.nextTroggCardId) {
        lines.push(t('live.horde.forecastCard', { card: displayCardName(preview.nextTroggCardId) }))
      } else if (!props.projected || (preview.troggDeck === 0 && preview.troggDiscard === 0)) {
        lines.push(t('live.horde.forecastEmpty'))
      }
      return lines
    }
    case 'blight': {
      const lines: string[] = []
      if (preview.advanceNext === 0) lines.push(t('live.blight.forecastStay'))
      else if (preview.position === preview.steps.length && !preview.nextRegionId) {
        lines.push(t('live.blight.forecastEnd'))
      } else {
        const nextPosition = preview.nextPosition > 0 ? preview.nextPosition : preview.position
        lines.push(preview.nextPosition === preview.position
          ? t('live.blight.forecastEnd')
          : t('live.blight.forecastAdvance', { advance: preview.advanceNext, next: nextPosition }))
        if (preview.nextRegionId && preview.nextPosition !== preview.position) {
          lines.push(t('live.blight.nextSpace', {
            position: nextPosition, effect: summaryText(preview.nextSummary),
          }))
        }
      }
      if (preview.jadeSupply === 0) lines.push(t('live.blight.supplyNowEmpty'))
      else lines.push(t('live.blight.emptyGain', { damage: preview.emptySupplyFallbackDamage }))
      return lines
    }
    case 'wayward': {
      const lines = [t('live.wayward.forecast', {
        next: preview.nextPosition || preview.position,
        damage: preview.unleashGraveholdDamage,
      })]
      if (preview.warperInPlay) lines.push(t('live.wayward.warper'))
      if (preview.netherspawnInPlay) lines.push(t('live.wayward.netherspawn'))
      if (!preview.position) lines.push(t('live.wayward.positionEmpty'))
      return lines
    }
  }
  return []
})

const danger = computed(() => {
  const preview = props.preview
  if (preview.mechanic === 'rageborne') return preview.strikeAfterNext || preview.fury >= preview.threshold
  if (preview.mechanic === 'corruption') return preview.nextEmpty
  if (preview.mechanic === 'oracle') return preview.expungePending
  if (preview.mechanic === 'timeless') return preview.shortfall
  if (preview.mechanic === 'prophet') return preview.prophecyReady
  if (preview.mechanic === 'queen') {
    return preview.currentTier === 'swarm_13_plus'
  }
  if (preview.mechanic === 'blight') return preview.nextSummary.losesGame
  return false
})

function armorEffect(regionId: string): string {
  const preview = props.preview
  if (preview.mechanic !== 'terror') return ''
  if (regionId === 'a1') return mk('live.terror.armor.a1')
  const key = preview.increased ? `live.terror.armor.increased.${regionId}` : `live.terror.armor.${regionId}`
  return mk(key)
}

function armorStep(step: NemesisLiveStep): TrackStepVm {
  const preview = props.preview
  if (preview.mechanic !== 'terror') throw new Error('Armor steps belong to The Terror in Brass')
  const region = step.id.toUpperCase()
  const effect = armorEffect(step.id)
  const cost = step.action?.cost ?? preview.placementCost
  const detail = step.occupied
    ? `${t('live.terror.armorTaken', { region })} ${t('live.terror.armorStepDetail', { region, effect })}`
    : step.action?.enabled
      ? t('live.terror.placeAction', { region, cost })
      : t('live.terror.armorLocked', { region, effect, cost })
  return {
    key: `armor:${step.id}`,
    label: region,
    aria: step.occupied
      ? t('live.terror.armorTaken', { region })
      : t('live.terror.armorStepAria', { region, effect }),
    detail,
    regionIds: step.regionIds,
    current: step.occupied,
    next: false,
    tone: step.occupied ? 'active' : step.action?.enabled ? 'action' : 'idle',
    occupied: step.occupied,
    action: step.action ? { regionId: step.action.regionId, enabled: step.action.enabled, cost } : undefined,
  }
}

function worldsplitterStep(step: NemesisLiveStep): TrackStepVm {
  const effect = summaryText(step.summary)
  return {
    key: `world:${step.id}`,
    label: String(step.position),
    aria: t('live.terror.worldsplitterStepAria', { position: step.position, effect }),
    detail: t('live.terror.worldsplitterStepDetail', { position: step.position, effect }),
    regionIds: step.regionIds,
    current: step.current,
    next: step.next,
    tone: step.current ? 'active' : step.next ? 'next' : 'idle',
    occupied: step.occupied,
  }
}

function blightStep(step: NemesisLiveStep): TrackStepVm {
  const effect = summaryText(step.summary)
  const tone: TrackStepVm['tone'] = step.summary?.losesGame ? 'danger'
    : step.current ? 'active' : step.next ? 'next' : 'idle'
  return {
    key: `blight:${step.id}`,
    label: String(step.position),
    aria: t('live.blight.stepAria', { position: step.position, effect }),
    detail: t('live.blight.stepDetail', { position: step.position, effect }),
    regionIds: step.regionIds,
    current: step.current,
    next: step.next,
    tone,
    occupied: step.occupied,
  }
}

const ROMAN = ['I', 'II', 'III', 'IV']

function waywardStep(step: NemesisLiveStep): TrackStepVm {
  return {
    key: `wayward:${step.id}`,
    label: ROMAN[step.position - 1] ?? String(step.position),
    aria: t('live.wayward.stepAria', { position: step.position }),
    detail: t('live.wayward.stepDetail', { position: step.position }),
    regionIds: step.regionIds,
    current: step.current,
    next: step.next,
    tone: step.current ? 'active' : step.next ? 'next' : 'idle',
    occupied: step.occupied,
  }
}

function tierStep(tier: NemesisLiveTier): TrackStepVm {
  const label = tierLabel(tier.id)
  const effect = tierEffect(tier.id)
  const flags = tier.active ? t('live.queen.tierFlag.current') : ''
  return {
    key: `tier:${tier.id}`,
    label,
    aria: t('live.queen.tierAria', { tier: label, effect, flags }),
    detail: t('live.queen.tierDetail', { tier: label, effect, flags }),
    regionIds: tier.regionIds,
    current: tier.active,
    next: false,
    tone: tier.active && tier.loses ? 'danger' : tier.active ? 'active' : 'idle',
    occupied: tier.active,
  }
}

const tracks = computed<TrackVm[]>(() => {
  const preview = props.preview
  switch (preview.mechanic) {
    case 'terror':
      return [
        {
          id: 'armor',
          label: props.projected
            ? t('live.terror.armorTitle')
            : t('live.terror.armorTrackLabel', { cost: preview.placementCost, aether: preview.aether }),
          steps: preview.armorSteps.map(armorStep),
        },
        {
          id: 'worldsplitter',
          label: t('live.terror.worldsplitterTitle'),
          steps: preview.worldsplitterSteps.map(worldsplitterStep),
        },
      ]
    case 'blight':
      return [{
        id: 'blight',
        label: t('live.blight.trackTitle'),
        steps: preview.steps.map(blightStep),
      }]
    case 'wayward':
      return [{
        id: 'wayward',
        label: t('live.wayward.trackTitle'),
        steps: preview.steps.map(waywardStep),
      }]
    case 'queen':
      return [{
        id: 'swarm',
        label: t('live.queen.trackTitle'),
        steps: preview.tiers.map(tier => tierStep(tier)),
      }]
    default:
      return []
  }
})

const flatSteps = computed(() => tracks.value.flatMap(track => track.steps))

const defaultDetail = computed(() => {
  const preview = props.preview
  if (preview.mechanic === 'queen') {
    const lines = [t('live.queen.split', { cost: preview.splitCost })]
    if (preview.huskHealsOnTurnEnd) lines.push(t('live.queen.healEffect'))
    if (preview.broodwombInPlay) lines.push(t('live.queen.broodwomb'))
    if (preview.increased) lines.push(t('live.queen.increased'))
    return lines.join(separator.value)
  }
  if (preview.mechanic === 'horde') {
    const present = ['orp', 'yud', 'zom'].filter(id => (preview.troggsByTag[id] ?? 0) > 0)
    if (present.length > 0) {
      return present.map(id => mk(`live.horde.effect.${id}`)).join(separator.value)
    }
    return ''
  }
  if (preview.mechanic === 'terror') {
    return preview.armorEffectsSuppressed ? t('live.terror.armorSuppressed') : ''
  }
  if (preview.mechanic === 'blight') return t('live.detail.tapHint')
  if (preview.mechanic === 'wayward') return t('live.detail.tapHint')
  return ''
})

const detailText = computed(() => {
  const selected = flatSteps.value.find(step => step.key === selectedKey.value)
  return selected?.detail ?? defaultDetail.value
})

function onStepClick(step: TrackStepVm) {
  const wasSelected = selectedKey.value === step.key
  selectedKey.value = wasSelected ? null : step.key
  emit('focusRegions', wasSelected ? [] : step.regionIds)
  if (!wasSelected && step.action?.enabled) emit('placeRegion', step.action.regionId)
}

const buyText = computed(() => {
  const preview = props.preview
  if (preview.mechanic === 'gluttons' && preview.topCardId) {
    return t('live.buyTop', { card: displayCardName(preview.topCardId) })
  }
  if (preview.mechanic === 'timeless' && preview.topCardId) {
    return t('live.buyTop', { card: displayCardName(preview.topCardId) })
  }
  return props.buyActionLabel ?? ''
})

const showBuy = computed(() => {
  const mechanic = props.preview.mechanic
  if (!props.buyActionLabel) return false
  if (mechanic === 'gluttons') return props.preview.mechanic === 'gluttons' && props.preview.devoured > 0
  if (mechanic === 'timeless') return props.preview.mechanic === 'timeless' && !!props.preview.topCardId
  return false
})

watch(() => props.preview.nemesisType, () => {
  selectedKey.value = null
  emit('focusRegions', [])
})

watch(() => props.preview.mechanic, () => {
  selectedKey.value = null
})
</script>

<template>
  <section
    class="nemesis-live"
    :data-nemesis-live="preview.mechanic"
    :data-live-danger="danger ? 'true' : undefined"
    :data-nemesis-live-projected="projected ? 'true' : undefined"
    :aria-label="t('live.aria', { name: nemesisName })"
    @click.stop
  >
    <header class="nemesis-live-head">
      <span class="nemesis-live-title">{{ t('live.title') }}</span>
      <span class="nemesis-live-kind">{{ mk(`live.mechanic.${preview.mechanic}`) }}</span>
    </header>
    <div class="nemesis-live-stats">
      <span
        v-for="stat in stats"
        :key="stat.id"
        class="nemesis-live-chip"
        :class="`is-${stat.tone}`"
        :data-live-stat="stat.id"
      >{{ stat.text }}</span>
    </div>
    <div v-if="forecastLines.length > 0" class="nemesis-live-forecast" :class="{ 'is-danger': danger }" data-live-forecast>
      <div class="nemesis-live-forecast-label">{{ t('live.nextUnleash') }}</div>
      <div v-for="(line, index) in forecastLines" :key="index" class="nemesis-live-line">{{ line }}</div>
    </div>
    <div v-if="tracks.length > 0" class="nemesis-live-tracks">
      <div v-for="track in tracks" :key="track.id" class="nemesis-live-track" role="group" :aria-label="track.label">
        <div class="nemesis-live-track-label">{{ track.label }}</div>
        <div class="nemesis-live-track-steps">
          <button
            v-for="step in track.steps"
            :key="step.key"
            type="button"
            class="nemesis-live-step"
            :class="[
              `is-${step.tone}`,
              { 'is-current': step.current, 'is-next': step.next, 'is-selected': selectedKey === step.key },
            ]"
            :aria-pressed="selectedKey === step.key"
            :aria-label="step.aria"
            :aria-disabled="step.action && !step.action.enabled ? 'true' : undefined"
            :data-live-step="step.key"
            :data-live-region="step.regionIds.join(' ')"
            @click="onStepClick(step)"
          >
            <span class="nemesis-live-step-label">{{ step.label }}</span>
            <span v-if="step.action" class="nemesis-live-step-cost">{{ step.action.cost }}◇</span>
          </button>
        </div>
      </div>
    </div>
    <p v-if="detailText" class="nemesis-live-detail" role="status" aria-live="polite" data-live-detail>
      {{ detailText }}
    </p>
    <button
      v-if="showBuy && buyActionLabel"
      type="button"
      class="nemesis-live-buy"
      :disabled="!buyActionEnabled"
      data-live-buy
      @click="emit('buySpecific')"
    >{{ buyText }}</button>
  </section>
</template>
