<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useGame } from '../game/useGame'
import { displayLocalizedMageName, displayCardName, displayNemesisName } from '../i18n/display'
import { useI18n, type MessageKey, type MessageParams } from '../i18n'
import { setupFiltersEn, setupFiltersZh } from '../i18n/messages/setup-filters'
import { MAGES, NEMESES, ALL_MARKET_CARDS, MARKET_EXPANSION_SETS, MARKET_SLOT_TYPES, marketTemplateMissingSlots } from '@engine/data'
import type { MarketSetupConfig, NemesisDifficulty } from '@engine/types'
import { cardImageUrl, cardThumbUrl, nemesisMatImageUrl } from '../card-images'
import { mageImageUrls } from '../mage-images'
import CardHoverPreview from './CardHoverPreview.vue'
import ModalBase from './ModalBase.vue'
import MatPreviewButton from './MatPreviewButton.vue'
import SetupCharacterInspector from './SetupCharacterInspector.vue'
import ModalCloseButton from './ModalCloseButton.vue'

const emit = defineEmits<{ (event: 'back-to-menu'): void }>()
const { state, newGame, rerollMarketTemplate } = useGame()
const { locale, t } = useI18n()
type SetupFilterKey = keyof typeof setupFiltersEn
type SetupFilterMessage = string | ((params: MessageParams) => string)
function tf(key: SetupFilterKey, params: MessageParams = {}): string {
  const messages = (locale.value === 'zh' ? setupFiltersZh : setupFiltersEn) as Record<SetupFilterKey, SetupFilterMessage>
  const message = messages[key] ?? setupFiltersEn[key]
  return typeof message === 'function' ? message(params) : message
}

function cardThumb(cardId: string): string | undefined {
  return cardThumbUrl(cardId) ?? cardImageUrl(cardId)
}
const selectionError = ref('')
const seedInput = ref<HTMLInputElement | null>(null)
const seedDraft = ref(String(state.setupSeed))
function updateSeedValidity() {
  seedInput.value?.setCustomValidity(Number(seedDraft.value) > 0xffffffff ? t('setup.seedRange') : '')
  selectionError.value = ''
}
function refreshMarket() {
  if (!marketTemplateValid.value) {
    selectionError.value = marketFilterMessage.value
    return
  }
  rerollMarketTemplate()
  seedDraft.value = String(state.setupSeed)
  updateSeedValidity()
}
function applySeed() {
  if (!seedInput.value?.reportValidity()) return
  if (!marketTemplateValid.value) {
    selectionError.value = marketFilterMessage.value
    return
  }
  const seed = Number(seedDraft.value)
  if (seed !== state.setupSeed) rerollMarketTemplate(seed)
  seedDraft.value = String(seed)
}

const mageOptions = computed(() => Object.values(MAGES))
const mageWaves = computed(() => [...new Set(mageOptions.value.map(mage => mage.wave))].sort((a, b) => a - b))
const playerCount = ref(2)
const playerCountOptions: ReadonlyArray<1 | 2 | 3 | 4> = [1, 2, 3, 4]
const playerSlots = computed(() => Array.from({ length: playerCount.value }, (_, index) => index + 1))
const hotseat = ref(false)
const mage3 = ref('')
const mage4 = ref('')
const allMageSlots = computed(() => [state.mage1, state.mage2, mage3.value, mage4.value])
const mageWaveByPlayer = reactive<Record<number, number>>({
  1: MAGES[state.mage1]?.wave ?? mageWaves.value[0] ?? 1,
  2: MAGES[state.mage2]?.wave ?? mageWaves.value[0] ?? 1,
  3: 1,
  4: 1,
})
const magePickerWave = ref(mageWaveByPlayer[1]!)
const selectedMages = computed(() => allMageSlots.value.slice(0, playerCount.value))
// Only the latest Crooked Mask printing is selectable for new games; the older
// printing stays registered for loading existing saves.
const MASK_TYPES = ['crooked_mask_core', 'crooked_mask'] as const
type MaskType = (typeof MASK_TYPES)[number]
const PREFERRED_MASK_TYPE: MaskType = 'crooked_mask'
const supersededMaskTypes = new Set<string>(MASK_TYPES.filter(type => type !== PREFERRED_MASK_TYPE))
const preferredMaskWaves = [...new Set(MASK_TYPES.map(type => NEMESES[type]?.wave ?? 1))].sort((a, b) => a - b)
if (supersededMaskTypes.has(state.nemesisType)) state.nemesisType = PREFERRED_MASK_TYPE
function nemesisPickerWaves(type: string): number[] {
  if (type === PREFERRED_MASK_TYPE) return preferredMaskWaves
  return [NEMESES[type]?.wave ?? 1]
}
const nemesisOptions = computed(() => Object.values(NEMESES).filter(nemesis => !supersededMaskTypes.has(nemesis.type)))
const nemesisWaves = computed(() => [...new Set(nemesisOptions.value.flatMap(nemesis => nemesisPickerWaves(nemesis.type)))].sort((a, b) => a - b))
const nemesisWave = ref(NEMESES[state.nemesisType]?.wave ?? 1)
const nemesisPickerWave = ref(nemesisWave.value)
const nemesisPickerOptions = computed(() => nemesisOptions.value.filter(nemesis => nemesisPickerWaves(nemesis.type).includes(nemesisPickerWave.value)))
const duplicateMage = computed(() => new Set(selectedMages.value).size !== selectedMages.value.length)
const marketCards = computed(() => Object.values(ALL_MARKET_CARDS)
  .filter(card => !card.setupOnlyNemesisSupplyFor)
  .sort((a, b) => a.type.localeCompare(b.type) || a.cost - b.cost || a.name.localeCompare(b.name)))
