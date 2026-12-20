<script setup lang="ts">
import { computed } from 'vue'
import type { NemesisSubBoardToken } from '@engine/types'
import type { SubBoardAnchor, SubBoardLayoutDocument, SubBoardRegion } from './sub-board-layout'

import { useI18n } from '../i18n'
import type { SwarmMessageKey } from '../i18n/messages/swarm'

const { t } = useI18n()

function swarmText(key: SwarmMessageKey, params: Record<string, string | number> = {}): string {
  return t(key, params)
}
const props = withDefaults(defineProps<{
  imageUrl: string
  layout: SubBoardLayoutDocument
  tokens: NemesisSubBoardToken[]
  availableRegionIds: string[]
  selectableRegionIds?: string[]
  tokenImageUrl: (tokenId: string) => string | undefined
  damageTargetIds?: string[]
  assignedDamage?: Record<string, number>
  highlightedRegionIds?: string[]
}>(), {
  selectableRegionIds: () => [],
  damageTargetIds: () => [],
  assignedDamage: () => ({}),
  highlightedRegionIds: () => [],
})

const emit = defineEmits<{
  activate: [regionId: string]
  selectRegion: [regionId: string]
  preview: []
  selectTarget: [targetId: string]
  removeTarget: [targetId: string]
}>()

const anchorsByRegion = computed(() => new Map(props.layout.anchors.map(anchor => [anchor.regionId, anchor])))
const regionsById = computed(() => new Map(props.layout.regions.map(region => [region.id, region])))
const available = computed(() => new Set(props.availableRegionIds))
const selectable = computed(() => new Set(props.selectableRegionIds))
const damageTargets = computed(() => new Set(props.damageTargetIds))
const highlightedRegions = computed(() => new Set(props.highlightedRegionIds))
const huskCount = computed(() => props.tokens.filter(token => token.tokenId === 'husk').length)
const showHuskCount = computed(() => props.layout.boardId.startsWith('carapace-queen') ||
  props.tokens.some(token => token.tokenId === 'husk'))
const huskCountAria = computed(() => swarmText('swarm.huskCountAria', {
  count: huskCount.value,
  max: props.layout.regions.length,
}))

function regionStyle(region: SubBoardRegion) {
  return {
    left: `${region.x}%`,
    top: `${region.y}%`,
    width: `${region.width}%`,
    height: `${region.height}%`,
  }
}

function tokenAnchor(token: NemesisSubBoardToken): SubBoardAnchor | undefined {
  return anchorsByRegion.value.get(token.regionId)
}

function tokenStyle(token: NemesisSubBoardToken) {
  const anchor = tokenAnchor(token)
  if (!anchor) return { display: 'none' }
  let centerX = anchor.x
  let centerY = anchor.y
  const region = regionsById.value.get(anchor.regionId)
  if (region) {
    const regionCenterX = region.x + region.width / 2
    const regionCenterY = region.y + region.height / 2
    // Some layouts store a top-left token box centered inside its region.
    const topLeftAligned = Math.abs(anchor.x + anchor.tokenSize.width / 2 - regionCenterX) < 0.5 &&
      Math.abs(anchor.y + anchor.tokenSize.height / 2 - regionCenterY) < 0.5
    if (topLeftAligned) {
      centerX += anchor.tokenSize.width / 2
      centerY += anchor.tokenSize.height / 2
    }
  }
  return {
    left: `${centerX}%`,
    top: `${centerY}%`,
    width: `${anchor.tokenSize.width}%`,
    height: `${anchor.tokenSize.height}%`,
  }
}

function tokenTargetId(token: NemesisSubBoardToken): string {
  return `sub-board:${token.instanceId}`
}

function tokenName(token: NemesisSubBoardToken): string {
  if (token.tokenId === 'terror') return t('subBoard.terror')
  if (token.tokenId === 'nemesis') return t('subBoard.nemesis')
  return token.tokenId
}

