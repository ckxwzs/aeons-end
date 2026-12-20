<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { getCard } from '@engine/data'
import type { NemesisDifficulty } from '@engine/types'
import { displayCardName, displayNemesisName, displayNemesisSpecificDeckLabel, displayNemesisSpecificDiscardLabel } from '../../i18n/display'
import { useI18n } from '../../i18n'
import { nemesisMatImageUrl, nemesisSpecificDeckBackUrl, nemesisTokenImageUrl, playerCardBackUrl } from '../../card-images'
import { getNemesisPresentation } from '../../game/nemesis-presentation'
import NemesisSubBoard from '../NemesisSubBoard.vue'
import NemesisArea from '../NemesisArea.vue'
import NemesisLiveMechanics from '../NemesisLiveMechanics.vue'
import NemesisMatPanel from '../nemesis/NemesisMatPanel.vue'
import NemesisHpTrack from '../nemesis/NemesisHpTrack.vue'
import { buildProjectedLivePreview } from '../nemesis/projected-live-preview'
import { BATTLE_BOARD_ADAPTER_KEY } from '../../game/battle-board/adapter'
import BattleCard from './BattleCard.vue'
import type { NemesisSubBoardToken } from '@engine/types'
import {
  useBoardText,
  type BoardActionEntry,
  type BoardNemesis,
  type BoardSubBoardAllocation,
  type BoardZoomTarget,
  type OnlineSubBoardToken,
} from './types'

const props = defineProps<{
  nemesis: BoardNemesis
  graveholdHp: number
  graveholdMaxHp?: number
  disabled: boolean
  powerDiscardByPosition: Record<number, BoardActionEntry>
  minionDecideByPosition: Record<number, BoardActionEntry[]>
  nemesisDecideEntries: BoardActionEntry[]
  graveholdDecideEntries: BoardActionEntry[]
  subBoardTokens: OnlineSubBoardToken[]
  subBoardRegionEntries: Record<string, BoardActionEntry>
  subBoardTokenEntries: Record<string, BoardActionEntry[]>
  subBoardAllocations: Record<string, BoardSubBoardAllocation>
  minionAllocations: Record<number, BoardSubBoardAllocation>
  nemesisAllocation?: BoardSubBoardAllocation
  graveholdAllocation?: BoardSubBoardAllocation
  specificPurchase?: string
  buySpecificEntry?: BoardActionEntry
}>()

const emit = defineEmits<{
  (event: 'act', entry: BoardActionEntry): void
  (event: 'zoom', target: BoardZoomTarget): void
}>()

const { t, locale } = useI18n()
const bt = useBoardText()
const board = inject(BATTLE_BOARD_ADAPTER_KEY, null)
const isLocal = computed(() => board?.mode === 'local')

const DIFFICULTIES = new Set<NemesisDifficulty>(['beginner', 'standard', 'increased', 'extinction'])

const nemesisName = computed(() => {
  const type = props.nemesis.type
  if (!type) return t('online.unknownPlayer')
  try {
    return displayNemesisName(type, locale.value)
  } catch {
    return t('online.unknownPlayer')
  }
})
const matUrl = computed(() => nemesisMatImageUrl(props.nemesis.type, 'front'))
const hpMax = computed(() => {
  const maxHp = props.nemesis.maxHp
  return typeof maxHp === 'number' && maxHp > 0 ? maxHp : Math.max(1, props.nemesis.hp)
})
const graveholdMax = computed(() => {
  const maxHp = props.graveholdMaxHp
  return typeof maxHp === 'number' && maxHp > 0 ? maxHp : Math.max(1, props.graveholdHp)
})
const difficulty = computed<NemesisDifficulty | undefined>(() => {
  const value = props.nemesis.difficulty
  return value && DIFFICULTIES.has(value as NemesisDifficulty) ? value as NemesisDifficulty : undefined
})
const presentation = computed(() => getNemesisPresentation(props.nemesis.type, difficulty.value))
const livePreview = computed(() => {
  const preview = buildProjectedLivePreview(props.nemesis, props.specificPurchase)
  if (!preview) return null
  if (preview.mechanic !== 'terror') return preview
  return {
    ...preview,
    armorSteps: preview.armorSteps.map(step => ({
      ...step,
      action: step.action
        ? {
            ...step.action,
            enabled: !step.occupied && Boolean(props.subBoardRegionEntries[step.id]),
          }
        : undefined,
    })),
  }
})
const trackHighlightRegionIds = ref<string[]>([])
function onLiveFocusRegions(regionIds: string[]) {
  trackHighlightRegionIds.value = regionIds
}
function onLivePlaceRegion(regionId: string) {
  const entry = props.subBoardRegionEntries[regionId]
  if (entry) emit('act', entry)
}
function onLiveBuySpecific() {
  if (props.buySpecificEntry) emit('act', props.buySpecificEntry)
}
watch(() => [props.nemesis.type, props.nemesis.difficulty] as const, () => {
  trackHighlightRegionIds.value = []
})