const marketSlotTypes = MARKET_SLOT_TYPES
const expansionLabelKeys: Record<string, MessageKey> = {
  wave1: 'setup.expansion.wave1',
  wave1_depths: 'setup.expansion.wave1_depths',
  wave1_nameless: 'setup.expansion.wave1_nameless',
  wave9: 'setup.expansion.wave9',
}
function marketExpansionLabel(set: string): string {
  const key = expansionLabelKeys[set]
  return key ? t(key) : set
}
const marketExpansions = computed(() => MARKET_EXPANSION_SETS.map(set => ({
  set,
  label: marketExpansionLabel(set),
  count: marketCards.value.filter(card => card.set === set).length,
})))
const marketTemplateValid = computed(() => marketTemplateMissingSlots(state.marketSets).length === 0)
const marketFilterMessage = computed(() => {
  if (state.marketSets.length === 0) {
    return tf('setupFilters.marketExpansionNoSets', { base: marketExpansionLabel('wave1') })
  }
  if (!marketTemplateValid.value) {
    return tf('setupFilters.marketExpansionMissingSlots', { base: marketExpansionLabel('wave1') })
  }
  return ''
})
function isAllMarketSets(sets: string[]): boolean {
  return sets.length === MARKET_EXPANSION_SETS.length && MARKET_EXPANSION_SETS.every(set => sets.includes(set))
}
function marketSlotCard(cardId: string | undefined) {
  return cardId ? ALL_MARKET_CARDS[cardId] : undefined
}
function marketSlotUsesEnabledExpansion(cardId: string | undefined): boolean {
  const card = marketSlotCard(cardId)
  return !!card && state.marketSets.includes(card.set)
}
function seededRandom(seed: number): () => number {
  let cursor = (seed ^ 0x9e3779b9) >>> 0
  return () => {
    let x = cursor = (cursor + 0x6d2b79f5) >>> 0
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 0x100000000
  }
}
function replaceDisabledMarketSlots() {
  const used = new Set(state.marketSlots.filter(cardId => marketSlotUsesEnabledExpansion(cardId)))
  const slots = [...state.marketSlots]
  const random = seededRandom(state.setupSeed)
  for (let index = 0; index < slots.length; index++) {
    if (marketSlotUsesEnabledExpansion(slots[index])) continue
    const slotType = marketSlotTypes[index]
    const candidates = marketCards.value.filter(card =>
      card.type === slotType && state.marketSets.includes(card.set) && !used.has(card.id))
    const replacement = candidates.length > 0 ? candidates[Math.floor(random() * candidates.length)] : undefined
    if (replacement) {
      slots[index] = replacement.id
      used.add(replacement.id)
    } else {
      slots[index] = ''
    }
  }
  state.marketSlots = slots
}
function toggleMarketExpansion(set: string, enabled: boolean) {
  state.marketSets = MARKET_EXPANSION_SETS.filter(item =>
    item === set ? enabled : state.marketSets.includes(item))
  selectionError.value = ''
  replaceDisabledMarketSlots()
  if (replacementSlot.value !== null) {
    const waves = replacementWaves.value
    if (!waves.includes(replacementPickerWave.value)) replacementPickerWave.value = waves[0] ?? 1
  }
}
function marketSlotTypeLabel(type: 'gem' | 'relic' | 'spell'): string {
  if (type === 'gem') return t('setup.cardType.gem')
  if (type === 'relic') return t('setup.cardType.relic')
  return t('setup.cardType.spell')
}
const marketSlotLabels = computed(() => marketSlotTypes.map((type, index) =>
  t('setup.marketSlot', { type: marketSlotTypeLabel(type), number: index + 1 })))
const replacementSlot = ref<number | null>(null)
const replacementPickerWave = ref(1)
const replacementPickerEl = ref<HTMLElement | null>(null)
const magePickerPlayer = ref<number | null>(null)
const magePickerEl = ref<HTMLElement | null>(null)
const nemesisPickerOpen = ref(false)
const nemesisPickerEl = ref<HTMLElement | null>(null)
type SetupDropdownId = 'marketTemplate'
const activeSetupDropdown = ref<SetupDropdownId | null>(null)
const setupRootEl = ref<HTMLElement | null>(null)
const setupDropdownDirection = ref<'up' | 'down'>('up')
const setupDropdownAlignment = ref<'left' | 'right'>('left')
const setupDropdownMaxHeight = ref(0)
const inspectorTarget = ref<{ kind: 'mage'; type: string } | { kind: 'nemesis'; type: string } | null>(null)
function cardsForSlot(index: number) {
  return marketCards.value.filter(card =>
    card.type === marketSlotTypes[index] && state.marketSets.includes(card.set))
}
function marketCardWave(card: { set?: string }): number {
  const match = card.set?.match(/^wave(\d+)(?:_|$)/i)
  return match ? Number(match[1]) : 1
}
const replacementWaves = computed(() => {
  const index = replacementSlot.value
  if (index === null) return []
  return [...new Set(cardsForSlot(index).map(marketCardWave))].sort((a, b) => a - b)
})
const replacementCards = computed(() => {
  const index = replacementSlot.value
  if (index === null) return []
  return cardsForSlot(index).filter(card => marketCardWave(card) === replacementPickerWave.value)
})
const replacementSlotLabel = computed(() => replacementSlot.value === null ? '' : marketSlotLabels.value[replacementSlot.value]!)
const replacementSlotType = computed(() => replacementSlot.value === null ? '' : marketSlotTypeLabel(marketSlotTypes[replacementSlot.value]!))
const replacementCurrentId = computed(() => replacementSlot.value === null ? '' : state.marketSlots[replacementSlot.value] ?? '')
const nemesisPreview = computed(() => nemesisMatImageUrl(state.nemesisType, 'front'))
const magePickerTitle = computed(() => magePickerPlayer.value === null
  ? ''
  : t('setup.magePickerTitle', { player: magePickerPlayer.value }))