function tokenAlt(token: NemesisSubBoardToken): string {
  return t('nemesis.tokenAlt', { name: tokenName(token) })
}

function tokenAccessibleLabel(token: NemesisSubBoardToken): string {
  const parts = [tokenAlt(token)]
  if (token.lifeTokens != null) parts.push(t('nemesis.life', { count: token.lifeTokens }))
  if (isDamageTarget(token)) parts.push(t('damage.allocateTitle'))
  return parts.join(', ')
}

function isDamageTarget(token: NemesisSubBoardToken): boolean {
  return damageTargets.value.has(tokenTargetId(token))
}

function assignedDamage(token: NemesisSubBoardToken): number {
  return props.assignedDamage[tokenTargetId(token)] ?? 0
}

function onTokenClick(event: MouseEvent, token: NemesisSubBoardToken) {
  if (!isDamageTarget(token)) return
  event.stopPropagation()
  emit('selectTarget', tokenTargetId(token))
}

function onTokenRemove(event: MouseEvent, token: NemesisSubBoardToken) {
  if (assignedDamage(token) <= 0) return
  event.preventDefault()
  event.stopPropagation()
  emit('removeTarget', tokenTargetId(token))
}

function onRegionClick(event: MouseEvent, regionId: string) {
  if (selectable.value.has(regionId)) {
    event.stopPropagation()
    emit('selectRegion', regionId)
    return
  }
  if (!available.value.has(regionId)) return
  event.stopPropagation()
  emit('activate', regionId)
}
</script>

<template>
  <section class="nemesis-sub-board" :aria-label="t('subBoard.title')" :style="{ '--sub-board-ratio': layout.imageSize.width / layout.imageSize.height }" @click="emit('preview')">
    <img class="nemesis-sub-board-image" :src="imageUrl" :alt="layout.boardName" draggable="false" />
    <div
      v-if="showHuskCount"
      class="nemesis-sub-board-count"
      role="status"
      aria-live="polite"
      data-sub-board-token-count="husk"
      :data-husk-count="huskCount"
      :aria-label="huskCountAria"
    >
      <span class="nemesis-sub-board-count-label">{{ swarmText('swarm.huskCount') }}</span>
      <strong class="nemesis-sub-board-count-value">{{ huskCount }}</strong>
      <span class="nemesis-sub-board-count-max">/ {{ layout.regions.length }}</span>
    </div>
    <button
      v-for="region in layout.regions"
      :key="region.id"
      type="button"
      class="nemesis-sub-board-region"
      :class="{
        'is-available': available.has(region.id),
        'is-selectable': selectable.has(region.id),
        'is-track-highlight': highlightedRegions.has(region.id),
        'game-highlight': available.has(region.id) || selectable.has(region.id),
        'game-highlight--available': available.has(region.id),
        'game-highlight--choice': selectable.has(region.id),
      }"
      :style="regionStyle(region)"
      :data-sub-board-region="region.id"
      :data-track-highlight="highlightedRegions.has(region.id) ? 'true' : undefined"
      :aria-disabled="!available.has(region.id) && !selectable.has(region.id)"
      :aria-label="region.label"
      @click="onRegionClick($event, region.id)"
    />
    <div
      v-for="token in tokens"
      :key="token.instanceId"
      class="nemesis-sub-board-token-anchor"
      :class="{ 'has-assigned-damage': assignedDamage(token) > 0 }"
      :style="tokenStyle(token)"
    >
      <button
        type="button"
        class="nemesis-sub-board-token-control"
        :class="{
          'is-targetable': isDamageTarget(token),
          'damage-target': isDamageTarget(token),
          'game-highlight--choice': isDamageTarget(token),
        }"
        :data-damage-target="tokenTargetId(token)"
        :data-sub-board-token-id="token.tokenId"
        :data-sub-board-region-id="token.regionId"
        :aria-label="tokenAccessibleLabel(token)"
        :aria-disabled="!isDamageTarget(token)"
        @click="onTokenClick($event, token)"
        @contextmenu.prevent.stop="onTokenRemove($event, token)"
      >
        <img
          class="nemesis-sub-board-token"
          :class="{ 'nemesis-sub-board-token--terror': token.tokenId === 'terror' }"
          :src="tokenImageUrl(token.tokenId)"
          :alt="tokenAlt(token)"
          draggable="false"
        />
        <span
          v-if="token.lifeTokens != null"
          class="nemesis-sub-board-token-life"
          :aria-label="t('nemesis.life', { count: token.lifeTokens })"
        >{{ token.lifeTokens }}</span>
        <span
          v-if="assignedDamage(token) > 0"
          class="damage-allocation-badge"
          :aria-label="t('nemesis.damageAssigned', { count: assignedDamage(token) })"
        >−{{ assignedDamage(token) }}</span>
      </button>
      <button
        v-if="assignedDamage(token) > 0"
        type="button"
        class="touch-remove-damage"
        data-touch-remove-damage
        :data-remove-damage-target="tokenTargetId(token)"
        :aria-label="t('touch.removeDamage', { name: tokenName(token) })"
        @click="onTokenRemove($event, token)"
        @contextmenu.prevent.stop
      >−</button>
    </div>
  </section>
