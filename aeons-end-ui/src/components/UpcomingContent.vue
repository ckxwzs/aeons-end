<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n, type MessageKey } from '../i18n'
import { ROADMAP_SEASONS, ROADMAP_TOTALS, roadmapBoxStats, type RoadmapBox } from '../game/content-roadmap'

const { locale, t } = useI18n()
const dialog = ref<HTMLDialogElement | null>(null)

const seasons = computed(() => ROADMAP_SEASONS.map(season => ({
  id: season.id,
  label: locale.value === 'zh' ? season.zhName : season.enName,
  boxes: season.boxes.map(box => ({
    box,
    stats: roadmapBoxStats(box),
  })),
})))

const summary = {
  seasons: ROADMAP_TOTALS.seasons,
  boxes: ROADMAP_TOTALS.boxes,
  mages: ROADMAP_TOTALS.mages,
  magesAvailable: ROADMAP_TOTALS.availableMages,
  nemeses: ROADMAP_TOTALS.nemeses,
  nemesesAvailable: ROADMAP_TOTALS.availableNemeses,
}

function boxKindLabel(box: RoadmapBox): string {
  return t(`roadmap.boxKind.${box.kind}` as MessageKey)
}

function boxStatusLabel(box: RoadmapBox): string {
  return t(`roadmap.boxStatus.${roadmapBoxStats(box).status}` as MessageKey)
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

function openDialog() {
  const element = dialog.value
  if (!element || element.open) return
  element.showModal()
}

function closeDialog() {
  if (dialog.value?.open) dialog.value.close()
}

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialog.value) closeDialog()
}
</script>

<template>
  <button class="main-menu__action" type="button" data-upcoming-open @click="openDialog">
    <span class="main-menu__action-icon" aria-hidden="true">…</span>
    <span class="main-menu__action-copy">
      <strong>{{ t('upcoming.open') }}</strong>
      <small>{{ t('upcoming.openHint') }}</small>
    </span>
    <span class="main-menu__action-arrow" aria-hidden="true">→</span>
  </button>

  <dialog
    ref="dialog"
    class="upcoming-content-dialog"
    :aria-label="t('upcoming.title')"
    data-upcoming-dialog
    @cancel.prevent="closeDialog"
    @click="onBackdropClick"
  >
    <div class="upcoming-content-dialog__inner">
      <header class="upcoming-content-dialog__header">
        <div>
          <p class="upcoming-content-dialog__eyebrow">{{ t('upcoming.openHint') }}</p>
          <h2>{{ t('upcoming.title') }}</h2>
          <p class="upcoming-content-dialog__subtitle">{{ t('upcoming.subtitle') }}</p>
        </div>
        <button
          class="btn upcoming-content-dialog__close"
          type="button"
          :aria-label="t('upcoming.close')"
          @click="closeDialog"
        >✕</button>
      </header>

      <p class="upcoming-content-dialog__summary" data-upcoming-summary>{{ t('upcoming.summarySeasons', summary) }}</p>

      <div class="upcoming-content-dialog__body" data-upcoming-list>
        <section
          v-for="season in seasons"
          :key="season.id"
          class="upcoming-content-season"
          :data-upcoming-season="season.id"
        >
          <h3 class="upcoming-content-season__title">{{ season.label }}</h3>

          <article
            v-for="entry in season.boxes"
            :key="entry.box.id"
            class="upcoming-content-box"
            :data-upcoming-box="entry.box.id"
            :data-upcoming-status="entry.stats.status"
          >
            <header class="upcoming-content-box__head">
              <div class="upcoming-content-box__title-row">
                <h4>
                  <span>{{ entry.box.name }}</span>
                  <span v-if="entry.box.chineseName" class="upcoming-content-box__zh">{{ entry.box.chineseName }}</span>
                </h4>
                <span class="upcoming-content-box__kind">{{ boxKindLabel(entry.box) }}</span>
                <span class="upcoming-content-box__status" :class="`is-${entry.stats.status}`">{{ boxStatusLabel(entry.box) }}</span>
              </div>
              <ul class="upcoming-content-box__facts">
                <li v-for="fact in boxFacts(entry.box)" :key="fact">{{ fact }}</li>
              </ul>
            </header>

            <div v-if="entry.box.mages.length || entry.box.nemeses.length" class="upcoming-content-box__roster">
              <span
                v-for="mage in entry.box.mages"
                :key="`mage-${entry.box.id}-${mage.name}`"
                class="upcoming-content-item"
                :class="{ 'is-available': !!mage.mageId }"
                :data-upcoming-type="'mage'"
                :data-upcoming-available="mage.mageId ? 'true' : 'false'"
              >
                <span class="upcoming-content-item__name">{{ mage.name }}</span>
                <span class="upcoming-content-item__type">{{ t('upcoming.type.mage') }}</span>
                <span class="upcoming-content-item__status">{{ mage.mageId ? t('roadmap.boxStatus.available') : t('upcoming.status') }}</span>
              </span>
              <span
                v-for="nemesis in entry.box.nemeses"
                :key="`nemesis-${entry.box.id}-${nemesis.name}`"
                class="upcoming-content-item"
                :class="{ 'is-available': !!nemesis.nemesisId }"
                :data-upcoming-type="'nemesis'"
                :data-upcoming-available="nemesis.nemesisId ? 'true' : 'false'"
              >
                <span class="upcoming-content-item__name">{{ nemesis.name }}</span>
                <span class="upcoming-content-item__type">{{ t('upcoming.type.nemesis') }}</span>
                <span class="upcoming-content-item__status">{{ nemesis.nemesisId ? t('roadmap.boxStatus.available') : t('upcoming.status') }}</span>
              </span>
            </div>
            <p v-else class="upcoming-content-box__empty">{{ t('upcoming.noRoster') }}</p>
          </article>
        </section>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.upcoming-content-dialog {
  width: min(900px, calc(100vw - 24px));
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 24px);
  padding: 0;
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-modal);
  background: var(--panel);
  color: var(--text);
  box-shadow: 0 22px 60px rgba(0, 0, 0, .45);
  overflow: hidden;
}

