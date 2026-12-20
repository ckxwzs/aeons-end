<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { cardImageUrl, cardThumbUrl, playerCardBackUrl } from '../card-images'
import { chunkCards } from '../game/pile-layout'
import { usePointerReorder } from '../game/usePointerReorder'
import { useI18n } from '../i18n'
import CardHoverPreview from './CardHoverPreview.vue'
import TouchReorderControls from './TouchReorderControls.vue'

const { t } = useI18n()

export interface CardSelectionItem {
  key: string
  cardId: string
  cardName: string
  groupKey: string
  groupLabel: string
  disabled?: boolean
  disabledReason?: string
  highlight?: 'required' | 'choice'
  faceDown?: boolean
  motionZone?: string
  motionOwnerId?: string
  motionInstanceId?: string
}

const props = defineProps<{
  choices: CardSelectionItem[]
  min: number
  max: number
  selectedKeys: string[]
  /** Render a small, fixed set of revealed cards at readable card size. */
  largeCards?: boolean
  /** Omit source labels when the decision prompt already describes the group. */
  groupLabels?: boolean
  /** Allow revealed candidates to be reordered by dragging. */
  reorderable?: boolean
}>()

const emit = defineEmits<{
  'update:selectedKeys': [keys: string[]]
  reorder: [keys: string[]]
  confirm: []
  skip: []
}>()

const groups = computed(() => {
  const grouped = new Map<string, { key: string; label: string; choices: CardSelectionItem[] }>()
  for (const choice of props.choices) {
    const group = grouped.get(choice.groupKey) ?? {
      key: choice.groupKey,
      label: choice.groupLabel,
      choices: [],
    }
    group.choices.push(choice)
    grouped.set(choice.groupKey, group)
  }
  return [...grouped.values()].map(group => ({
    ...group,
    rows: chunkCards(group.choices),
  }))
})

const { draggingKey, onPointerDown, consumeDragged } = usePointerReorder({
  getKeys: () => props.choices.map(choice => choice.key),
  reorder: keys => emit('reorder', keys),
  enabled: () => props.reorderable === true,
})

const activeKey = ref<string | null>(null)
const activeChoice = computed(() => props.choices.find(choice => choice.key === activeKey.value) ?? null)
const activeIndex = computed(() => props.choices.findIndex(choice => choice.key === activeKey.value))
const canMoveEarlier = computed(() => activeIndex.value > 0)
const canMoveLater = computed(() => activeIndex.value >= 0 && activeIndex.value < props.choices.length - 1)

function cardChoiceImageUrl(choice: CardSelectionItem): string | undefined {
  if (choice.faceDown) return playerCardBackUrl()
  return props.largeCards
    ? cardImageUrl(choice.cardId)
    : cardThumbUrl(choice.cardId) ?? cardImageUrl(choice.cardId)
}

function isSelected(key: string): boolean {
  return props.selectedKeys.includes(key)
}

function toggle(key: string): void {
  if (isSelected(key)) {
    emit('update:selectedKeys', props.selectedKeys.filter(selected => selected !== key))
    return
  }
  // A one-card decision behaves like a radio group: choosing another card
  // replaces the previous choice instead of requiring an extra deselect click.
  if (props.max === 1) {
    emit('update:selectedKeys', [key])
    return
  }
  if (props.selectedKeys.length >= props.max) return
  emit('update:selectedKeys', [...props.selectedKeys, key])
}

function toggleAfterClick(key: string): void {
  if (consumeDragged()) return
  if (props.reorderable) activeKey.value = key
  toggle(key)
}

function moveKey(key: string, offset: number, focusTarget: HTMLElement | null = null): void {
  const keys = props.choices.map(choice => choice.key)
  const from = keys.indexOf(key)
  const to = from + offset
  if (from < 0 || to < 0 || to >= keys.length) return
  const [moved] = keys.splice(from, 1)
  if (!moved) return
  keys.splice(to, 0, moved)
  activeKey.value = key
  emit('reorder', keys)
  if (focusTarget) nextTick(() => focusTarget.focus())
}

function onCardKeydown(event: KeyboardEvent, key: string): void {
  if (!props.reorderable) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const focusTarget = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  moveKey(key, event.key === 'ArrowLeft' ? -1 : 1, focusTarget)
}

function moveActive(offset: number): void {
  if (activeChoice.value) moveKey(activeChoice.value.key, offset)
}
</script>

