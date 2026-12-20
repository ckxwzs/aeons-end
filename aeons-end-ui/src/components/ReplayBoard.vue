<script setup lang="ts">
import { computed } from 'vue'
import type { GameState, PlayerState, Phase } from '@engine/types'
import { displayCardName, displayLocalizedMageName, displayNemesisName } from '../i18n/display'
import { translateEngineText } from '../i18n/engine'
import { formatMageNamesInText } from '../game/display-name'
import { playerCardBackUrl } from '../card-images'
import { useI18n } from '../i18n'
import CardSurface from './CardSurface.vue'

const props = defineProps<{
  game: GameState
}>()

const { t, locale } = useI18n()

const PHASE_KEYS: Record<Phase, Parameters<typeof t>[0]> = {
  casting: 'replayBoard.phase.casting',
  main: 'replayBoard.phase.main',
  draw: 'replayBoard.phase.draw',
  nemesis_main: 'replayBoard.phase.nemesis_main',
  nemesis_draw: 'replayBoard.phase.nemesis_draw',
}

const nemesisName = computed(() => displayNemesisName(props.game.nemesis.type))

const currentActorName = computed(() => {
  if (props.game.currentTurn === 'nemesis') return nemesisName.value
  const player = props.game.players.find(candidate => candidate.id === props.game.currentTurn)
  return player ? displayLocalizedMageName(player.mageType, locale.value) : props.game.currentTurn
})

const phaseLabel = computed(() => t(PHASE_KEYS[props.game.currentPhase]))

const pendingDecisionTitle = computed(() => {
  const decision = props.game.pendingDecision
  if (!decision) return ''
  const text = translateEngineText(locale.value, decision.prompt, decision.promptKey, decision.promptParams)
  return formatMageNamesInText(text, props.game.players.map(player => player.mageType))
})

function playerName(player: PlayerState): string {
  return displayLocalizedMageName(player.mageType, locale.value)
}

function presentBreaches(player: PlayerState) {
  return player.breaches.filter(breach => breach.present !== false)
}

function breachPreppedSpells(player: PlayerState, breachIndex: number) {
  const breach = player.breaches.find(candidate => candidate.index === breachIndex)
  if (!breach) return []
  return breach.prepSpells.map((cardId, index) => ({
    key: `${player.id}-breach-${breach.index}-${index}`,
    cardId,
    faceDown: breach.preppedSpellFaceDown?.[index] === true,
  }))
}

function resourceEntries(player: PlayerState) {
  const entries = [
    { key: 'aether', label: t('replayBoard.aetherTokens'), value: player.aetherTokens ?? 0 },
    { key: 'pulse', label: t('replayBoard.pulseTokens'), value: player.pulseTokens ?? 0 },
    { key: 'knowledge', label: t('replayBoard.knowledge'), value: player.knowledge ?? 0 },
    { key: 'doom', label: t('replayBoard.doomTokens'), value: player.doomTokens ?? 0 },
  ]
  return entries.filter(entry => entry.value > 0)
}

const marketPiles = computed(() => props.game.market.piles.map((pile, index) => ({
  key: `${pile.cardId}-${index}`,
  cardId: pile.cardId,
  name: displayCardName(pile.cardId),
  remaining: pile.remaining,
})))

const nemesisPlayArea = computed(() => props.game.nemesis.playArea.map((card, index) => ({
  key: card.instanceId ?? `nemesis-play-${index}`,
  cardId: card.cardId,
  name: displayCardName(card.cardId),
  lifeTokens: card.lifeTokens,
  powerTokens: card.powerTokens,
})))
</script>