const magePickerCurrent = computed(() => magePickerPlayer.value === null ? '' : mageForPlayer(magePickerPlayer.value))
const nemesisPickerTitle = computed(() => t('setup.chooseNemesis'))
function marketCardName(cardId: string | undefined, fallback = t('setup.chooseCard')): string {
  return cardId && ALL_MARKET_CARDS[cardId] ? displayCardName(cardId) : fallback
}
const marketSetupValid = computed(() => state.marketSlots.length === 9
  && new Set(state.marketSlots).size === 9
  && state.marketSlots.every((cardId, index) => {
    const card = ALL_MARKET_CARDS[cardId]
    return !!card && !card.setupOnlyNemesisSupplyFor
      && state.marketSets.includes(card.set)
      && card.type === marketSlotTypes[index]
  }))

function randomChoice<T>(items: T[]): T | undefined {
  return items[Math.floor(Math.random() * items.length)]
}

function mageForPlayer(player: number): string {
  if (player === 1) return state.mage1
  if (player === 2) return state.mage2
  if (player === 3) return mage3.value
  return mage4.value
}

function setMageForPlayer(player: number, mageType: string) {
  if (player === 1) state.mage1 = mageType
  else if (player === 2) state.mage2 = mageType
  else if (player === 3) mage3.value = mageType
  else mage4.value = mageType
}

function mageUsedByOtherPlayer(mageType: string, player: number): boolean {
  return selectedMages.value.some((selected, index) => index + 1 !== player && selected === mageType)
}

function mageWaveTabsAriaLabel(player: number): string {
  if (player === 1) return t('setup.mageWaveFirstAria')
  if (player === 2) return t('setup.mageWaveSecondAria')
  if (player === 3) return t('setup.mageWaveThirdAria')
  return t('setup.mageWaveFourthAria')
}

function mageRandomizeAriaLabel(player: number): string {
  if (player === 1) return t('setup.randomizeFirstMage')
  if (player === 2) return t('setup.randomizeSecondMage')
  if (player === 3) return t('setup.randomizeThirdMage')
  return t('setup.randomizeFourthMage')
}

function mageChooseAriaLabel(player: number): string {
  if (player === 1) return t('setup.chooseFirstMage')
  if (player === 2) return t('setup.chooseSecondMage')
  if (player === 3) return t('setup.chooseThirdMage')
  return t('setup.chooseFourthMage')
}

function randomizeMage(player: number, wave?: number) {
  const currentMage = mageForPlayer(player)
  const otherMages = allMageSlots.value.filter((_, index) => index !== player - 1)
  const waveCandidates = mageOptions.value.filter(mage =>
    (wave === undefined || mage.wave === wave) && !otherMages.includes(mage.type))
  const alternatives = waveCandidates.filter(mage => mage.type !== currentMage)
  const candidates = alternatives.length > 0
    ? alternatives
    : waveCandidates
  const selected = randomChoice(candidates)
  if (!selected) return
  setMageForPlayer(player, selected.type)
  mageWaveByPlayer[player] = selected.wave
}

function randomizeSetupMages() {
  const pool = [...mageOptions.value]
  const picks: typeof pool = []
  for (let index = 0; index < Math.min(4, pool.length); index++) {
    const pickIndex = Math.floor(Math.random() * pool.length)
    picks.push(pool.splice(pickIndex, 1)[0]!)
  }
  if (picks.length < 2) return
  state.mage1 = picks[0]!.type
  state.mage2 = picks[1]!.type
  if (picks[2]) mage3.value = picks[2].type
  if (picks[3]) mage4.value = picks[3].type
  for (let index = 0; index < picks.length; index++) {
    mageWaveByPlayer[index + 1] = picks[index]!.wave
  }
}

function closeSetupDropdown() {
  activeSetupDropdown.value = null
  setupDropdownMaxHeight.value = 0
}

async function positionSetupDropdown() {
  const dropdown = activeSetupDropdown.value
  if (!dropdown) return
  await nextTick()
  if (activeSetupDropdown.value !== dropdown) return

  const root = setupRootEl.value?.querySelector<HTMLElement>(`[data-setup-dropdown="${dropdown}"]`)
  const trigger = root?.querySelector<HTMLElement>('.setup-preview-select__trigger')
  const menu = root?.querySelector<HTMLElement>('.setup-preview-select__menu')
  if (!trigger || !menu) return

  const rect = trigger.getBoundingClientRect()
  const margin = 12
  const gap = 7
  const above = Math.max(0, rect.top - margin - gap)
  const below = Math.max(0, window.innerHeight - rect.bottom - margin - gap)
  const desiredHeight = Math.min(menu.scrollHeight, 360)
  const canFitAbove = above >= desiredHeight
  const canFitBelow = below >= desiredHeight
  const direction = canFitAbove || (!canFitBelow && above >= below) ? 'up' : 'down'
  const availableHeight = direction === 'up' ? above : below
  const menuWidth = menu.getBoundingClientRect().width
  const rightEdge = window.innerWidth - margin
  const leftAlignedOverflow = Math.max(0, margin - rect.left) + Math.max(0, rect.left + menuWidth - rightEdge)
  const rightAlignedOverflow = Math.max(0, margin - (rect.right - menuWidth)) + Math.max(0, rect.right - rightEdge)

  setupDropdownDirection.value = direction
  setupDropdownMaxHeight.value = Math.max(0, Math.min(desiredHeight, availableHeight))
  setupDropdownAlignment.value = rightAlignedOverflow < leftAlignedOverflow ? 'right' : 'left'
}