.upcoming-content-dialog::backdrop {
  background: rgba(5, 7, 12, .72);
}

.upcoming-content-dialog__inner {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: calc(100dvh - 28px);
  padding: 20px 22px;
  overflow: hidden;
  text-align: left;
}

.upcoming-content-dialog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.upcoming-content-dialog__header > div {
  min-width: 0;
}

.upcoming-content-dialog__eyebrow {
  margin: 0 0 4px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.upcoming-content-dialog__header h2 {
  margin: 0;
  color: var(--accent);
  font-size: 24px;
  line-height: 1.2;
}

.upcoming-content-dialog__subtitle,
.upcoming-content-dialog__summary {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.upcoming-content-dialog__close {
  flex: 0 0 auto;
  min-width: 36px;
  min-height: 36px;
  padding: 0;
}

.upcoming-content-dialog__body {
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: 14px;
  padding-right: 4px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.upcoming-content-season {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.upcoming-content-season__title {
  margin: 0;
  color: var(--accent);
  font-size: 14px;
  line-height: 1.3;
  letter-spacing: .4px;
}

.upcoming-content-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid rgba(202, 213, 239, .18);
  border-radius: var(--radius-control);
  background: var(--panel-2);
}

.upcoming-content-box__head {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.upcoming-content-box__title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
}

.upcoming-content-box__title-row h4 {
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

.upcoming-content-box__zh {
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}

.upcoming-content-box__kind,
.upcoming-content-box__status {
  flex: 0 0 auto;
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  color: var(--muted);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.upcoming-content-box__status.is-available {
  border-color: rgba(155, 214, 160, .45);
  color: #a9e0ae;
}

.upcoming-content-box__status.is-partial {
  border-color: rgba(242, 202, 97, .45);
  color: var(--accent);
}

.upcoming-content-box__facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.upcoming-content-box__facts li {
  padding: 2px 8px;
  border: 1px solid rgba(202, 213, 239, .16);
  border-radius: var(--radius-pill);
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.upcoming-content-box__roster {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.upcoming-content-item {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  padding: 5px 8px;
  border: 1px solid rgba(202, 213, 239, .18);
  border-radius: var(--radius-control);
  background: rgba(255, 255, 255, .02);
  font-size: 12px;
}

.upcoming-content-item.is-available {
  border-color: rgba(155, 214, 160, .35);
}

.upcoming-content-item__name {
  color: var(--text);
  font-size: 12px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.upcoming-content-item__type,
.upcoming-content-item__zh {
  flex: 0 0 auto;
  color: var(--muted);
  overflow-wrap: anywhere;
}

.upcoming-content-item__status {
  flex: 0 0 auto;
  padding: 1px 7px;
  border: 1px solid rgba(242, 202, 97, .45);
  border-radius: var(--radius-pill);
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

.upcoming-content-item.is-available .upcoming-content-item__status {
  border-color: rgba(155, 214, 160, .45);
  color: #a9e0ae;
}

.upcoming-content-box__empty {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}

@media (max-width: 760px) {
  .upcoming-content-dialog {
    width: calc(100vw - 16px);
    max-width: calc(100vw - 16px);
    max-height: calc(100dvh - 16px);
  }

  .upcoming-content-dialog__inner {
    max-height: calc(100dvh - 20px);
    gap: 10px;
    padding: 14px 12px;
  }

  .upcoming-content-dialog__header h2 {
    font-size: 20px;
  }

  .upcoming-content-box {
    padding: 8px;
  }
}
</style>