<template>
  <div class="replay-board" role="region" :aria-label="t('replayBoard.title')">
    <header class="replay-board__header">
      <h2 class="replay-board__title">{{ t('replayBoard.title') }}</h2>
      <span class="replay-board__badge">{{ t('replayBoard.readonly') }}</span>
      <strong v-if="game.gameOver" data-replay-result role="status">
        {{ t(game.winner === 'players' ? 'gameover.victory' : 'gameover.defeat') }}
      </strong>
      <dl class="replay-board__summary">
        <div class="replay-board__summary-item">
          <dt>{{ t('replayBoard.round') }}</dt>
          <dd>{{ game.round }}</dd>
        </div>
        <div class="replay-board__summary-item">
          <dt>{{ t('replayBoard.turn') }}</dt>
          <dd>{{ currentActorName }}</dd>
        </div>
        <div class="replay-board__summary-item">
          <dt>{{ t('replayBoard.phase') }}</dt>
          <dd>{{ phaseLabel }}</dd>
        </div>
      </dl>
    </header>

    <section class="replay-board__decision" :aria-label="t('replayBoard.pendingDecision')">
      <span class="replay-board__section-label">{{ t('replayBoard.pendingDecision') }}</span>
      <p class="replay-board__decision-title">
        {{ pendingDecisionTitle || t('replayBoard.noPendingDecision') }}
      </p>
    </section>

    <section class="replay-board__section" :aria-label="t('replayBoard.nemesis')">
      <div class="replay-board__section-head">
        <h3>{{ t('replayBoard.nemesis') }}</h3>
        <span class="replay-board__name">{{ nemesisName }}</span>
      </div>
      <div class="replay-board__stats">
        <span class="replay-board__stat">
          {{ t('replayBoard.life') }}: {{ game.nemesis.hp }} / {{ game.nemesis.maxHp }}
        </span>
        <span class="replay-board__stat">
          {{ t('replayBoard.gravehold') }}: {{ game.gravehold.hp }} / {{ game.gravehold.maxHp }}
        </span>
        <span class="replay-board__stat">
          {{ t('replayBoard.deck') }}: {{ game.nemesis.deck.length }}
        </span>
        <span class="replay-board__stat">
          {{ t('replayBoard.discard') }}: {{ game.nemesis.discard.length }}
        </span>
      </div>
      <div class="replay-board__pile-label">{{ t('replayBoard.inPlay') }}</div>
      <div v-if="nemesisPlayArea.length" class="replay-board__cards">
        <div v-for="card in nemesisPlayArea" :key="card.key" class="replay-board__card-item">
          <CardSurface base-class="replay-board__card" size="mini" :card-id="card.cardId" :image-alt="card.name" />
          <div class="replay-board__card-meta">
            <span class="replay-board__card-name">{{ card.name }}</span>
            <span v-if="card.lifeTokens != null" class="replay-board__token">
              {{ t('replayBoard.lifeTokens') }}: {{ card.lifeTokens }}
            </span>
            <span v-if="card.powerTokens != null" class="replay-board__token">
              {{ t('replayBoard.powerTokens') }}: {{ card.powerTokens }}
            </span>
          </div>
        </div>
      </div>
      <p v-else class="replay-board__empty">{{ t('replayBoard.noCards') }}</p>
    </section>

    <section class="replay-board__section" :aria-label="t('replayBoard.market')">
      <div class="replay-board__section-head">
        <h3>{{ t('replayBoard.market') }}</h3>
      </div>
      <div class="replay-board__cards">
        <div v-for="pile in marketPiles" :key="pile.key" class="replay-board__card-item">
          <CardSurface base-class="replay-board__card" size="mini" :card-id="pile.cardId" :image-alt="pile.name" />
          <div class="replay-board__card-meta">
            <span class="replay-board__card-name">{{ pile.name }}</span>
            <span class="replay-board__token">
              {{ pile.remaining > 0 ? `${t('replayBoard.remaining')}: ${pile.remaining}` : t('replayBoard.emptyPile') }}
            </span>
          </div>
        </div>
      </div>
    </section>

    <section class="replay-board__section" :aria-label="t('replayBoard.players')">
      <div class="replay-board__section-head">
        <h3>{{ t('replayBoard.players') }}</h3>
      </div>
      <div class="replay-board__players">
        <article v-for="player in game.players" :key="player.id" class="replay-board__player">
          <div class="replay-board__player-head">
            <h4>{{ playerName(player) }}</h4>
            <span class="replay-board__stat">{{ t('replayBoard.life') }}: {{ player.hp }} / {{ player.maxHp }}</span>
            <span class="replay-board__stat">{{ t('replayBoard.charge') }}: {{ player.charge }} / {{ player.chargeThreshold }}</span>
          </div>
          <div v-if="resourceEntries(player).length" class="replay-board__stats">
            <span v-for="entry in resourceEntries(player)" :key="entry.key" class="replay-board__stat">
              {{ entry.label }}: {{ entry.value }}
            </span>
          </div>

          <div class="replay-board__pile-label">{{ t('replayBoard.hand') }}</div>
          <div v-if="player.hand.length" class="replay-board__cards">
            <div v-for="(cardId, index) in player.hand" :key="`hand-${player.id}-${index}`" class="replay-board__card-item">
              <CardSurface base-class="replay-board__card" size="mini" :card-id="cardId" :image-alt="displayCardName(cardId)" />
              <span class="replay-board__card-name">{{ displayCardName(cardId) }}</span>
            </div>
          </div>
          <p v-else class="replay-board__empty">{{ t('replayBoard.noCards') }}</p>

          <div class="replay-board__pile-label">{{ t('replayBoard.preppedSpells') }}</div>
          <div class="replay-board__breaches">
            <div v-for="breach in presentBreaches(player)" :key="`breach-${player.id}-${breach.index}`" class="replay-board__breach">
              <span class="replay-board__breach-label">{{ t('replayBoard.breach') }} {{ breach.index + 1 }}</span>
              <div v-if="breachPreppedSpells(player, breach.index).length" class="replay-board__cards">
                <div
                  v-for="spell in breachPreppedSpells(player, breach.index)"
                  :key="spell.key"
                  class="replay-board__card-item"
                >
                  <CardSurface
                    v-if="spell.faceDown"
                    base-class="replay-board__card"
                    size="mini"
                    :image-url="playerCardBackUrl()"
                    :image-alt="t('replayBoard.hiddenCard')"
                  />
                  <CardSurface
                    v-else
                    base-class="replay-board__card"
                    size="mini"
                    :card-id="spell.cardId"
                    :image-alt="displayCardName(spell.cardId)"
                  />
                  <span class="replay-board__card-name">
                    {{ spell.faceDown ? t('replayBoard.hiddenCard') : displayCardName(spell.cardId) }}
                  </span>
                </div>
              </div>
              <span v-else class="replay-board__empty">{{ t('replayBoard.noCards') }}</span>
            </div>
          </div>

          <div class="replay-board__stats">
            <span class="replay-board__stat">{{ t('replayBoard.deck') }}: {{ player.deck.length }}</span>
            <span class="replay-board__stat">{{ t('replayBoard.discard') }}: {{ player.discard.length }}</span>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>

