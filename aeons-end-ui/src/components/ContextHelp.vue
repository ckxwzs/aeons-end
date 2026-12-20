<script setup lang="ts">
import { computed } from 'vue'
import { getNemesisDefinition } from '@engine/data'
import { keywords } from '../game/card-keywords'
import { hasMessageKey } from '../i18n'
import { getMainPhaseActionHint } from '@engine/engine'
import { cloneGameState } from '../game/game-persistence'
import { decisionGuidance } from '../game/decision-guidance'
import { useGame } from '../game/useGame'
import { displayLocalizedMageName, displayNemesisName } from '../i18n/display'
import { useEngineI18n } from '../i18n/engine'

defineProps<{ inline?: boolean }>()
const { state } = useGame()
const { t, text, optionLabel } = useEngineI18n()
const game = computed(() => state.game)
const decision = computed(() => game.value?.pendingDecision)
const nemesis = computed(() => game.value && getNemesisDefinition(game.value.nemesis.definitionId || game.value.nemesis.type))
const specialRules = computed(() => {
  const key = `rules.nemesis.${nemesis.value?.type}`
  return hasMessageKey(key) ? t(key) : ''
})
const phase = computed(() => decision.value?.kind.startsWith('select_setup_') ? 'setup' : state.phase)
const phaseKey = {
  setup: 'phase.setup', casting: 'phase.casting', main: 'phase.main', discard_order: 'phase.discard',
  nemesis_main: 'phase.nemesisMain', nemesis_draw: 'phase.nemesisDraw', gameover: 'phase.gameover',
} as const
const actor = computed(() => {
  const g = game.value
  if (!g || phase.value === 'setup' || phase.value === 'gameover') return ''
  if (g.currentTurn === 'nemesis') return displayNemesisName(g.nemesis.definitionId || g.nemesis.type)
  const player = g.players.find(item => item.id === g.currentTurn)
  return player ? displayLocalizedMageName(player.mageType) : ''
})
const action = computed(() => {
  const g = game.value
  if (!g || phase.value !== 'main' || g.currentPhase !== 'main' || g.gameOver || g.pendingDecision ||
    g.pendingEffect || g.pendingNemesisDiscard || state.cardMotionBatchActive || state.turnTransitionActive ||
    !g.players.some(player => player.id === g.currentTurn)) return ''
  // Engine queries may initialize missing collections in older saves. Keep help read-only.
  const hint = getMainPhaseActionHint(cloneGameState(g), g.currentTurn)
  if (!hint) return t('rules.endTurn')
  const label = optionLabel(hint)
  const owner = g.players.find(player => player.id === hint.viewPlayerId)
  return owner && owner.id !== state.selectedPlayer
    ? t('controls.switchArea', { label, name: displayLocalizedMageName(owner.mageType) }) : label
})
</script>

<template>
  <aside v-if="inline && game" class="beginner-guidance" role="status" aria-atomic="true">
    <strong>{{ t(phaseKey[phase]) }}</strong>
    <span v-if="decision" class="beginner-guidance__decision">{{ decisionGuidance(decision) }}</span>
    <template v-else>
      <span>{{ t(`guidance.${phase}`) }}</span>
      <span v-if="action" class="beginner-guidance__action">{{ t('rules.next') }} {{ action }}</span>
    </template>
  </aside>
  <section v-else-if="game" class="help-section context-help__current">
    <h3>{{ t('rules.now') }}</h3>
    <strong>{{ t(phaseKey[phase]) }}<template v-if="actor"> · {{ actor }}</template></strong>
    <p>{{ t(`rules.phase.${phase}`) }}</p>
    <template v-if="decision">
      <strong>{{ t('rules.choice') }}</strong>
      <p v-if="decision.kind !== 'await_card_motions'">{{ text(decision.prompt, decision.promptKey, decision.promptParams) }}</p>
      <p class="context-help__decision">{{ decisionGuidance(decision) }}</p>
    </template>
    <p v-else-if="action" class="context-help__action"><strong>{{ t('rules.next') }}</strong> {{ action }}</p>
  </section>
  <section v-if="!inline && game" class="help-section context-help__reference" :aria-label="t('rules.keywords')">
    <details v-if="nemesis" class="context-help__nemesis">
      <summary>{{ t('rules.boss') }} · {{ displayNemesisName(nemesis.type) }} · {{ t(`setup.difficulty.${game.nemesis.difficulty}`) }}</summary>
      <strong>{{ t('rules.loss') }}</strong>
      <ul>
        <li>{{ t(game.players.length === 1 ? 'party.soloLoss' : 'rules.normalLoss') }}</li>
        <li v-if="nemesis.lifeLossThreshold != null">{{ t('rules.threshold', { limit: nemesis.lifeLossThreshold, hp: game.nemesis.hp }) }}</li>
        <li v-if="nemesis.deckEmptyLoses">{{ t('rules.deckEmpty') }}</li>
        <li v-if="nemesis.specificPileKind === 'devoured'">{{ t('rules.devoured') }}</li>
      </ul>
      <p>{{ specialRules }}</p>
    </details>
    <details class="context-help__keywords">
      <summary>{{ t('rules.keywords') }}</summary>
      <dl>
        <template v-for="term in keywords" :key="term">
          <dt>{{ t(`rules.term.${term}`) }}</dt>
          <dd>{{ t(`rules.meaning.${term}`) }}</dd>
        </template>
      </dl>
    </details>
  </section>
</template>
