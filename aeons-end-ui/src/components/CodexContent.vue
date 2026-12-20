<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { getCard } from '@engine/data'
import type { CardType } from '@engine/types'
import { cardImageUrl, cardThumbUrl, nemesisMatImageUrl } from '../card-images'
import { mageImageUrls } from '../mage-images'
import { displayAbilityName, displayCardName, displayLocalizedMageName, displayNemesisName } from '../i18n/display'
import { useI18n, type MessageKey } from '../i18n'
import {
  CODEX_ALL_CARD_IDS,
  CODEX_BASIC_NEMESIS_BY_TIER,
  CODEX_CARD_GROUPS,
  CODEX_DEFAULT_NEMESES,
  CODEX_MAGES,
  CODEX_MAGE_BY_TYPE,
  CODEX_NEMESIS_BY_TYPE,
  CODEX_TIERS,
  codexNemesisAliasTypes,
  resolveCodexNemesisType,
  type CodexCardCategory,
  type CodexMageEntry,
  type CodexNemesisEntry,
  type CodexTier,
} from '../game/codex'
import {
  ROADMAP_SEASONS,
  ROADMAP_TOTALS,
  roadmapBoxStats,
  type RoadmapBox,
  type RoadmapBoxStats,
  type RoadmapMage,
  type RoadmapNemesis,
} from '../game/content-roadmap'
import CodexCardGrid from './CodexCardGrid.vue'

type TabId = 'nemeses' | 'mages' | 'cards' | 'expansions'
type CardCategoryFilter = CodexCardCategory | 'all'
type PreviewTarget =
  | { kind: 'card'; id: string }
  | { kind: 'mage'; type: string }
  | { kind: 'nemesis'; type: string }

const { locale, t } = useI18n()
const dialog = ref<HTMLDialogElement | null>(null)
const previewDialog = ref<HTMLDialogElement | null>(null)
const activeTab = ref<TabId>('nemeses')
const search = ref('')
const cardCategory = ref<CardCategoryFilter>('all')
const preview = ref<PreviewTarget | null>(null)
const expandedNemeses = ref<Record<string, boolean>>({})
const expandedBasic = ref(false)
const body = ref<HTMLElement | null>(null)

const tabs: Array<{ id: TabId; labelKey: MessageKey }> = [
  { id: 'nemeses', labelKey: 'codex.tab.nemeses' },
  { id: 'mages', labelKey: 'codex.tab.mages' },
  { id: 'cards', labelKey: 'codex.tab.cards' },
  { id: 'expansions', labelKey: 'codex.tab.expansions' },
]

const cardTypeKeys: Record<CardType, MessageKey> = {
  gem: 'codex.cardType.gem',
  relic: 'codex.cardType.relic',
  spell: 'codex.cardType.spell',
  corruption: 'codex.cardType.corruption',
  treasure: 'codex.cardType.treasure',
  mage_form: 'codex.cardType.mage_form',
  breach_upgrade: 'codex.cardType.breach_upgrade',
  attack: 'codex.cardType.attack',
  minion: 'codex.cardType.minion',
  power: 'codex.cardType.power',
  strike: 'codex.cardType.strike',
}

const summary = {
  nemeses: CODEX_DEFAULT_NEMESES.length,
  mages: CODEX_MAGES.length,
  cards: CODEX_ALL_CARD_IDS.length,
}

const query = computed(() => search.value.trim().toLowerCase())

function matchesQuery(parts: string[]): boolean {
  const needle = query.value
  if (!needle) return true
  return parts.some(part => part.toLowerCase().includes(needle))
}

function cardMatches(cardId: string): boolean {
  if (!query.value) return true
  const card = getCard(cardId)
  return matchesQuery([
    card.id,
    card.name,
    displayCardName(cardId, 'en'),
    displayCardName(cardId, 'zh'),
  ])
}

interface NemesisSection {
  entry: CodexNemesisEntry
  tiers: Array<{ tier: CodexTier; cardIds: string[] }>
  strikeCardIds: string[]
  specialCardIds: string[]
}

const nemesisSections = computed<NemesisSection[]>(() => {
  const sections: NemesisSection[] = []
  for (const entry of CODEX_DEFAULT_NEMESES) {
    const nameHit = matchesQuery([
      entry.type,
      ...codexNemesisAliasTypes(entry.type),
      displayNemesisName(entry.type, 'en'),
      displayNemesisName(entry.type, 'zh'),
    ])
    const pick = (ids: string[]) => ids.filter(cardId => nameHit || cardMatches(cardId))
    const tiers = CODEX_TIERS.map(tier => ({ tier, cardIds: pick(entry.uniqueByTier[tier]) }))
    const strikeCardIds = pick(entry.strikeCardIds)
    const specialCardIds = pick(entry.specialCardIds)
    if (nameHit || tiers.some(group => group.cardIds.length > 0) || strikeCardIds.length || specialCardIds.length) {
      sections.push({ entry, tiers, strikeCardIds, specialCardIds })
    }
  }
  return sections
})