function toggleSetupDropdown(dropdown: SetupDropdownId) {
  if (activeSetupDropdown.value === dropdown) {
    closeSetupDropdown()
    return
  }
  activeSetupDropdown.value = dropdown
  void positionSetupDropdown()
}

function setupDropdownMenuClass(dropdown: SetupDropdownId) {
  if (activeSetupDropdown.value !== dropdown) return {}
  return {
    'is-open-down': setupDropdownDirection.value === 'down',
    'is-align-right': setupDropdownAlignment.value === 'right',
  }
}

function setupDropdownMenuStyle(dropdown: SetupDropdownId) {
  if (activeSetupDropdown.value !== dropdown) return undefined
  const maxHeight = setupDropdownMaxHeight.value
  return maxHeight < 12
    ? { maxHeight: `${maxHeight}px`, paddingBlock: '0', borderBlockWidth: '0' }
    : { maxHeight: `${maxHeight}px` }
}

function refreshSetupDropdownPosition() {
  if (activeSetupDropdown.value) void positionSetupDropdown()
}

function handleSetupOutsidePointerDown(event: PointerEvent) {
  const target = event.target
  if (!activeSetupDropdown.value || !(target instanceof Element)) return
  const dropdownRoot = target.closest<HTMLElement>('[data-setup-dropdown]')
  if (dropdownRoot?.dataset.setupDropdown === activeSetupDropdown.value) return
  closeSetupDropdown()
}

const nemesisDifficultyOptions: readonly NemesisDifficulty[] = ['beginner', 'standard', 'increased', 'extinction']
function changeNemesisDifficulty(event: Event) {
  state.nemesisDifficulty = (event.target as HTMLSelectElement).value as NemesisDifficulty
}

function selectMarketTemplate(mode: MarketSetupConfig['mode']) {
  state.marketMode = mode
  closeSetupDropdown()
}

randomizeSetupMages()

function randomizeNemesis(wave?: number) {
  const options = wave === undefined
    ? nemesisOptions.value
    : nemesisOptions.value.filter(nemesis => nemesisPickerWaves(nemesis.type).includes(wave))
  const candidates = options.filter(nemesis => nemesis.type !== state.nemesisType)
  const selected = randomChoice(candidates.length > 0 ? candidates : options)
  if (selected) {
    state.nemesisType = selected.type
    nemesisWave.value = wave ?? NEMESES[selected.type]?.wave ?? 1
  }
}

randomizeNemesis()

watch(() => [
  state.mage1, state.mage2, mage3.value, mage4.value, playerCount.value,
  state.marketMode, ...state.marketSlots, ...state.marketSets,
], () => {
  selectionError.value = ''
})

watch(() => [state.mage1, state.mage2, mage3.value, mage4.value] as const, (types) => {
  types.forEach((type, index) => {
    const wave = MAGES[type]?.wave
    if (wave !== undefined) mageWaveByPlayer[index + 1] = wave
  })
})
watch(allMageSlots, () => {
  const slots = [...allMageSlots.value]
  const seen = new Set<string>()
  let changed = false
  for (let index = 0; index < slots.length; index++) {
    if (!seen.has(slots[index]!)) {
      seen.add(slots[index]!)
      continue
    }
    const replacement = mageOptions.value.find(mage => !seen.has(mage.type))
    if (!replacement) continue
    seen.add(replacement.type)
    slots[index] = replacement.type
    changed = true
  }
  if (!changed) return
  state.mage1 = slots[0]!
  state.mage2 = slots[1]!
  mage3.value = slots[2]!
  mage4.value = slots[3]!
})
watch(() => state.nemesisType, (type) => {
  const waves = nemesisPickerWaves(type)
  if (!waves.includes(nemesisWave.value)) nemesisWave.value = waves[0] ?? 1
})

function startSelectedGame() {
  if (!seedInput.value?.reportValidity()) return
  if (Number(seedDraft.value) !== state.setupSeed) {
    selectionError.value = t('setup.applySeedFirst')
    return
  }
  selectionError.value = duplicateMage.value
    ? t('setup.duplicateMage')
    : !marketTemplateValid.value ? marketFilterMessage.value
      : !marketSetupValid.value ? t('setup.marketNine') : ''
  if (selectionError.value) return
  const marketSetup: MarketSetupConfig = {
    mode: 'template1',
    slots: [...state.marketSlots],
    ...(isAllMarketSets(state.marketSets) ? {} : { sets: [...state.marketSets] }),
  }
  newGame(state.mage1, state.mage2, state.nemesisType, state.nemesisDifficulty, marketSetup, {
    mageTypes: [...selectedMages.value],
    hotseat: hotseat.value,
  })
}