const subBoard = computed(() => {
  const sub = presentation.value.subBoard
  if (!sub.enabled || !sub.imageUrl || !sub.layout) return null
  return { imageUrl: sub.imageUrl, layout: sub.layout, aspectRatio: sub.aspectRatio || 1 }
})

const displayTokens = computed<NemesisSubBoardToken[]>(() =>
  props.subBoardTokens.map((token, index) => ({
    instanceId: `online-token-${index}-${token.tokenId}-${token.regionId}`,
    tokenId: token.tokenId,
    regionId: token.regionId,
    lifeTokens: token.lifeTokens,
    maxLifeTokens: token.maxLifeTokens,
  })),
)
const selectableRegionIds = computed(() => Object.keys(props.subBoardRegionEntries))
const counters = computed(() => Object.entries(props.nemesis.counters ?? {})
  .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])))
const setAsideCards = computed(() => props.nemesis.setAsideCards ?? [])

function entriesKey(token: { tokenId: string; regionId: string }): string {
  return `${token.tokenId}@${token.regionId}`
}

function tokenEntriesFor(token: { tokenId: string; regionId: string }): BoardActionEntry[] {
  return props.subBoardTokenEntries[entriesKey(token)] ?? []
}

function tokenAllocationFor(token: { tokenId: string; regionId: string }): BoardSubBoardAllocation | undefined {
  return props.subBoardAllocations[entriesKey(token)]
}

function tokenIsTarget(token: { tokenId: string; regionId: string }): boolean {
  const allocation = tokenAllocationFor(token)
  return tokenEntriesFor(token).length > 0 || Boolean(allocation?.add || allocation?.remove)
}

const damageTargetIds = computed(() => displayTokens.value
  .filter((token) => tokenIsTarget(token))
  .map((token) => `sub-board:${token.instanceId}`))

const subBoardAssignedDamage = computed<Record<string, number>>(() => {
  const assigned: Record<string, number> = {}
  for (const token of displayTokens.value) {
    const amount = tokenAllocationFor(token)?.amount ?? 0
    if (amount > 0) assigned[`sub-board:${token.instanceId}`] = amount
  }
  return assigned
})

function tokenImageUrl(tokenId: string): string | undefined {
  return nemesisTokenImageUrl(props.nemesis.type, tokenId)
}

function onSelectRegion(regionId: string) {
  const entry = props.subBoardRegionEntries[regionId]
  if (entry) emit('act', entry)
}

function tokenFromTargetId(targetId: string) {
  return displayTokens.value.find((candidate) => `sub-board:${candidate.instanceId}` === targetId)
}

function onSelectToken(targetId: string) {
  const token = tokenFromTargetId(targetId)
  if (!token) return
  const allocation = tokenAllocationFor(token)
  if (allocation?.add) {
    emit('act', allocation.add)
    return
  }
  const entry = tokenEntriesFor(token)[0]
  if (entry) {
    emit('act', entry)
    return
  }
  if (allocation?.remove) emit('act', allocation.remove)
}

function onRemoveToken(targetId: string) {
  const token = tokenFromTargetId(targetId)
  if (!token) return
  const removal = tokenAllocationFor(token)?.remove
  if (removal) emit('act', removal)
}