const basicSections = computed(() => {
  const nameHit = matchesQuery([
    t('codex.nemesis.basic'),
    'Basic Nemesis',
    '基础天罚牌',
  ])
  return CODEX_TIERS
    .map(tier => ({
      tier,
      cardIds: CODEX_BASIC_NEMESIS_BY_TIER[tier].filter(cardId => nameHit || cardMatches(cardId)),
    }))
    .filter(group => group.cardIds.length > 0)
})

function isNemesisExpanded(type: string): boolean {
  return !!expandedNemeses.value[type]
}

function toggleNemesis(type: string) {
  expandedNemeses.value = { ...expandedNemeses.value, [type]: !expandedNemeses.value[type] }
}

function toggleBasic() {
  expandedBasic.value = !expandedBasic.value
}

watch(query, async value => {
  if (activeTab.value !== 'nemeses') return
  if (!value) {
    expandedNemeses.value = {}
    expandedBasic.value = false
    return
  }
  const next: Record<string, boolean> = { ...expandedNemeses.value }
  for (const section of nemesisSections.value) next[section.entry.type] = true
  expandedNemeses.value = next
  if (basicSections.value.length) expandedBasic.value = true
  await nextTick()
  const first = body.value?.querySelector<HTMLElement>('[data-codex-nemesis]')
  first?.scrollIntoView({ block: 'nearest' })
})

interface MageSection {
  entry: CodexMageEntry
  uniqueCardIds: string[]
}

const mageSections = computed<MageSection[]>(() => {
  const sections: MageSection[] = []
  for (const entry of CODEX_MAGES) {
    const ability = displayAbilityName(entry.type, locale.value) ?? ''
    const nameHit = matchesQuery([
      entry.type,
      displayLocalizedMageName(entry.type, 'en'),
      displayLocalizedMageName(entry.type, 'zh'),
      ability,
      displayAbilityName(entry.type, 'en') ?? '',
      displayAbilityName(entry.type, 'zh') ?? '',
    ])
    const uniqueCardIds = entry.uniqueCardIds.filter(cardId => nameHit || cardMatches(cardId))
    const deckHit = entry.startingDeck.some(item => cardMatches(item.cardId))
    if (nameHit || uniqueCardIds.length > 0 || deckHit) {
      sections.push({ entry, uniqueCardIds })
    }
  }
  return sections
})

const filteredCardIds = computed(() => {
  const group = cardCategory.value === 'all'
    ? CODEX_ALL_CARD_IDS
    : CODEX_CARD_GROUPS.find(item => item.category === cardCategory.value)?.cardIds ?? []
  return group.filter(cardMatches)
})

interface ExpansionBoxEntry {
  box: RoadmapBox
  stats: RoadmapBoxStats
  mages: RoadmapMage[]
  nemeses: RoadmapNemesis[]
}

interface ExpansionSeasonEntry {
  id: string
  label: string
  boxes: ExpansionBoxEntry[]
}

const expansionSeasons = computed<ExpansionSeasonEntry[]>(() => {
  const seasons: ExpansionSeasonEntry[] = []
  for (const season of ROADMAP_SEASONS) {
    const boxes: ExpansionBoxEntry[] = []
    for (const box of season.boxes) {
      const boxNameHit = matchesQuery([box.name, box.chineseName ?? '', season.enName, season.zhName])
      const mages = boxNameHit ? box.mages : box.mages.filter(mage => matchesQuery([mage.name]))
      const nemeses = boxNameHit ? box.nemeses : box.nemeses.filter(nemesis => matchesQuery([nemesis.name]))
      if (query.value && !boxNameHit && mages.length === 0 && nemeses.length === 0) continue
      boxes.push({ box, stats: roadmapBoxStats(box), mages, nemeses })
    }
    if (boxes.length > 0) {
      seasons.push({ id: season.id, label: locale.value === 'zh' ? season.zhName : season.enName, boxes })
    }
  }
  return seasons
})

function boxKindLabel(kind: RoadmapBox['kind']): string {
  return t(`roadmap.boxKind.${kind}` as MessageKey)
}

function boxStatusLabel(status: RoadmapBoxStats['status']): string {
  return t(`roadmap.boxStatus.${status}` as MessageKey)
}