function openReplacement(index: number) {
  if (!marketTemplateValid.value) {
    selectionError.value = marketFilterMessage.value
    return
  }
  const currentCard = ALL_MARKET_CARDS[state.marketSlots[index] ?? '']
  const waves = [...new Set(cardsForSlot(index).map(marketCardWave))].sort((a, b) => a - b)
  const currentWave = currentCard ? marketCardWave(currentCard) : 1
  replacementPickerWave.value = waves.includes(currentWave) ? currentWave : (waves[0] ?? 1)
  replacementSlot.value = index
}

function closeReplacement() {
  replacementSlot.value = null
}

watch(replacementSlot, (slot) => {
  if (slot === null) return
  nextTick(() => replacementPickerEl.value?.focus({ preventScroll: true }))
})

watch(magePickerPlayer, (player) => {
  if (player === null) return
  nextTick(() => magePickerEl.value?.focus({ preventScroll: true }))
})

watch(nemesisPickerOpen, (open) => {
  if (!open) return
  nextTick(() => nemesisPickerEl.value?.focus({ preventScroll: true }))
})

function replaceMarketCard(cardId: string) {
  const index = replacementSlot.value
  if (index === null) return
  if (!replacementCards.value.some(card => card.id === cardId)) return
  state.marketSlots[index] = cardId
}

function openMagePicker(player: number) {
  magePickerPlayer.value = player
  magePickerWave.value = MAGES[mageForPlayer(player)]?.wave ?? mageWaves.value[0] ?? 1
}

function closeMagePicker() {
  magePickerPlayer.value = null
}

function mageOptionDisabled(mageType: string) {
  if (magePickerPlayer.value === null || mageType === magePickerCurrent.value) return false
  return mageUsedByOtherPlayer(mageType, magePickerPlayer.value)
}

function selectMage(mageType: string) {
  const player = magePickerPlayer.value
  if (player === null || mageOptionDisabled(mageType)) return
  if (magePickerCurrent.value === mageType) {
    window.dispatchEvent(new Event('card-preview-dismiss'))
    inspectorTarget.value = { kind: 'mage', type: mageType }
    return
  }
  setMageForPlayer(player, mageType)
}

const magePickerOptions = computed(() => mageOptions.value.filter(mage => mage.wave === magePickerWave.value))

function openNemesisPicker() {
  const waves = nemesisPickerWaves(state.nemesisType)
  nemesisPickerWave.value = waves.includes(nemesisWave.value)
    ? nemesisWave.value
    : (NEMESES[state.nemesisType]?.wave ?? nemesisWaves.value[0] ?? 1)
  nemesisPickerOpen.value = true
}

function closeNemesisPicker() {
  nemesisPickerOpen.value = false
}

function selectNemesis(nemesisType: string) {
  if (!nemesisOptions.value.some(nemesis => nemesis.type === nemesisType)) return
  if (state.nemesisType === nemesisType) {
    window.dispatchEvent(new Event('card-preview-dismiss'))
    inspectorTarget.value = { kind: 'nemesis', type: nemesisType }
    return
  }
  state.nemesisType = nemesisType
  nemesisWave.value = NEMESES[nemesisType]?.wave ?? 1
}

function handleSetupEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return
  // The inspector is stacked above these setup pickers and handles its own
  // Escape key event, so leave the first press to the topmost window.
  if (inspectorTarget.value) return

  if (activeSetupDropdown.value) closeSetupDropdown()
  else if (replacementSlot.value !== null) closeReplacement()
  else if (magePickerPlayer.value !== null) closeMagePicker()
  else if (nemesisPickerOpen.value) closeNemesisPicker()
  else return

  event.preventDefault()
}

onMounted(() => {
  window.addEventListener('keydown', handleSetupEscape)
  window.addEventListener('resize', refreshSetupDropdownPosition)
  setupRootEl.value?.addEventListener('scroll', refreshSetupDropdownPosition, true)
  document.addEventListener('pointerdown', handleSetupOutsidePointerDown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleSetupEscape)
  window.removeEventListener('resize', refreshSetupDropdownPosition)
  setupRootEl.value?.removeEventListener('scroll', refreshSetupDropdownPosition, true)
  document.removeEventListener('pointerdown', handleSetupOutsidePointerDown, true)
})
</script>