const playArea = computed(() => (Array.isArray(props.nemesis.playArea) ? props.nemesis.playArea : []))
const specificDeckCount = computed(() => props.nemesis.specificDeckCount)
const specificDiscardCount = computed(() => props.nemesis.specificDiscardCount)
const specificDeckTitle = computed(() => {
  try {
    return displayNemesisSpecificDeckLabel(props.nemesis.type, presentation.value.specificDeck.label, locale.value)
  } catch {
    return bt('onlineBoard.specificPile')
  }
})
const specificDiscardTitle = computed(() => {
  try {
    return displayNemesisSpecificDiscardLabel(props.nemesis.type, presentation.value.specificDiscard.label)
  } catch {
    return bt('onlineBoard.specificDiscard')
  }
})
const specificDeckLabel = computed(() => {
  const count = specificDeckCount.value
  if (typeof count !== 'number') return undefined
  if (props.nemesis.type === 'horde_crone') return t('online.troggDeck', { count })
  if (props.nemesis.type === 'blight_lord') return t('online.taintedJadeCount', { count })
  return bt('onlineBoard.specificDeckCount', { label: specificDeckTitle.value, count })
})
const specificDiscardLabel = computed(() => {
  const count = specificDiscardCount.value
  if (typeof count !== 'number') return undefined
  if (props.nemesis.type === 'horde_crone') return t('online.troggDiscard', { count })
  return bt('onlineBoard.specificDiscardCount', { label: specificDiscardTitle.value, count })
})
const specificBackUrl = computed(() => nemesisSpecificDeckBackUrl(props.nemesis.type))

function counterLabel(name: string): string {
  if (name === 'fury') return bt('onlineBoard.counter.fury')
  if (name === 'nemesis') return bt('onlineBoard.counter.nemesis')
  if (name === 'unleash') return bt('onlineBoard.counter.unleash')
  return name
}

function counterImageUrl(name: string): string | undefined {
  return nemesisTokenImageUrl(props.nemesis.type, name)
}

function allocationAmount(allocation: BoardSubBoardAllocation | undefined): number {
  return allocation?.amount ?? 0
}

function allocationButtonLabel(entry: BoardActionEntry): string {
  if (entry.answerKind === 'allocate_divided_damage') {
    return entry.answer?.action === 'remove'
      ? bt('onlineBoard.removeDamageShort')
      : bt('onlineBoard.addDamageShort')
  }
  return bt('onlineBoard.selectTarget')
}

function safeCardName(cardId: string | undefined): string {
  if (!cardId || cardId === 'unknown') return t('online.hiddenCard')
  try {
    return displayCardName(cardId, locale.value) || t('online.unknownCard')
  } catch {
    return t('online.unknownCard')
  }
}

function isMinionCard(cardId: string): boolean {
  try {
    return getCard(cardId).type === 'minion'
  } catch {
    return false
  }
}

function cardPosition(card: { position?: number }, index: number): number {
  return typeof card.position === 'number' ? card.position : index + 1
}

function powerDiscard(position: number): BoardActionEntry | undefined {
  return props.powerDiscardByPosition[position]
}

function decideEntries(position: number): BoardActionEntry[] {
  return props.minionDecideByPosition[position] ?? []
}

const MINION_TAG_KEYS = {
  hybrid: 'online.minionTag.hybrid',
  trogg: 'online.minionTag.trogg',
} as const

function minionTagLabel(tag: string): string {
  const key = MINION_TAG_KEYS[tag as keyof typeof MINION_TAG_KEYS]
  if (key) return t('online.minionTag', { tag: t(key) })
  try {
    return t('online.minionTag', { tag: displayCardName(tag, locale.value) })
  } catch {
    return t('online.minionTag', { tag })
  }
}

function onZoomMat() {
  const imageUrl = matUrl.value
  if (!imageUrl) return
  emit('zoom', { imageUrl, alt: nemesisName.value, title: nemesisName.value })
}