function boxFacts(box: RoadmapBox): string[] {
  const stats = roadmapBoxStats(box)
  const facts: string[] = []
  if (stats.totalMages > 0) facts.push(t('roadmap.stat.mages', { available: stats.availableMages, total: stats.totalMages }))
  if (stats.totalNemeses > 0) facts.push(t('roadmap.stat.nemeses', { available: stats.availableNemeses, total: stats.totalNemeses }))
  if (box.counts.supplySets) facts.push(t('roadmap.stat.supplySets', { count: box.counts.supplySets }))
  if (box.counts.treasures) facts.push(t('roadmap.stat.treasures', { count: box.counts.treasures }))
  if (box.counts.upgradedBasics) facts.push(t('roadmap.stat.upgradedBasics', { count: box.counts.upgradedBasics }))
  if (box.counts.friends) facts.push(t('roadmap.stat.friends', { count: box.counts.friends }))
  if (box.counts.foes) facts.push(t('roadmap.stat.foes', { count: box.counts.foes }))
  if (box.counts.banners) facts.push(t('roadmap.stat.banners', { count: box.counts.banners }))
  if (box.counts.blankMages) facts.push(t('roadmap.stat.blankMages', { count: box.counts.blankMages }))
  return facts
}

function openRoadmapMage(mage: RoadmapMage) {
  if (mage.mageId) openPreview({ kind: 'mage', type: mage.mageId })
}

function roadmapNemesisId(nemesis: RoadmapNemesis): string | undefined {
  return nemesis.nemesisId ? resolveCodexNemesisType(nemesis.nemesisId) : undefined
}

function openRoadmapNemesis(nemesis: RoadmapNemesis) {
  const nemesisId = roadmapNemesisId(nemesis)
  if (nemesisId) openPreview({ kind: 'nemesis', type: nemesisId })
}

function roadmapMageAria(mage: RoadmapMage): string {
  const name = mage.mageId ? displayLocalizedMageName(mage.mageId, locale.value) : mage.name
  return t('codex.viewMage', { name })
}

function roadmapNemesisAria(nemesis: RoadmapNemesis): string {
  const nemesisId = roadmapNemesisId(nemesis)
  const name = nemesisId ? displayNemesisName(nemesisId, locale.value) : nemesis.name
  return t('codex.viewNemesis', { name })
}

function categoryLabel(category: CardCategoryFilter): string {
  return t(`codex.category.${category}` as MessageKey)
}

function cardSetLabel(set: string): string {
  if (set === 'base') return t('codex.set.base')
  if (set === 'basic_nemesis') return t('codex.set.basicNemesis')
  if (set === 'rageborne') return t('codex.set.rageborne')
  if (/^wave1(?:_|$)/.test(set)) return t('common.wave', { wave: 1 })
  if (/^wave9(?:_|$)/.test(set)) return t('common.wave', { wave: 9 })
  return set
}

const previewView = computed(() => {
  const target = preview.value
  if (!target) return null
  if (target.kind === 'card') {
    const card = getCard(target.id)
    const title = displayCardName(target.id)
    const meta = [t(cardTypeKeys[card.type] ?? 'codex.cardType.gem')]
    if (card.cost > 0) meta.push(t('codex.card.cost', { cost: card.cost }))
    const tier = 'tier' in card ? (card as { tier?: number }).tier : undefined
    if (typeof tier === 'number' && tier >= 1) meta.push(t('codex.card.tier', { tier }))
    const setLabel = cardSetLabel(card.set)
    if (setLabel) meta.push(setLabel)
    return {
      title,
      subtitle: card.name !== title ? card.name : '',
      imageUrl: cardImageUrl(target.id) ?? cardThumbUrl(target.id) ?? '',
      meta,
    }
  }
  if (target.kind === 'mage') {
    const entry = CODEX_MAGE_BY_TYPE[target.type]
    const definition = entry.definition
    const ability = displayAbilityName(target.type, locale.value) ?? ''
    const meta = [t('codex.mage.meta', { wave: definition.wave, hp: definition.hp ?? 0 })]
    if (ability) meta.push(t('codex.mage.ability', { name: ability }))
    return {
      title: displayLocalizedMageName(target.type, locale.value),
      subtitle: locale.value === 'zh' ? displayLocalizedMageName(target.type, 'en') : '',
      imageUrl: mageImageUrls(target.type)?.front ?? '',
      meta,
    }
  }
  const entry = CODEX_NEMESIS_BY_TYPE[target.type]
  const definition = entry.definition
  return {
    title: displayNemesisName(target.type),
    subtitle: locale.value === 'zh' ? displayNemesisName(target.type, 'en') : '',
    imageUrl: nemesisMatImageUrl(target.type, 'front') ?? '',
    meta: [t('codex.nemesis.meta', { wave: definition.wave ?? 0, hp: definition.hp ?? 0, difficulty: definition.difficultyLevel ?? 0 })],
  }
})

function openDialog() {
  const element = dialog.value
  if (!element || element.open) return
  element.showModal()
}

function closeDialog() {
  closePreview()
  if (dialog.value?.open) dialog.value.close()
}

function onDialogCancel(event: Event) {
  event.preventDefault()
  closeDialog()
}

function onDialogBackdropClick(event: MouseEvent) {
  if (event.target === dialog.value) closeDialog()
}

function selectTab(tab: TabId) {
  activeTab.value = tab
  search.value = ''
}