<template>
  <div class="card-selection-panel" :class="{ 'large-cards': props.largeCards, 'no-group-labels': props.groupLabels === false, reorderable: props.reorderable }">
    <div v-if="props.reorderable" class="decision-card-zone decision-card-sort-zone">
      <span v-if="props.groupLabels !== false && groups[0]?.label" class="decision-card-zone-label">{{ groups[0].label }}</span>
      <div class="decision-card-rows">
        <TransitionGroup
          name="pointer-sort"
          tag="div"
          class="pointer-sort-row decision-card-sort-row"
          :class="{ 'is-dragging': draggingKey !== null }"
          :aria-label="t('selection.reorderAria')"
        >
          <button
            v-for="(choice, index) in props.choices"
            :key="choice.key"
            class="decision-card-choice game-highlight"
            :class="{
              selected: isSelected(choice.key),
              'game-highlight--selected': isSelected(choice.key),
              'player-card-hover-feedback': isSelected(choice.key),
              unavailable: choice.disabled,
              'pointer-sort-item': true,
              'is-dragging': draggingKey === choice.key,
              'is-reorder-selected': activeKey === choice.key,
            }"
            type="button"
            :aria-label="t('selection.selectPositionedAria', { name: choice.cardName, position: index + 1 })"
            :aria-pressed="isSelected(choice.key)"
            :aria-keyshortcuts="'ArrowLeft ArrowRight'"
            :disabled="choice.disabled"
            :title="choice.disabledReason"
            :aria-description="choice.disabledReason"
            :data-card-selection-key="choice.key"
            :data-card-selection-id="choice.faceDown ? undefined : choice.cardId"
            :data-card-motion-zone="choice.motionZone"
            :data-card-motion-card-id="choice.motionZone ? choice.cardId : undefined"
            :data-card-motion-owner-id="choice.motionOwnerId"
            :data-card-instance-id="choice.motionInstanceId"
            :data-card-motion-suppress-flight="choice.motionInstanceId ? 'true' : undefined"
            :data-card-motion-key="choice.motionZone ? `decision-${choice.key}` : undefined"
            :data-sort-key="choice.key"
            @click="toggleAfterClick(choice.key)"
            @keydown="onCardKeydown($event, choice.key)"
            @pointerdown="onPointerDown($event, choice.key)"
          >
            <CardHoverPreview :card-id="choice.faceDown ? undefined : choice.cardId" :disabled="choice.faceDown || choice.disabled || draggingKey !== null">
              <img v-if="cardChoiceImageUrl(choice)" :src="cardChoiceImageUrl(choice)" :alt="choice.cardName" draggable="false" />
              <span v-else>{{ choice.cardName }}</span>
            </CardHoverPreview>
          </button>
        </TransitionGroup>
        <TouchReorderControls
          v-if="activeChoice"
          :name="activeChoice.cardName"
          :can-move-earlier="canMoveEarlier"
          :can-move-later="canMoveLater"
          @earlier="moveActive(-1)"
          @later="moveActive(1)"
        />
      </div>
    </div>

    <template v-else>
      <div v-for="group in groups" :key="group.key" class="decision-card-zone">
        <span v-if="props.groupLabels !== false && group.label" class="decision-card-zone-label">{{ group.label }}</span>
        <div class="decision-card-rows">
          <div
            v-for="(row, index) in group.rows"
            :key="group.key + ':' + index"
            class="pile-row decision-card-row"
            :style="{ '--choice-columns': row.length }"
          >
            <CardHoverPreview
              v-for="choice in row"
              :key="choice.key"
              :card-id="choice.faceDown ? undefined : choice.cardId"
              :disabled="choice.faceDown || props.largeCards || choice.disabled"
            >
              <button
                class="decision-card-choice game-highlight"
                :class="{
                  selected: isSelected(choice.key),
                  'game-highlight--selected': isSelected(choice.key),
                  'game-highlight--choice': !isSelected(choice.key) && choice.highlight === 'choice',
                  'game-highlight--required': !isSelected(choice.key) && choice.highlight === 'required',
                  'player-card-hover-feedback': isSelected(choice.key) || choice.highlight === 'choice' || choice.highlight === 'required',
                  unavailable: choice.disabled,
                }"
                type="button"
                :aria-label="t('selection.selectCardAria', { name: choice.cardName })"
                :aria-pressed="isSelected(choice.key)"
                :disabled="choice.disabled"
                :title="choice.disabledReason"
                :aria-description="choice.disabledReason"
                :data-card-selection-key="choice.key"
                :data-card-selection-id="choice.faceDown ? undefined : choice.cardId"
                :data-card-motion-zone="choice.motionZone"
                :data-card-motion-card-id="choice.motionZone ? choice.cardId : undefined"
                :data-card-motion-owner-id="choice.motionOwnerId"
                :data-card-instance-id="choice.motionInstanceId"
                :data-card-motion-suppress-flight="choice.motionInstanceId ? 'true' : undefined"
                :data-card-motion-key="choice.motionZone ? `decision-${choice.key}` : undefined"
                @click="toggle(choice.key)"
              >
                <img v-if="cardChoiceImageUrl(choice)" :src="cardChoiceImageUrl(choice)" :alt="choice.cardName" />
                <span v-else>{{ choice.cardName }}</span>
              </button>
            </CardHoverPreview>
          </div>
        </div>
      </div>
    </template>

    <div class="decision-footer">
      <span v-if="props.max > 0" class="stat">{{ t('decision.selected', { count: selectedKeys.length, max }) }}</span>
      <div class="decision-footer-actions">
        <button v-if="min === 0 && !props.reorderable" class="btn" type="button" @click="emit('skip')">{{ t('common.skip') }}</button>
        <button
          v-if="props.max > 0 || props.min > 0 || props.reorderable"
          class="btn primary"
          :disabled="selectedKeys.length < min || selectedKeys.length > max"
          @click="emit('confirm')"
        >
          {{ t('common.confirm') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
@media (pointer: coarse), (max-width: 700px) {
  .decision-card-choice.is-reorder-selected {
    outline: var(--pixel-border-width) solid var(--accent);
    outline-offset: 2px;
  }
}
</style>