function onZoomCard(cardId: string) {
  const name = safeCardName(cardId)
  emit('zoom', { cardId, alt: name, title: name })
}

function onZoomSpecific() {
  const cardId = props.specificPurchase
  if (cardId) {
    const name = safeCardName(cardId)
    emit('zoom', { cardId, alt: name, title: name })
    return
  }
  emit('zoom', {
    imageUrl: specificBackUrl.value || playerCardBackUrl(),
    alt: specificDeckTitle.value,
    title: specificDeckTitle.value,
  })
}
</script>

<template>
  <div v-if="isLocal" class="game-top-area top-main" data-battle-nemesis data-battle-nemesis-local>
    <NemesisArea />
  </div>
  <section v-else class="ob-panel ob-nemesis" :aria-label="t('online.nemesis')" data-online-nemesis data-battle-nemesis>
    <div class="ob-panel__title">{{ nemesisName }}</div>
    <div class="ob-nemesis__body">
      <div class="ob-nemesis__mat">
        <NemesisMatPanel
          :image-url="matUrl"
          :name="nemesisName"
          :alt="nemesisName"
          :button-label="bt('onlineBoard.zoomPreview')"
          frame-class="ob-nemesis__mat-frame"
          button-class="ob-mat-button"
          fallback-class="ob-mage-mat__fallback"
          @activate="onZoomMat"
        >
          <template #overlay>
            <button
              type="button"
              class="ob-card__zoom"
              data-online-zoom
              :aria-label="bt('onlineBoard.zoomPreview')"
              :title="bt('onlineBoard.zoomPreview')"
              @click.stop="onZoomMat"
            >
              <span aria-hidden="true">⤢</span>
            </button>
          </template>
        </NemesisMatPanel>
        <NemesisHpTrack
          class="ob-hp-track"
          kind="nemesis"
          :label="t('online.nemesisLife')"
          :hp="nemesis.hp"
          :max-hp="hpMax"
          :ratio="nemesis.hp / hpMax"
        />
        <div v-if="nemesisDecideEntries.length || allocationAmount(nemesisAllocation) > 0" class="ob-card-actions">
          <span
            v-if="allocationAmount(nemesisAllocation) > 0"
            class="ob-token ob-token--damage"
            data-online-assigned-damage
            :aria-label="bt('onlineBoard.assignedDamage', { count: allocationAmount(nemesisAllocation) })"
          >-{{ allocationAmount(nemesisAllocation) }}</span>
          <button
            v-for="entry in nemesisDecideEntries"
            :key="entry.key"
            type="button"
            class="ob-chip ob-chip--action"
            data-online-action="decide"
            :data-online-answer-kind="entry.answerKind"
            :disabled="disabled"
            :title="entry.label"
            :aria-label="entry.label"
            @click="emit('act', entry)"
          >
            {{ allocationButtonLabel(entry) }}
          </button>
        </div>
      </div>

      <div class="ob-nemesis__board">
        <div class="ob-nemesis__upper">
          <div
            v-if="subBoard"
            class="ob-subboard"
            :style="{ aspectRatio: subBoard.aspectRatio }"
          >
            <NemesisSubBoard
              :image-url="subBoard.imageUrl"
              :layout="subBoard.layout"
              :tokens="displayTokens"
              :available-region-ids="[]"
              :selectable-region-ids="selectableRegionIds"
              :token-image-url="tokenImageUrl"
              :damage-target-ids="damageTargetIds"
              :assigned-damage="subBoardAssignedDamage"
              :highlighted-region-ids="trackHighlightRegionIds"
              @select-region="onSelectRegion"
              @select-target="onSelectToken"
              @remove-target="onRemoveToken"
            />
          </div>
          <div v-if="typeof specificDeckCount === 'number' || typeof specificDiscardCount === 'number' || Boolean(specificPurchase) || Boolean(buySpecificEntry)" class="ob-nemesis__piles">
            <div v-if="typeof specificDeckCount === 'number' || Boolean(specificPurchase) || Boolean(buySpecificEntry)" class="ob-pile-slot" data-online-specific-deck>
              <BattleCard
                v-if="specificPurchase"
                :card-id="specificPurchase"
                size="pile"
                :image-alt="safeCardName(specificPurchase)"
                @zoom="onZoomSpecific"
              />
              <BattleCard
                v-else
                :image-url="specificBackUrl"
                size="pile"
                :image-alt="specificDeckTitle"
                :title="specificDeckTitle"
                @zoom="onZoomSpecific"
              />
              <span v-if="typeof specificDeckCount === 'number'" class="ob-pile__count" data-online-specific-deck-count>{{ specificDeckCount }}</span>
              <span class="ob-pile__label">{{ specificDeckLabel ?? specificDeckTitle }}</span>
              <button
                v-if="buySpecificEntry"
                type="button"
                class="ob-chip ob-chip--action ob-pile-slot__action"
                data-online-action="buySpecific"
                :disabled="disabled"
                :title="buySpecificEntry.label"
                :aria-label="buySpecificEntry.label"
                @click="emit('act', buySpecificEntry)"
              >
                {{ buySpecificEntry.label }}
              </button>
            </div>
            <div v-if="typeof specificDiscardCount === 'number'" class="ob-pile-slot" data-online-specific-discard>
              <BattleCard
                :image-url="specificBackUrl"
                size="pile"
                :image-alt="specificDeckTitle"
                :title="specificDeckTitle"
                @zoom="onZoomSpecific"
              />
              <span class="ob-pile__count">{{ specificDiscardCount }}</span>
              <span class="ob-pile__label">{{ specificDiscardLabel }}</span>
            </div>
          </div>
        </div>

        <div v-if="livePreview" class="ob-nemesis__live">
          <NemesisLiveMechanics
            :preview="livePreview"
            projected
            :buy-action-label="buySpecificEntry?.label"
            :buy-action-enabled="!disabled && Boolean(buySpecificEntry)"
            @place-region="onLivePlaceRegion"
            @buy-specific="onLiveBuySpecific"
            @focus-regions="onLiveFocusRegions"
          />
        </div>

        <div v-if="setAsideCards.length" class="ob-nemesis__set-aside" data-online-set-aside>
          <div
            v-for="(card, index) in setAsideCards"
            :key="`set-aside-${card.cardId}-${index}`"
            class="ob-nemesis-card-wrap"
            :data-online-set-aside-card="card.cardId"
          >
            <div class="ob-nemesis-card">
              <BattleCard
                :card-id="card.cardId"
                size="mini"
                :image-alt="safeCardName(card.cardId)"
                @zoom="onZoomCard(card.cardId)"
              />
              <span class="ob-nemesis-card__name">{{ safeCardName(card.cardId) }}</span>
            </div>
          </div>
        </div>

        <div class="ob-nemesis__play" :aria-label="t('online.nemesisPlayArea')" data-online-nemesis-play>
          <div
            v-for="(card, index) in playArea"
            :key="`${card.cardId}-${index}`"
            class="ob-nemesis-card-wrap"
            :class="{ 'is-minion': isMinionCard(card.cardId) }"
            :data-online-nemesis-card="card.cardId"
            :data-online-minion-card="isMinionCard(card.cardId) ? card.cardId : undefined"
          >
            <div class="ob-nemesis-card">
              <BattleCard
                :card-id="card.cardId"
                size="mini"
                :image-alt="safeCardName(card.cardId)"
                @zoom="onZoomCard(card.cardId)"
              />
              <span v-if="card.lifeTokens" class="ob-token ob-token--life">
                {{ t('online.lifeTokens') }} {{ card.lifeTokens }}
              </span>
              <span v-if="card.powerTokens" class="ob-token ob-token--power">
                {{ t('online.powerTokens') }} {{ card.powerTokens }}
              </span>
              <span v-if="card.minionTag" class="ob-token" data-online-minion-tag>
                {{ minionTagLabel(card.minionTag) }}
              </span>
              <span
                v-if="allocationAmount(minionAllocations[cardPosition(card, index)]) > 0"
                class="ob-token ob-token--damage"
                data-online-assigned-damage
                :aria-label="bt('onlineBoard.assignedDamage', { count: allocationAmount(minionAllocations[cardPosition(card, index)]) })"
              >-{{ allocationAmount(minionAllocations[cardPosition(card, index)]) }}</span>
              <span class="ob-nemesis-card__name">{{ safeCardName(card.cardId) }}</span>
              <div v-if="card.underCards?.length" class="ob-nemesis-under-cards" data-online-under-cards>
                <BattleCard
                  v-for="(underCardId, underIndex) in card.underCards"
                  :key="`under-${index}-${underIndex}-${underCardId}`"
                  :card-id="underCardId"
                  size="mini"
                  :image-alt="safeCardName(underCardId)"
                  @zoom="onZoomCard(underCardId)"
                />
              </div>
            </div>
            <div
              v-if="decideEntries(cardPosition(card, index)).length || powerDiscard(index + 1)"
              class="ob-card-actions"
            >
              <button
                v-for="entry in decideEntries(cardPosition(card, index))"
                :key="entry.key"
                type="button"
                class="ob-chip ob-chip--action"
                data-online-action="decide"
                :data-online-answer-kind="entry.answerKind"
                :disabled="disabled"
                :title="entry.label"
                :aria-label="entry.label"
                @click="emit('act', entry)"
              >
                {{ allocationButtonLabel(entry) }}
              </button>
              <button
                v-if="powerDiscard(index + 1)"
                type="button"
                class="ob-chip ob-chip--action"
                data-online-action="discardPower"
                :disabled="disabled"
                :title="powerDiscard(index + 1)!.label"
                :aria-label="powerDiscard(index + 1)!.label"
                @click="emit('act', powerDiscard(index + 1)!)"
              >
                {{ bt('onlineBoard.discardPowerShort') }}
              </button>
            </div>
          </div>
          <p v-if="!playArea.length" class="ob-empty ob-empty--tiny">{{ t('online.noNemesisCards') }}</p>
        </div>

        <div class="ob-nemesis__infobar">
          <div v-if="counters.length" class="ob-nemesis__counters" data-online-nemesis-counters>
            <span
              v-for="[name, value] in counters"
              :key="name"
              class="ob-counter"
              :data-online-nemesis-counter="name"
            >
              <img
                v-if="counterImageUrl(name)"
                :src="counterImageUrl(name)"
                :alt="counterLabel(name)"
                draggable="false"
              />
              <span>{{ counterLabel(name) }}</span>
              <strong>{{ value }}</strong>
            </span>
          </div>
          <NemesisHpTrack
            class="ob-gravehold-track"
            kind="gravehold"
            :label="t('online.gravehold')"
            :hp="graveholdHp"
            :max-hp="graveholdMax"
            :ratio="graveholdHp / graveholdMax"
          />
          <span
            v-if="allocationAmount(graveholdAllocation) > 0"
            class="ob-token ob-token--damage"
            data-online-assigned-damage
            :aria-label="bt('onlineBoard.assignedDamage', { count: allocationAmount(graveholdAllocation) })"
          >-{{ allocationAmount(graveholdAllocation) }}</span>
          <button
            v-for="entry in graveholdDecideEntries"
            :key="entry.key"
            type="button"
            class="ob-chip ob-chip--action"
            data-online-action="decide"
            :data-online-answer-kind="entry.answerKind"
            :disabled="disabled"
            :title="entry.label"
            :aria-label="entry.label"
            @click="emit('act', entry)"
          >
            {{ allocationButtonLabel(entry) }}
          </button>
          <span class="ob-stat">{{ t('online.nemesisDeck') }}: {{ nemesis.deckCount }}</span>
          <span v-if="specificDeckLabel" class="ob-stat" data-online-specific-deck-label>{{ specificDeckLabel }}</span>
          <span v-if="specificDiscardLabel" class="ob-stat" data-online-specific-discard-label>{{ specificDiscardLabel }}</span>
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.ob-nemesis__live {
  min-width: 0;
}
.ob-nemesis__live :deep(.nemesis-live) {
  width: 100%;
  max-height: none;
  align-self: auto;
}
</style>