function openCardPreview(cardId: string) {
  openPreview({ kind: 'card', id: cardId })
}

function openPreview(target: PreviewTarget) {
  preview.value = target
  void nextTick(() => {
    const element = previewDialog.value
    if (element && !element.open) element.showModal()
  })
}

function closePreview() {
  if (previewDialog.value?.open) previewDialog.value.close()
  preview.value = null
}

function onPreviewCancel(event: Event) {
  event.preventDefault()
  closePreview()
}

function onPreviewBackdropClick(event: MouseEvent) {
  if (event.target === previewDialog.value) closePreview()
}
</script>

<template>
  <button class="main-menu__action" type="button" data-codex-open @click="openDialog">
    <span class="main-menu__action-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <path d="M4 5.5c2.5-.8 5.3-.6 8 1 2.7-1.6 5.5-1.8 8-1v13c-2.5-.8-5.3-.6-8 1-2.7-1.6-5.5-1.8-8-1z" />
        <path d="M12 6.5v13" />
      </svg>
    </span>
    <span class="main-menu__action-copy">
      <strong>{{ t('codex.open') }}</strong>
      <small>{{ t('codex.openHint') }}</small>
    </span>
    <span class="main-menu__action-arrow" aria-hidden="true">→</span>
  </button>

  <dialog
    ref="dialog"
    class="codex-dialog"
    :aria-label="t('codex.title')"
    data-codex-dialog
    @cancel.prevent="onDialogCancel"
    @click="onDialogBackdropClick"
    @close="preview = null"
  >
    <div class="codex-dialog__inner">
      <header class="codex-dialog__header">
        <div>
          <p class="codex-dialog__eyebrow">{{ t('codex.openHint') }}</p>
          <h2>{{ t('codex.title') }}</h2>
          <p class="codex-dialog__subtitle">{{ t('codex.subtitle') }}</p>
          <p class="codex-dialog__summary" data-codex-summary>{{ t('codex.summary', summary) }}</p>
        </div>
        <button
          class="btn codex-dialog__close"
          type="button"
          :aria-label="t('codex.close')"
          data-codex-close
          @click="closeDialog"
        >✕</button>
      </header>

      <div class="codex-dialog__toolbar">
        <div class="codex-tabs" role="tablist" :aria-label="t('codex.tablistAria')">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            class="codex-tab"
            type="button"
            role="tab"
            :id="`codex-tab-${tab.id}`"
            :aria-selected="activeTab === tab.id"
            aria-controls="codex-panel"
            :data-codex-tab="tab.id"
            @click="selectTab(tab.id)"
          >{{ t(tab.labelKey) }}</button>
        </div>
        <input
          v-model="search"
          class="codex-search"
          type="search"
          :aria-label="t('codex.searchAria')"
          :placeholder="t('codex.searchPlaceholder')"
          data-codex-search
        />
      </div>

      <div
        id="codex-panel"
        ref="body"
        class="codex-dialog__body"
        role="tabpanel"
        :aria-labelledby="`codex-tab-${activeTab}`"
        data-codex-panel
      >
        <template v-if="activeTab === 'nemeses'">
          <section
            v-for="section in nemesisSections"
            :key="section.entry.type"
            class="codex-entry"
            :data-codex-nemesis="section.entry.type"
          >
            <header class="codex-entry__header">
              <button
                class="codex-entry__art"
                type="button"
                :aria-label="t('codex.viewNemesis', { name: displayNemesisName(section.entry.type) })"
                @click="openPreview({ kind: 'nemesis', type: section.entry.type })"
              >
                <img
                  v-if="nemesisMatImageUrl(section.entry.type, 'front')"
                  :src="nemesisMatImageUrl(section.entry.type, 'front')"
                  :alt="displayNemesisName(section.entry.type)"
                  loading="lazy"
                  draggable="false"
                />
              </button>
              <div class="codex-entry__titles">
                <div class="codex-entry__heading">
                  <h3>{{ displayNemesisName(section.entry.type) }}</h3>
                  <button
                    class="codex-toggle"
                    type="button"
                    :aria-expanded="isNemesisExpanded(section.entry.type)"
                    :aria-controls="`codex-nemesis-details-${section.entry.type}`"
                    :aria-label="t(isNemesisExpanded(section.entry.type) ? 'codex.nemesis.collapseNamed' : 'codex.nemesis.expandNamed', { name: displayNemesisName(section.entry.type) })"
                    :data-codex-nemesis-toggle="section.entry.type"
                    @click="toggleNemesis(section.entry.type)"
                  >
                    <span aria-hidden="true">{{ isNemesisExpanded(section.entry.type) ? '▾' : '▸' }}</span>
                    <span>{{ t(isNemesisExpanded(section.entry.type) ? 'codex.nemesis.collapse' : 'codex.nemesis.expand') }}</span>
                  </button>
                </div>
                <p class="codex-entry__meta">
                  {{ t('codex.nemesis.meta', {
                    wave: section.entry.definition.wave ?? 0,
                    hp: section.entry.definition.hp ?? 0,
                    difficulty: section.entry.definition.difficultyLevel ?? 0,
                  }) }}
                </p>
              </div>
            </header>

            <div
              v-show="isNemesisExpanded(section.entry.type)"
              :id="`codex-nemesis-details-${section.entry.type}`"
              class="codex-entry__details"
              :data-codex-nemesis-details="section.entry.type"
            >
              <div
                v-for="group in section.tiers.filter(item => item.cardIds.length)"
                :key="group.tier"
                class="codex-group"
                :data-codex-tier="group.tier"
              >
                <h4>
                  <span>{{ t('codex.nemesis.tier', { tier: group.tier }) }}</span>
                  <span class="codex-group__count">{{ group.cardIds.length }}</span>
                </h4>
                <CodexCardGrid :card-ids="group.cardIds" @preview="openCardPreview" />
              </div>

              <div v-if="section.strikeCardIds.length" class="codex-group" data-codex-strike>
                <h4>
                  <span>{{ t('codex.nemesis.strike') }}</span>
                  <span class="codex-group__count">{{ section.strikeCardIds.length }}</span>
                </h4>
                <CodexCardGrid :card-ids="section.strikeCardIds" @preview="openCardPreview" />
              </div>

              <div v-if="section.specialCardIds.length" class="codex-group" data-codex-special>
                <h4>
                  <span>{{ t('codex.nemesis.special') }}</span>
                  <span class="codex-group__count">{{ section.specialCardIds.length }}</span>
                </h4>
                <CodexCardGrid :card-ids="section.specialCardIds" @preview="openCardPreview" />
              </div>
            </div>
          </section>

          <section v-if="basicSections.length" class="codex-entry" data-codex-basic>
            <header class="codex-entry__header">
              <div class="codex-entry__titles">
                <div class="codex-entry__heading">
                  <h3>{{ t('codex.nemesis.basic') }}</h3>
                  <button
                    class="codex-toggle"
                    type="button"
                    :aria-expanded="expandedBasic"
                    aria-controls="codex-nemesis-details-basic"
                    :aria-label="t(expandedBasic ? 'codex.nemesis.collapseNamed' : 'codex.nemesis.expandNamed', { name: t('codex.nemesis.basic') })"
                    data-codex-basic-toggle
                    @click="toggleBasic"
                  >
                    <span aria-hidden="true">{{ expandedBasic ? '▾' : '▸' }}</span>
                    <span>{{ t(expandedBasic ? 'codex.nemesis.collapse' : 'codex.nemesis.expand') }}</span>
                  </button>
                </div>
                <p class="codex-entry__meta">{{ t('codex.nemesis.basicHint') }}</p>
              </div>
            </header>
            <div
              v-show="expandedBasic"
              id="codex-nemesis-details-basic"
              class="codex-entry__details"
              data-codex-basic-details
            >
              <div
                v-for="group in basicSections"
                :key="group.tier"
                class="codex-group"
                :data-codex-tier="group.tier"
              >
                <h4>
                  <span>{{ t('codex.nemesis.tier', { tier: group.tier }) }}</span>
                  <span class="codex-group__count">{{ group.cardIds.length }}</span>
                </h4>
                <CodexCardGrid :card-ids="group.cardIds" @preview="openCardPreview" />
              </div>
            </div>
          </section>

          <p v-if="!nemesisSections.length && !basicSections.length" class="codex-empty">{{ t('codex.empty') }}</p>
        </template>

        <template v-else-if="activeTab === 'mages'">
          <section
            v-for="section in mageSections"
            :key="section.entry.type"
            class="codex-entry"
            :data-codex-mage="section.entry.type"
          >
            <header class="codex-entry__header">
              <button
                class="codex-entry__art codex-entry__art--mage"
                type="button"
                :aria-label="t('codex.viewMage', { name: displayLocalizedMageName(section.entry.type, locale) })"
                @click="openPreview({ kind: 'mage', type: section.entry.type })"
              >
                <img
                  v-if="mageImageUrls(section.entry.type)?.front"
                  :src="mageImageUrls(section.entry.type)?.front"
                  :alt="displayLocalizedMageName(section.entry.type, locale)"
                  loading="lazy"
                  draggable="false"
                />
              </button>
              <div class="codex-entry__titles">
                <h3>{{ displayLocalizedMageName(section.entry.type, locale) }}</h3>
                <p class="codex-entry__meta">
                  {{ t('codex.mage.meta', { wave: section.entry.definition.wave, hp: section.entry.definition.hp ?? 0 }) }}
                  <template v-if="displayAbilityName(section.entry.type, locale)">
                    · {{ t('codex.mage.ability', { name: displayAbilityName(section.entry.type, locale) ?? '' }) }}
                  </template>
                </p>
                <div class="codex-deck">
                  <span class="codex-deck__label">{{ t('codex.mage.startingDeck') }}</span>
                  <span
                    v-for="item in section.entry.startingDeck"
                    :key="item.cardId"
                    class="codex-deck__chip"
                  >{{ displayCardName(item.cardId) }} ×{{ item.count }}</span>
                </div>
              </div>
            </header>

            <div v-if="section.uniqueCardIds.length" class="codex-group" data-codex-unique>
              <h4>
                <span>{{ t('codex.mage.unique') }}</span>
                <span class="codex-group__count">{{ section.uniqueCardIds.length }}</span>
              </h4>
              <CodexCardGrid :card-ids="section.uniqueCardIds" @preview="openCardPreview" />
            </div>
          </section>

          <p v-if="!mageSections.length" class="codex-empty">{{ t('codex.empty') }}</p>
        </template>

        <template v-else-if="activeTab === 'cards'">
          <div class="codex-chips" role="group" :aria-label="t('codex.tab.cards')">
            <button
              class="codex-chip"
              type="button"
              :aria-pressed="cardCategory === 'all'"
              data-codex-category="all"
              @click="cardCategory = 'all'"
            >{{ categoryLabel('all') }} <span class="codex-chip__count">{{ CODEX_ALL_CARD_IDS.length }}</span></button>
            <button
              v-for="group in CODEX_CARD_GROUPS"
              :key="group.category"
              class="codex-chip"
              type="button"
              :aria-pressed="cardCategory === group.category"
              :data-codex-category="group.category"
              @click="cardCategory = group.category"
            >{{ categoryLabel(group.category) }} <span class="codex-chip__count">{{ group.cardIds.length }}</span></button>
          </div>
          <p class="codex-result-count" data-codex-card-count>{{ t('codex.cards.count', { count: filteredCardIds.length }) }}</p>
          <CodexCardGrid v-if="filteredCardIds.length" :card-ids="filteredCardIds" @preview="openCardPreview" />
          <p v-else class="codex-empty">{{ t('codex.empty') }}</p>
        </template>

        <template v-else>
          <p class="codex-result-count" data-codex-expansion-summary>
            {{ t('codex.expansions.summary', {
              seasons: ROADMAP_TOTALS.seasons,
              boxes: ROADMAP_TOTALS.boxes,
              mages: ROADMAP_TOTALS.mages,
              nemeses: ROADMAP_TOTALS.nemeses,
            }) }}
          </p>
          <section
            v-for="season in expansionSeasons"
            :key="season.id"
            class="codex-season"
            :data-codex-season="season.id"
          >
            <h3 class="codex-season__title">{{ season.label }}</h3>
            <article
              v-for="entry in season.boxes"
              :key="entry.box.id"
              class="codex-box"
              :data-codex-box="entry.box.id"
              :data-codex-box-status="entry.stats.status"
            >
              <header class="codex-box__head">
                <div class="codex-box__titles">
                  <h4>
                    <span>{{ entry.box.name }}</span>
                    <small v-if="entry.box.chineseName">{{ entry.box.chineseName }}</small>
                  </h4>
                  <div class="codex-box__badges">
                    <span class="codex-box__kind">{{ boxKindLabel(entry.box.kind) }}</span>
                    <span class="codex-box__status" :class="`is-${entry.stats.status}`">{{ boxStatusLabel(entry.stats.status) }}</span>
                  </div>
                </div>
                <ul class="codex-box__facts">
                  <li v-for="fact in boxFacts(entry.box)" :key="fact">{{ fact }}</li>
                </ul>
              </header>

              <div v-if="entry.mages.length || entry.nemeses.length" class="codex-box__roster">
                <template v-for="mage in entry.mages" :key="`mage-${entry.box.id}-${mage.name}`">
                  <button
                    v-if="mage.mageId"
                    class="codex-roster-item is-available"
                    type="button"
                    :data-codex-roster-mage="mage.mageId"
                    :aria-label="roadmapMageAria(mage)"
                    @click="openRoadmapMage(mage)"
                  >
                    <span class="codex-roster-item__name">{{ mage.name }}</span>
                    <span class="codex-roster-item__type">{{ t('codex.roster.mage') }}</span>
                    <span class="codex-roster-item__status">{{ t('roadmap.boxStatus.available') }}</span>
                  </button>
                  <span v-else class="codex-roster-item" :data-codex-roster-coming-soon="mage.name">
                    <span class="codex-roster-item__name">{{ mage.name }}</span>
                    <span class="codex-roster-item__type">{{ t('codex.roster.mage') }}</span>
                    <span class="codex-roster-item__status">{{ t('roadmap.boxStatus.coming-soon') }}</span>
                  </span>
                </template>
                <template v-for="nemesis in entry.nemeses" :key="`nemesis-${entry.box.id}-${nemesis.name}`">
                  <button
                    v-if="roadmapNemesisId(nemesis)"
                    class="codex-roster-item is-available"
                    type="button"
                    :data-codex-roster-nemesis="roadmapNemesisId(nemesis)"
                    :aria-label="roadmapNemesisAria(nemesis)"
                    @click="openRoadmapNemesis(nemesis)"
                  >
                    <span class="codex-roster-item__name">{{ nemesis.name }}</span>
                    <span class="codex-roster-item__type">{{ t('codex.roster.nemesis') }}</span>
                    <span class="codex-roster-item__status">{{ t('roadmap.boxStatus.available') }}</span>
                  </button>
                  <span v-else class="codex-roster-item" :data-codex-roster-coming-soon="nemesis.name">
                    <span class="codex-roster-item__name">{{ nemesis.name }}</span>
                    <span class="codex-roster-item__type">{{ t('codex.roster.nemesis') }}</span>
                    <span class="codex-roster-item__status">{{ t('roadmap.boxStatus.coming-soon') }}</span>
                  </span>
                </template>
              </div>
              <p v-else class="codex-box__empty">{{ t('codex.expansions.noRoster') }}</p>
            </article>
          </section>
          <p v-if="!expansionSeasons.length" class="codex-empty">{{ t('codex.empty') }}</p>
        </template>
      </div>
    </div>
  </dialog>

  <dialog
    ref="previewDialog"
    class="codex-preview-dialog"
    :aria-label="previewView?.title ?? ''"
    data-codex-preview
    @cancel.prevent="onPreviewCancel"
    @click="onPreviewBackdropClick"
    @close="preview = null"
  >
    <div v-if="previewView" class="codex-preview__panel">
      <img
        v-if="previewView.imageUrl"
        class="codex-preview__image"
        :src="previewView.imageUrl"
        :alt="previewView.title"
        draggable="false"
      />
      <div class="codex-preview__info">
        <h3>{{ previewView.title }}</h3>
        <p v-if="previewView.subtitle" class="codex-preview__subtitle">{{ previewView.subtitle }}</p>
        <p class="codex-preview__meta">{{ previewView.meta.join(' · ') }}</p>
      </div>
      <button
        class="btn codex-preview__close"
        type="button"
        :aria-label="t('codex.previewClose')"
        @click="closePreview"
      >✕</button>
    </div>
  </dialog>