<template>
  <div ref="setupRootEl" class="setup">
    <button class="btn small setup-back-button" type="button" :aria-label="t('setup.backAria')" @click="emit('back-to-menu')">
      {{ t('menu.back') }}
    </button>
    <div class="setup-content">
      <header class="setup-header">
        <p class="setup-design-kicker">{{ t('party.kicker', { count: playerCount }) }}</p>
        <h1>{{ t('setup.title') }}</h1>
        <p>{{ t('party.intro', { count: playerCount }) }}</p>
        <div class="setup-party-controls">
          <label class="setup-player-count">
            <span>{{ t('party.playerCount') }}</span>
            <select v-model.number="playerCount" :aria-label="t('party.playerCount')">
              <option v-for="count in playerCountOptions" :key="`player-count-${count}`" :value="count">
                {{ t('party.playerCountOption', { count }) }}
              </option>
            </select>
          </label>
          <label class="setup-hotseat-toggle">
            <input v-model="hotseat" type="checkbox" :aria-label="t('party.hotseat')" />
            <span>{{ t('party.hotseat') }}</span>
          </label>
        </div>
      </header>
      <p v-if="selectionError || duplicateMage" class="setup-error">
        {{ selectionError || t('setup.duplicateMage') }}
      </p>
      <main class="setup-layout">
      <section
        class="setup-mage-column setup-character-column"
        :class="{ 'setup-mage-column--dense': playerCount >= 3 }"
        :aria-label="t('setup.mageSelection')"
      >
        <template v-for="player in playerSlots" :key="`mage-player-${player}`">
          <div class="setup-mage-field">
            <span class="setup-field-label">{{ t('setup.playerMage', { player }) }}</span>
            <span class="wave-tabs" role="tablist" :aria-label="mageWaveTabsAriaLabel(player)">
              <button
                v-for="wave in mageWaves"
                :key="`p${player}-wave-${wave}`"
                type="button"
                role="tab"
                :aria-selected="mageWaveByPlayer[player] === wave"
                :class="{ active: mageWaveByPlayer[player] === wave }"
                @click="randomizeMage(player, wave)"
              >{{ t('common.wave', { wave }) }}</button>
            </span>
            <span class="setup-select-row setup-select-row--preview">
              <div
                :id="`player${player}-mage-select`"
                class="setup-selected-name"
                role="status"
                :aria-label="t('setup.playerMage', { player })"
              >{{ displayLocalizedMageName(mageForPlayer(player)) }}</div>
              <button
                type="button"
                class="btn primary small setup-random-button"
                :aria-label="mageRandomizeAriaLabel(player)"
                @click="randomizeMage(player)"
              >{{ t('setup.reroll') }}</button>
            </span>
          </div>
          <div class="setup-mat-stage setup-mat-stage--mage" :aria-label="t('setup.mageMatPreview', { player })">
            <MatPreviewButton
              kind="mage"
              :fit-to-parent="true"
              :image-url="mageImageUrls(mageForPlayer(player))?.front"
              :image-alt="t('setup.mageMatAlt', { name: displayLocalizedMageName(mageForPlayer(player)) })"
              :label="mageChooseAriaLabel(player)"
              @click="openMagePicker(player)"
            />
          </div>
        </template>
      </section>

      <section class="setup-nemesis-column setup-character-column" :aria-label="t('setup.nemesisSelection')">
        <div class="setup-mage-field">
          <span class="setup-field-label">{{ t('setup.nemesis') }}</span>
          <span class="wave-tabs" role="group" :aria-label="t('setup.nemesisWaveAria')">
            <button v-for="wave in nemesisWaves" :key="`nemesis-wave-${wave}`" type="button" :aria-pressed="nemesisWave === wave" :class="{ active: nemesisWave === wave }" @click="nemesisWave = wave; randomizeNemesis(wave)">{{ t('common.wave', { wave }) }}</button>
          </span>
          <span class="setup-select-row setup-select-row--preview">
            <div id="nemesis-select" class="setup-selected-name" role="status" :aria-label="t('setup.nemesis')">{{ displayNemesisName(state.nemesisType) }}</div>
            <button type="button" class="btn primary small setup-random-button" :aria-label="t('setup.randomizeNemesis')" @click="randomizeNemesis()">{{ t('setup.reroll') }}</button>
          </span>
        </div>
        <div class="setup-nemesis-difficulty">
          <span class="setup-field-label">{{ t('setup.nemesisDifficulty') }}</span>
          <select
            class="setup-difficulty-toggle"
            :aria-label="t('setup.difficultyAria')"
            :value="state.nemesisDifficulty"
            @change="changeNemesisDifficulty"
          >
            <option v-for="option in nemesisDifficultyOptions" :key="option" :value="option">
              {{ t(`setup.difficulty.${option}`) }}
            </option>
          </select>
        </div>
        <div class="setup-mat-stage setup-mat-stage--nemesis" :aria-label="t('setup.nemesisMatPreview')">
          <MatPreviewButton
            kind="nemesis"
            :fit-to-parent="true"
            :image-url="nemesisPreview"
            :image-alt="t('setup.nemesisMatAlt', { name: displayNemesisName(state.nemesisType) })"
            :label="t('setup.chooseNemesis')"
            @click="openNemesisPicker"
          />
        </div>
      </section>

      <section class="market-setup" :aria-label="t('setup.marketSetup')">
        <div class="market-setup-toolbar">
          <h2>{{ t('setup.marketSetup') }}</h2>
          <div class="market-template-controls">
            <div
              class="setup-preview-select market-template-select"
              :class="{ 'is-open': activeSetupDropdown === 'marketTemplate' }"
              data-setup-dropdown="marketTemplate"
            >
              <button
                type="button"
                class="setup-preview-select__trigger"
                :aria-label="t('setup.marketTemplate')"
                aria-haspopup="listbox"
                aria-controls="market-template-options"
                :aria-expanded="activeSetupDropdown === 'marketTemplate'"
                @click="toggleSetupDropdown('marketTemplate')"
              >
                <span>{{ t('setup.templateOne') }}</span>
                <span class="setup-preview-select__chevron" aria-hidden="true"></span>
              </button>
              <div
                v-if="activeSetupDropdown === 'marketTemplate'"
                id="market-template-options"
                class="setup-preview-select__menu"
                :class="setupDropdownMenuClass('marketTemplate')"
                :style="setupDropdownMenuStyle('marketTemplate')"
                role="listbox"
                :aria-label="t('setup.marketTemplates')"
              >
                <button
                  type="button"
                  role="option"
                  class="setup-preview-select__option"
                  :class="{ 'is-current': state.marketMode === 'template1' }"
                  :aria-selected="state.marketMode === 'template1'"
                  @click="selectMarketTemplate('template1')"
                >
                  <span>{{ t('setup.templateOne') }}</span>
                  <span v-if="state.marketMode === 'template1'" class="setup-preview-select__selected-mark" aria-hidden="true">✓</span>
                </button>
              </div>
            </div>
            <button
              type="button"
              class="btn primary small"
              :aria-label="t('setup.refreshMarket')"
              :disabled="!marketTemplateValid"
              @click="refreshMarket"
            >
              {{ t('setup.reroll') }}
            </button>
          </div>
        </div>
        <div class="market-expansions" role="group" :aria-label="t('setup.marketExpansions')">
          <span class="setup-field-label market-expansions__label">{{ t('setup.marketExpansions') }}</span>
          <label
            v-for="expansion in marketExpansions"
            :key="expansion.set"
            class="market-expansion-toggle"
            :class="{ 'is-active': state.marketSets.includes(expansion.set) }"
          >
            <input
              type="checkbox"
              :data-market-expansion="expansion.set"
              :aria-label="t('setup.marketExpansionAria', { name: expansion.label })"
              :checked="state.marketSets.includes(expansion.set)"
              @change="toggleMarketExpansion(expansion.set, ($event.target as HTMLInputElement).checked)"
            />
            <span class="market-expansion-toggle__name">{{ expansion.label }}</span>
            <span class="market-expansion-toggle__count">{{ expansion.count }}</span>
          </label>
        </div>
        <p class="setup-hint setup-hint--expansions">{{ t('setup.marketExpansionsHint') }}</p>
        <p v-if="marketFilterMessage" class="setup-hint setup-hint--expansions setup-hint--alert" role="status">{{ marketFilterMessage }}</p>
        <p class="setup-hint">{{ t('setup.marketHint') }}</p>
        <div class="market-slot-grid">
          <CardHoverPreview
            v-for="(label, index) in marketSlotLabels"
            :key="label"
            :card-id="state.marketSlots[index]"
            :preview-width="280"
            :preview-height="388.03"
            :preview-delay="500"
            :disabled="inspectorTarget !== null"
          >
            <button
              type="button"
              class="market-slot-card game-highlight"
              :aria-label="t('setup.marketSlotAria', { label, name: marketCardName(state.marketSlots[index]) })"
              :disabled="!marketTemplateValid"
              @click="openReplacement(index)"
            >
              <img
                v-if="cardThumb(state.marketSlots[index])"
                :src="cardThumb(state.marketSlots[index])"
                :alt="marketCardName(state.marketSlots[index], t('setup.marketCard'))"
                draggable="false"
              />
              <span v-else class="market-slot-missing">{{ t('setup.chooseCard') }}</span>
            </button>
          </CardHoverPreview>
        </div>
      </section>
      </main>
      <div class="setup-start-row">
        <form class="setup-seed" @submit.prevent="applySeed">
          <label for="game-seed">{{ t('setup.seed') }}</label>
          <input id="game-seed" ref="seedInput" v-model="seedDraft" type="text" inputmode="numeric"
            required pattern="[0-9]{1,10}" :title="t('setup.seedRange')"
            @input="updateSeedValidity" />
          <button class="btn small" type="submit" :title="t('setup.seedHint')" :disabled="!marketTemplateValid">{{ t('setup.applySeed') }}</button>
        </form>
        <button class="btn primary setup-start-button" :disabled="!marketTemplateValid || !marketSetupValid" @click="startSelectedGame">
          {{ t('setup.startGame') }}
        </button>
      </div>
    </div>

    <ModalBase
      v-if="replacementSlot !== null"
      overlay-class="setup-market-overlay"
      v-model:panel-ref="replacementPickerEl"
      panel-class="setup-market-picker"
      panel-aria-labelledby="market-picker-title"
      @overlay-click="closeReplacement"
    >
        <div class="setup-market-picker-head">
          <h2 id="market-picker-title">{{ t('setup.chooseReplacement', { label: replacementSlotLabel }) }}</h2>
          <ModalCloseButton :label="t('setup.closeMarketPicker')" @close="closeReplacement" />
        </div>
        <p class="setup-hint">{{ t('setup.replacementHint', { type: replacementSlotType }) }}</p>
        <div class="wave-tabs mage-picker-wave-tabs" role="tablist" :aria-label="t('setup.marketCardWave')">
          <button
            v-for="wave in replacementWaves"
            :key="`market-picker-wave-${wave}`"
            type="button"
            role="tab"
            :aria-selected="replacementPickerWave === wave"
            :class="{ active: replacementPickerWave === wave }"
            @click="replacementPickerWave = wave"
          >{{ t('common.wave', { wave }) }}</button>
        </div>
        <div class="market-picker-grid">
          <CardHoverPreview
            v-for="card in replacementCards"
            :key="card.id"
            :card-id="card.id"
            :preview-width="280"
            :preview-height="388.03"
            :preview-delay="500"
            :disabled="inspectorTarget !== null"
            preview-class="setup-market-picker-preview"
          >
            <button
              type="button"
              class="market-picker-card game-highlight"
              :aria-label="t('setup.chooseCardByName', { name: displayCardName(card.id) })"
              :class="{ selected: card.id === replacementCurrentId, 'game-highlight--choice': card.id === replacementCurrentId, unavailable: card.id !== replacementCurrentId && state.marketSlots.includes(card.id) }"
              :disabled="card.id !== replacementCurrentId && state.marketSlots.includes(card.id)"
              @click="replaceMarketCard(card.id)"
            >
              <img v-if="cardThumb(card.id)" :src="cardThumb(card.id)" :alt="displayCardName(card.id)" draggable="false" />
            </button>
          </CardHoverPreview>
        </div>
    </ModalBase>

    <ModalBase
      v-if="magePickerPlayer !== null"
      overlay-class="setup-mage-overlay"
      v-model:panel-ref="magePickerEl"
      panel-class="setup-mage-picker"
      panel-aria-labelledby="mage-picker-title"
      @overlay-click="closeMagePicker"
    >
        <div class="setup-market-picker-head">
          <h2 id="mage-picker-title">{{ magePickerTitle }}</h2>
          <ModalCloseButton :label="t('setup.closeMagePicker')" @close="closeMagePicker" />
        </div>
        <div class="wave-tabs mage-picker-wave-tabs" role="tablist" :aria-label="t('setup.mageWave')">
          <button v-for="wave in mageWaves" :key="`picker-wave-${wave}`" type="button" role="tab" :aria-selected="magePickerWave === wave" :class="{ active: magePickerWave === wave }" @click="magePickerWave = wave">{{ t('common.wave', { wave }) }}</button>
        </div>
        <p class="setup-picker-hint">{{ t('setup.pickerHint') }}</p>
        <div class="mage-picker-grid">
          <CardHoverPreview
            v-for="mage in magePickerOptions"
            :key="mage.type"
            :image-url="mageImageUrls(mage.type)?.front"
            :image-alt="t('setup.mageMatAlt', { name: displayLocalizedMageName(mage.type) })"
            :preview-width="840"
            :preview-height="604"
            :preview-delay="500"
            preview-class="mage-preview"
            :disabled="mageOptionDisabled(mage.type) || inspectorTarget !== null"
          >
            <button
              type="button"
              class="mage-picker-card game-highlight"
              :aria-label="t('setup.chooseMageByName', { name: displayLocalizedMageName(mage.type) })"
              :class="{ selected: mage.type === magePickerCurrent, 'game-highlight--choice': mage.type === magePickerCurrent }"
              :disabled="mageOptionDisabled(mage.type)"
              @click="selectMage(mage.type)"
            >
              <img
                v-if="mageImageUrls(mage.type)?.front"
                :src="mageImageUrls(mage.type)!.front"
                :alt="t('setup.mageMatAlt', { name: displayLocalizedMageName(mage.type) })"
                draggable="false"
              />
            </button>
          </CardHoverPreview>
        </div>
    </ModalBase>

    <ModalBase
      v-if="nemesisPickerOpen"
      overlay-class="setup-nemesis-overlay"
      v-model:panel-ref="nemesisPickerEl"
      panel-class="setup-nemesis-picker"
      panel-aria-labelledby="nemesis-picker-title"
      @overlay-click="closeNemesisPicker"
    >
        <div class="setup-market-picker-head">
          <h2 id="nemesis-picker-title">{{ nemesisPickerTitle }}</h2>
          <ModalCloseButton :label="t('setup.closeNemesisPicker')" @close="closeNemesisPicker" />
        </div>
        <div class="wave-tabs mage-picker-wave-tabs" role="tablist" :aria-label="t('setup.nemesisWave')">
          <button v-for="wave in nemesisWaves" :key="`nemesis-picker-wave-${wave}`" type="button" role="tab" :aria-selected="nemesisPickerWave === wave" :class="{ active: nemesisPickerWave === wave }" @click="nemesisPickerWave = wave">{{ t('common.wave', { wave }) }}</button>
        </div>
        <p class="setup-picker-hint">{{ t('setup.pickerHint') }}</p>
        <div class="nemesis-picker-grid">
          <CardHoverPreview
            v-for="nemesis in nemesisPickerOptions"
            :key="nemesis.type"
            :image-url="nemesisMatImageUrl(nemesis.type, 'front')"
            :image-alt="t('setup.nemesisMatAlt', { name: displayNemesisName(nemesis.type) })"
            :preview-width="630"
            :preview-height="840"
            :preview-delay="500"
            image-object-fit="contain"
            preview-class="nemesis-mat-preview"
            :disabled="inspectorTarget !== null"
          >
            <button
              type="button"
              class="nemesis-picker-card game-highlight"
              :data-nemesis-type="nemesis.type"
              :aria-label="t('setup.chooseNemesisByName', { name: displayNemesisName(nemesis.type) })"
              :class="{ selected: nemesis.type === state.nemesisType, 'game-highlight--choice': nemesis.type === state.nemesisType }"
              @click="selectNemesis(nemesis.type)"
            >
              <img
                v-if="nemesisMatImageUrl(nemesis.type, 'front')"
                :src="nemesisMatImageUrl(nemesis.type, 'front')"
                :alt="t('setup.nemesisMatAlt', { name: displayNemesisName(nemesis.type) })"
                draggable="false"
              />
            </button>
          </CardHoverPreview>
        </div>
    </ModalBase>

    <SetupCharacterInspector
      v-if="inspectorTarget"
      :key="`${inspectorTarget.kind}-${inspectorTarget.type}`"
      :kind="inspectorTarget.kind"
      :mage-type="inspectorTarget.kind === 'mage' ? inspectorTarget.type : undefined"
      :nemesis-type="inspectorTarget.kind === 'nemesis' ? inspectorTarget.type : undefined"
      @close="inspectorTarget = null"
    />
  </div>
</template>