<style scoped>
.replay-board {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4);
  background: var(--panel-glass-strong);
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-panel);
  color: var(--text);
  font-size: var(--font-size-control);
  min-width: 0;
}

.replay-board__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}

.replay-board__title {
  margin: 0;
  font-size: 1.1em;
}

.replay-board__badge {
  padding: var(--space-1) var(--space-2);
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-control);
  color: var(--muted);
  font-size: var(--font-size-small);
}

.replay-board__summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin: 0 0 0 auto;
}

.replay-board__summary-item {
  display: flex;
  align-items: baseline;
  gap: var(--space-1);
  min-width: 0;
}

.replay-board__summary-item dt {
  color: var(--muted);
  font-size: var(--font-size-small);
}

.replay-board__summary-item dd {
  margin: 0;
  font-weight: 600;
}

.replay-board__decision {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  background: var(--panel-2);
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-control);
  min-width: 0;
}

.replay-board__section-label {
  color: var(--muted);
  font-size: var(--font-size-small);
}

.replay-board__decision-title {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.replay-board__section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.replay-board__section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2);
}

.replay-board__section-head h3 {
  margin: 0;
  font-size: 1em;
}

.replay-board__name {
  color: var(--muted);
  font-weight: 600;
}

.replay-board__players {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: var(--space-4);
}

.replay-board__player {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  background: var(--panel-2);
  border: var(--pixel-border-width) solid var(--border);
  border-radius: var(--radius-control);
  min-width: 0;
}

.replay-board__player-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-3);
}

.replay-board__player-head h4 {
  margin: 0;
  font-size: 1em;
}

.replay-board__stats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
}

.replay-board__stat {
  color: var(--muted);
  font-size: var(--font-size-small);
  font-variant-numeric: tabular-nums;
}

.replay-board__pile-label {
  color: var(--muted);
  font-size: var(--font-size-small);
}

.replay-board__cards {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  min-width: 0;
}

.replay-board__card-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  width: 72px;
  min-width: 0;
}

.replay-board__card {
  width: 72px;
  max-width: 100%;
  aspect-ratio: 63 / 88;
}

.replay-board__card-meta {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 100%;
}

.replay-board__card-name {
  max-width: 100%;
  overflow: hidden;
  font-size: var(--font-size-small);
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.replay-board__token {
  color: var(--muted);
  font-size: var(--font-size-small);
  font-variant-numeric: tabular-nums;
}

.replay-board__breaches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.replay-board__breach {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.replay-board__breach-label {
  color: var(--muted);
  font-size: var(--font-size-small);
}

.replay-board__empty {
  margin: 0;
  color: var(--muted);
  font-size: var(--font-size-small);
}

@media (max-width: 720px) {
  .replay-board {
    padding: var(--space-3);
    gap: var(--space-3);
  }

  .replay-board__summary {
    margin-left: 0;
  }

  .replay-board__players {
    grid-template-columns: 1fr;
  }

  .replay-board__card-item,
  .replay-board__card {
    width: 60px;
  }
}
</style>