</template>

<style scoped>
.codex-dialog {
  width: min(1180px, calc(100vw - 24px));
  max-width: calc(100vw - 24px);
  height: min(880px, calc(100dvh - 24px));
  max-height: calc(100dvh - 24px);
  padding: 0;
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-modal);
  background: var(--panel);
  color: var(--text);
  box-shadow: 0 22px 60px rgba(0, 0, 0, .45);
  overflow: hidden;
}

.codex-dialog::backdrop {
  background: rgba(5, 7, 12, .72);
}

.codex-dialog__inner {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  max-height: calc(100dvh - 28px);
  padding: 20px 22px;
  overflow: hidden;
  text-align: left;
}

.codex-dialog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.codex-dialog__header > div {
  min-width: 0;
}

.codex-dialog__eyebrow {
  margin: 0 0 4px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.codex-dialog__header h2 {
  margin: 0;
  color: var(--accent);
  font-size: 24px;
  line-height: 1.2;
}

.codex-dialog__subtitle,
.codex-dialog__summary {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.codex-dialog__close {
  flex: 0 0 auto;
  min-width: 36px;
  min-height: 36px;
  padding: 0;
}

.codex-dialog__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.codex-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.codex-tab {
  padding: 7px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--panel-2);
  color: var(--text);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.codex-tab[aria-selected="true"] {
  border-color: var(--accent);
  color: var(--accent);
  background: rgba(242, 202, 97, .1);
}

.codex-search {
  flex: 1 1 220px;
  max-width: 320px;
  padding: 7px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--panel-2);
  color: var(--text);
  font-size: 13px;
}

.codex-dialog__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  padding-right: 4px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.codex-entry {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid rgba(202, 213, 239, .18);
  border-radius: var(--radius-control);
  background: var(--panel-2);
}

.codex-entry__header {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.codex-entry__art {
  flex: 0 0 auto;
  width: 168px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: #0b0d12;
  overflow: hidden;
  cursor: zoom-in;
}

.codex-entry__art img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 4 / 3;
  object-fit: contain;
}

.codex-entry__art:hover,
.codex-entry__art:focus-visible {
  border-color: var(--accent);
}

.codex-entry__titles {
  min-width: 0;
  flex: 1;
}

.codex-entry__heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.codex-entry__titles h3 {
  margin: 0;
  color: var(--accent);
  font-size: 18px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.codex-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, .03);
  color: var(--text);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.3;
  cursor: pointer;
}