</template>

<style scoped>
.nemesis-sub-board-count {
  position: absolute;
  top: 1.5%;
  left: 50%;
  z-index: 4;
  display: flex;
  align-items: baseline;
  gap: 5px;
  padding: 2px 10px;
  border: 1px solid rgba(255, 255, 255, .35);
  border-radius: 999px;
  background: rgba(20, 28, 42, .84);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}
.nemesis-sub-board-count-value { font-size: 16px; font-weight: 900; }
.nemesis-sub-board-count-max { opacity: .8; font-size: 12px; }
.nemesis-sub-board-token-anchor {
  position: absolute;
  z-index: 2;
  transform: translate(-50%, -50%);
  transition: left .25s ease, top .25s ease;
}
.nemesis-sub-board-token-anchor.has-assigned-damage { z-index: 6; }
.nemesis-sub-board-token-anchor .nemesis-sub-board-token {
  position: static;
  width: 100%;
  height: 100%;
  transform: none;
  pointer-events: none;
}
.nemesis-sub-board-token-control {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  pointer-events: none;
  transition: border-color .12s ease, box-shadow .12s ease;
}
.nemesis-sub-board-token-control.is-targetable {
  pointer-events: auto;
  cursor: pointer;
  border-color: var(--game-highlight-color, #f2c14e);
  box-shadow: 0 0 0 2px rgba(242, 193, 78, .55), 0 0 14px rgba(242, 193, 78, .65);
}
.nemesis-sub-board-token-control.is-targetable:hover {
  box-shadow: 0 0 0 3px rgba(242, 193, 78, .7), 0 0 18px rgba(242, 193, 78, .85);
}
.nemesis-sub-board-token-life {
  position: absolute;
  right: 4px;
  bottom: 4px;
  display: grid;
  place-items: center;
  min-width: 24px;
  height: 24px;
  padding: 0 4px;
  border: 2px solid #fff;
  border-radius: 999px;
  background: #2c3e57;
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  line-height: 1;
  pointer-events: none;
}
.nemesis-sub-board-token-control .damage-allocation-badge {
  top: 4px;
  right: 4px;
}
.touch-remove-damage { display: none; }
@media (hover: none), (pointer: coarse), (max-width: 840px) {
  .touch-remove-damage {
    display: grid;
    position: absolute;
    top: 0;
    left: 0;
    z-index: 6;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border: 2px solid #fff;
    border-radius: 999px;
    background: #c9363e;
    color: #fff;
    font: inherit;
    font-size: 22px;
    font-weight: 900;
    line-height: 1;
    cursor: pointer;
    touch-action: manipulation;
  }
  .touch-remove-damage:active {
    filter: brightness(.85);
  }
}
</style>
