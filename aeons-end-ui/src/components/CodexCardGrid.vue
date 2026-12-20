<script setup lang="ts">
import { getCard } from '@engine/data'
import type { CardType } from '@engine/types'
import { cardThumbUrl } from '../card-images'
import { displayCardName } from '../i18n/display'
import { useI18n, type MessageKey } from '../i18n'

const props = defineProps<{ cardIds: string[] }>()
const emit = defineEmits<{ (event: 'preview', cardId: string): void }>()

const { t } = useI18n()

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

function cardMeta(cardId: string): string {
  const card = getCard(cardId)
  const parts = [t(cardTypeKeys[card.type] ?? 'codex.cardType.gem')]
  if (card.cost > 0) parts.push(t('codex.card.cost', { cost: card.cost }))
  return parts.join(' · ')
}
</script>

<template>
  <ul class="codex-card-grid">
    <li v-for="cardId in props.cardIds" :key="cardId">
      <button
        class="codex-card"
        type="button"
        :data-codex-card="cardId"
        :aria-label="t('codex.viewCard', { name: displayCardName(cardId) })"
        @click="emit('preview', cardId)"
      >
        <span class="codex-card__frame">
          <img
            v-if="cardThumbUrl(cardId)"
            :src="cardThumbUrl(cardId)"
            :alt="displayCardName(cardId)"
            loading="lazy"
            draggable="false"
          />
        </span>
        <span class="codex-card__name">{{ displayCardName(cardId) }}</span>
        <span class="codex-card__meta">{{ cardMeta(cardId) }}</span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.codex-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.codex-card-grid li {
  min-width: 0;
}

.codex-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  text-align: left;
  cursor: zoom-in;
}

.codex-card__frame {
  display: block;
  aspect-ratio: 500 / 702;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: #0b0d12;
  overflow: hidden;
}

.codex-card__frame img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.codex-card:hover .codex-card__frame,
.codex-card:focus-visible .codex-card__frame {
  border-color: var(--accent);
}

.codex-card__name {
  color: var(--text);
  font-size: 11px;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.codex-card__meta {
  color: var(--muted);
  font-size: 10px;
  line-height: 1.2;
}
</style>