.codex-toggle:hover,
.codex-toggle:focus-visible {
  border-color: var(--accent);
  color: var(--accent);
}

.codex-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.codex-entry__details {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.codex-entry__meta {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.codex-group h4 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0 0 8px;
  color: var(--text);
  font-size: 13px;
  line-height: 1.3;
}

.codex-group__count {
  flex: 0 0 auto;
  min-width: 26px;
  padding: 2px 7px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.codex-deck {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 8px;
  margin-top: 6px;
  font-size: 12px;
}

.codex-deck__label {
  color: var(--muted);
  font-weight: 700;
}

.codex-deck__chip {
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  color: var(--text);
  white-space: nowrap;
}

.codex-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.codex-chip {
  padding: 5px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--panel-2);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}

.codex-chip[aria-pressed="true"] {
  border-color: var(--accent);
  color: var(--accent);
}

.codex-chip__count {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.codex-result-count {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}

.codex-empty {
  margin: 0;
  padding: 18px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}

.codex-preview-dialog {
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 24px);
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-modal);
  background: var(--panel);
  color: var(--text);
  overflow: hidden;
}

.codex-preview-dialog::backdrop {
  background: rgba(4, 6, 10, .82);
}

.codex-preview__panel {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 16px;
  max-width: min(920px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 16px;
  overflow: auto;
  text-align: left;
}

.codex-preview__image {
  display: block;
  width: auto;
  height: auto;
  max-width: min(460px, 52vw);
  max-height: calc(100dvh - 88px);
  border-radius: 8px;
}

.codex-preview__info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-right: 30px;
}

.codex-preview__info h3 {
  margin: 0;
  color: var(--accent);
  font-size: 18px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.codex-preview__subtitle {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}

.codex-preview__meta {
  margin: 0;
  color: var(--text);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.codex-preview__close {
  position: absolute;
  top: 8px;
  right: 8px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
}

.codex-season {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.codex-season__title {
  margin: 0;
  color: var(--accent);
  font-size: 14px;
  line-height: 1.3;
  letter-spacing: .4px;
}

.codex-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid rgba(202, 213, 239, .18);
  border-radius: var(--radius-control);
  background: var(--panel-2);
}

.codex-box__head {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.codex-box__titles {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
}

.codex-box__titles h4 {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  margin: 0;
  color: var(--text);
  font-size: 14px;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.codex-box__titles h4 small {
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}

.codex-box__badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
}

.codex-box__kind,
.codex-box__status {
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  color: var(--muted);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.codex-box__status.is-available {
  border-color: rgba(155, 214, 160, .45);
  color: #a9e0ae;
}

.codex-box__status.is-partial {
  border-color: rgba(242, 202, 97, .45);
  color: var(--accent);
}

.codex-box__facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.codex-box__facts li {
  padding: 2px 8px;
  border: 1px solid rgba(202, 213, 239, .16);
  border-radius: var(--radius-pill);
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.codex-box__roster {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.codex-roster-item {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  padding: 5px 8px;
  border: 1px solid rgba(202, 213, 239, .18);
  border-radius: var(--radius-control);
  background: rgba(255, 255, 255, .02);
  color: inherit;
  font: inherit;
  font-size: 12px;
  text-align: left;
}

button.codex-roster-item {
  cursor: zoom-in;
}

button.codex-roster-item:hover,
button.codex-roster-item:focus-visible {
  border-color: var(--accent);
}

.codex-roster-item.is-available {
  border-color: rgba(155, 214, 160, .35);
}

.codex-roster-item__name {
  color: var(--text);
  font-size: 12px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.codex-roster-item__type {
  color: var(--muted);
  font-size: 11px;
}

.codex-roster-item__status {
  padding: 1px 7px;
  border: 1px solid rgba(242, 202, 97, .45);
  border-radius: var(--radius-pill);
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

.codex-roster-item.is-available .codex-roster-item__status {
  border-color: rgba(155, 214, 160, .45);
  color: #a9e0ae;
}

.codex-box__empty {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}

@media (max-width: 760px) {
  .codex-dialog {
    width: calc(100vw - 12px);
    max-width: calc(100vw - 12px);
    height: calc(100dvh - 12px);
    max-height: calc(100dvh - 12px);
  }

  .codex-dialog__inner {
    max-height: calc(100dvh - 16px);
    gap: 10px;
    padding: 14px 12px;
  }

  .codex-dialog__header h2 {
    font-size: 20px;
  }

  .codex-entry {
    padding: 10px;
  }

  .codex-entry__header {
    gap: 10px;
  }

  .codex-entry__art {
    width: 104px;
  }

  .codex-entry__titles h3 {
    font-size: 16px;
  }

  .codex-search {
    max-width: none;
    width: 100%;
  }

  .codex-preview__panel {
    flex-direction: column;
    align-items: center;
  }

  .codex-preview__image {
    max-width: min(360px, 86vw);
    max-height: 60dvh;
  }

  .codex-preview__info {
    padding-right: 0;
    width: 100%;
  }
}
</style>
