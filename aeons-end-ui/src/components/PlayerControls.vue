<script setup lang="ts">
import aetherIconUrl from '../../../image-database/common images/Aether.png'
import knowledgeIconUrl from '../../../image-database/common images/Knowledge.png'
import { aetherTokenImageUrl, pulseTokenImageUrl } from '../card-images'
import TouchCardPreview from './TouchCardPreview.vue'
import GameThemeSwitcher from './GameThemeSwitcher.vue'
import GameMenu from './GameMenu.vue'
import UiPreferencesControl from './UiPreferencesControl.vue'
import BoardActionButton from './battle-board/BoardActionButton.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { getCard } from '@engine/data'
import { useI18n } from '../i18n'
import { useGame } from '../game/useGame'
import { displayCardName } from '../i18n/display'
import { prepHelpEn, prepHelpZh, type PrepHelpKey } from '../i18n/messages/prep-help'

const { t, locale } = useI18n()
const { state, toRoman, toMainPhase } = useGame()

function prepMessage(key: PrepHelpKey, params: Record<string, string | number> = {}): string {
  const message = (locale.value === 'zh' ? prepHelpZh : prepHelpEn)[key]
  return typeof message === 'function' ? message(params) : message
}

function passivePreppedChargeAmount(cardId: string): number {
  const blocks = (getCard(cardId).effects ?? []).filter(block =>
    block.trigger.kind === 'while_prepped' && block.trigger.phase === 'on_suffer_damage')
  if (blocks.length === 0) return 0
  let total = 0
  for (const block of blocks) {
    for (const effect of block.effects) {
      if (effect.kind !== 'gain_charge') return 0
      total += Math.max(0, effect.amount)
    }
  }
  return total
}

const derivedPrepNotice = computed(() => {
  const game = state.game
  if (!game) return null
  if (state.phase === 'casting' && state.mainPhaseBlockedCards.length > 0) {
    const spells = state.mainPhaseBlockedCards.map(item =>
      prepMessage('prepHelp.mustCast.item', {
        card: displayCardName(item.cardId),
        breach: toRoman(item.breachIndex),
      }))
    return {
      tone: 'warn' as const,
      title: prepMessage('prepHelp.mustCast.title'),
      detail: prepMessage('prepHelp.mustCast.detail', {
        spells: spells.join(locale.value === 'zh' ? '；' : '; '),
      }),
    }
  }
  const pending = game.pendingDecision
  if (state.phase === 'casting' && game.pendingEffect?.preppedPhase === 'casting_phase_end' &&
    pending?.kind === 'choose_one' && pending.options.some(option => option.id === 'use') &&
    pending.options.some(option => option.id === 'skip')) {
    const cardId = game.pendingEffect.sourceCardId ??
      (typeof pending.promptParams?.card === 'string' ? pending.promptParams.card : undefined)
    return {
      tone: 'info' as const,
      title: prepMessage('prepHelp.castingEnd.title'),
      detail: prepMessage('prepHelp.castingEnd.detail', {
        card: cardId ? displayCardName(cardId) : '',
      }),
    }
  }
  if (state.passivePrepHint) {
    const cardId = state.passivePrepHint.cardId
    return {
      tone: 'info' as const,
      title: displayCardName(cardId),
      detail: prepMessage('prepHelp.passive.clickHint', {
        card: displayCardName(cardId),
        amount: passivePreppedChargeAmount(cardId) || 1,
      }),
    }
  }
  return null
})

const effectiveNotice = computed(() => {
  if (props.prepNoticeDetail) {
    return {
      tone: props.prepNoticeTone ?? 'info',
      title: props.prepNoticeTitle,
      detail: props.prepNoticeDetail,
    }
  }
  return derivedPrepNotice.value
})

const handIncrease = ref<Record<string, number>>({})
const chargeIncrease = ref<Record<string, number>>({})
const handTimers = new Map<string, ReturnType<typeof setTimeout>>()
const chargeTimers = new Map<string, ReturnType<typeof setTimeout>>()

function clearHandIncrease(playerId: string) {
  const timer = handTimers.get(playerId)
  if (timer) clearTimeout(timer)
  handTimers.delete(playerId)
  delete handIncrease.value[playerId]
}

function clearChargeIncrease(playerId: string) {
  const timer = chargeTimers.get(playerId)
  if (timer) clearTimeout(timer)
  chargeTimers.delete(playerId)
  delete chargeIncrease.value[playerId]
}

watch(
  () => ({
    game: state.game,
    hands: state.game?.players.map(candidate => ({ id: candidate.id, count: candidate.hand.length })) ?? [],
    drawPhaseHandGainTotals: { ...state.drawPhaseHandGainTotals },
  }),
  (current, previous) => {
    if (!previous || current.game !== previous.game) {
      handIncrease.value = {}
      chargeIncrease.value = {}
      return
    }
    const previousCounts = new Map(previous.hands.map(({ id, count }) => [id, count]))
    for (const { id, count } of current.hands) {
      const delta = count - (previousCounts.get(id) ?? count)
      const drawPhaseGain = (current.drawPhaseHandGainTotals[id] ?? 0) - (previous.drawPhaseHandGainTotals[id] ?? 0)
      const visibleGain = delta - drawPhaseGain
      if (delta < 0) clearHandIncrease(id)
      if (visibleGain <= 0 || id === state.selectedPlayer) continue
      handIncrease.value[id] = (handIncrease.value[id] ?? 0) + visibleGain
      const timer = handTimers.get(id)
      if (timer) clearTimeout(timer)
      handTimers.set(id, setTimeout(() => clearHandIncrease(id), 3000))
    }
  },
)

watch(
  () => state.game?.chargeGainEvents?.length ?? 0,
  eventCount => {
    const game = state.game
    if (!game || eventCount <= 0) return
    const events = [...(game.chargeGainEvents ?? [])]
    delete game.chargeGainEvents
    for (const event of events) {
      chargeIncrease.value[event.playerId] = (chargeIncrease.value[event.playerId] ?? 0) + event.amount
      const timer = chargeTimers.get(event.playerId)
      if (timer) clearTimeout(timer)
      chargeTimers.set(event.playerId, setTimeout(() => clearChargeIncrease(event.playerId), 3000))
    }
  },
  { flush: 'sync' },
)

onBeforeUnmount(() => {
  for (const timer of handTimers.values()) clearTimeout(timer)
  for (const timer of chargeTimers.values()) clearTimeout(timer)
  handTimers.clear()
  chargeTimers.clear()
})

interface PlayerControlSummary {
  id: string
  mageName: string
  turnOrderTokenUrl?: string
  hp: number
  charge: number
  chargeThreshold: number
  handCount: number
  destroyedCount: number
  handGain: number
  chargeGain: number
  exhausted: boolean
  selected: boolean
  currentTurn: boolean
  turnMarkerArrival: boolean
  endTurnActionAttention: boolean
}

interface AetherSummary {
  regularAvail: number
  gemAether: number
  spellAether: number
  cardAether: number
  breachAether: number
  aetherTokens: number
}

interface DoomTokenTrack {
  imageUrl: string
  label: string
  count: number
}

const props = defineProps<{
  players: PlayerControlSummary[]
  phaseLabel?: string
  aether: AetherSummary
  pulseTokenCount: number | null
  currentPlayerSelected: boolean
  castingPhase: boolean
  mainPhase: boolean
  canEndTurn: boolean
  canAffordCharge: boolean
  showFreeSpellCast: boolean
  canFreeSpellCast: boolean
  showAbility: boolean
  canActivateAbility: boolean
  doomTokenTrack: DoomTokenTrack | null
  knowledgeCount: number | null
  endTurnWarningVisible: boolean
  endTurnActionSummary: string
  endTurnActionTargetId: string | null
  prepNoticeTone: 'warn' | 'info' | null
  prepNoticeTitle: string
  prepNoticeDetail: string
}>()

const displayPlayers = computed(() => props.players.map(candidate => ({
  ...candidate,
  handGain: candidate.handGain || handIncrease.value[candidate.id] || 0,
  chargeGain: candidate.chargeGain || chargeIncrease.value[candidate.id] || 0,
})))

const emit = defineEmits<{
  'select-player': [playerId: string]
  'gain-charge': [amount: number]
  'play-all-gems': []
  'end-turn': []
  'to-main-phase': []
  'debug-cast': []
  'activate-ability': []
  'toggle-help': []
  'open-destroyed': []
}>()
</script>

<template>
  <div class="controls" :class="{ 'controls--multi': displayPlayers.length > 2 }">
    <div class="controls-left">
      <div class="char-select">
        <button
          v-for="(candidate, playerIndex) in displayPlayers"
          :key="candidate.id"
          class="char-btn"
          :class="{
            sel: candidate.selected,
            cur: candidate.currentTurn,
            'game-highlight': candidate.selected || candidate.currentTurn,
            'game-highlight--context': candidate.selected && !candidate.currentTurn,
            'game-highlight--available': candidate.currentTurn,
            'turn-marker-arrival': candidate.turnMarkerArrival,
            'end-turn-attention': candidate.endTurnActionAttention,
          }"
          :data-player-control-id="candidate.id"
          :aria-keyshortcuts="String(playerIndex + 1)"
          @click="emit('select-player', candidate.id)"
        >
          <kbd class="char-shortcut" aria-hidden="true">{{ playerIndex + 1 }}</kbd>
          <img class="char-turn-token" :src="candidate.turnOrderTokenUrl ?? ''" alt="" aria-hidden="true" draggable="false" />
          <span class="cn">{{ candidate.mageName }}</span>
          <span class="chp-status">
            <span class="chp" :data-damage-target="`player:${candidate.id}`">{{ t('controls.hp') }} <strong class="controls-number">{{ candidate.hp }}</strong></span>
            <span v-if="candidate.exhausted" class="cex">{{ t('controls.exhausted') }}</span>
          </span>
          <span class="cch">{{ t('controls.charge') }} <strong class="controls-number">{{ candidate.charge }}</strong>/<strong class="controls-number">{{ candidate.chargeThreshold }}</strong></span>
          <span class="chand">{{ t('controls.hand') }} <strong class="controls-number">{{ candidate.handCount }}</strong></span>
          <span v-if="candidate.handGain > 0 || candidate.chargeGain > 0" class="status-change-bubbles" role="status">
            <span
              v-if="candidate.handGain > 0"
              :key="`hand-${candidate.id}-${candidate.handGain}`"
              class="status-change-bubble status-change-bubble--hand"
              :aria-label="t('controls.handGainAria', { name: candidate.mageName, count: candidate.handGain })"
            >+{{ candidate.handGain }}</span>
            <span
              v-if="candidate.chargeGain > 0"
              :key="`charge-${candidate.id}-${candidate.chargeGain}`"
              class="status-change-bubble status-change-bubble--charge"
              :aria-label="t('controls.chargeGainAria', { name: candidate.mageName, count: candidate.chargeGain })"
            >+{{ candidate.chargeGain }}</span>
          </span>
        </button>
      </div>
      <div class="controls-status">
        <span class="phase">{{ phaseLabel }}</span>
      </div>
    </div>

    <div class="controls-main">
      <span class="aether">
        <img class="resource-icon" :src="aetherIconUrl" :alt="t('controls.aether')" />
        <span><strong class="controls-number">{{ aether.regularAvail }}</strong><template v-if="aether.gemAether > 0"> · <strong class="controls-number">{{ aether.gemAether }}</strong> {{ t('controls.gemAether') }}</template><template v-if="aether.spellAether > 0"> · <strong class="controls-number">{{ aether.spellAether }}</strong> {{ t('controls.spellAether') }}</template><template v-if="aether.cardAether > 0"> · <strong class="controls-number">{{ aether.cardAether }}</strong> {{ t('controls.cardAether') }}</template><template v-if="aether.breachAether > 0"> · <strong class="controls-number">{{ aether.breachAether }}</strong> {{ t('controls.breachAether') }}</template></span>
      </span>
      <span
        v-if="aether.aetherTokens > 0"
        class="aether-token-status"
        :aria-label="t('controls.aetherTokensAria', { count: aether.aetherTokens })"

      >
        <img :src="aetherTokenImageUrl()" :alt="t('controls.aetherToken')" draggable="false" />
        <strong class="controls-number">{{ aether.aetherTokens }}</strong>
      </span>
      <span
        v-if="pulseTokenCount !== null"
        class="pulse-token-status"
        :aria-label="t('controls.pulseTokensAria', { count: pulseTokenCount })"

      >
        <img :src="pulseTokenImageUrl()" :alt="t('controls.pulseToken')" draggable="false" />
        <strong class="controls-number">{{ pulseTokenCount }}</strong>
      </span>
      <template v-if="currentPlayerSelected">
        <BoardActionButton
          v-if="castingPhase"
          class="btn"
          :label="t('controls.startMain')"
          @press="toMainPhase"
        />
        <template v-if="mainPhase">
          <BoardActionButton
            class="btn small"
            :class="{ 'end-turn-attention': endTurnActionTargetId === `charge-button:${displayPlayers.find(candidate => candidate.selected)?.id}` }"
            :data-main-action-id="endTurnActionTargetId === `charge-button:${displayPlayers.find(candidate => candidate.selected)?.id}` ? endTurnActionTargetId : undefined"
            :disabled="!canAffordCharge"
            :label="t('controls.charge')"
            @press="emit('gain-charge', 1)"
          />
          <BoardActionButton
            class="btn small"
            :label="t('controls.playAllGems')"
            @press="emit('play-all-gems')"
          />
          <span class="end-turn-action">
            <BoardActionButton
              class="btn"
              :primary="true"
              :disabled="!canEndTurn"
              :label="t('controls.endTurn')"
              @press="emit('end-turn')"
            />
            <span v-if="endTurnWarningVisible" class="end-turn-warning" role="status">
              {{ t('controls.endTurnWarning') }}
              <span v-if="endTurnActionSummary" class="end-turn-warning-action">{{ t('controls.stillAvailable') }} {{ endTurnActionSummary }}</span>
            </span>
          </span>
        </template>
      </template>
      <BoardActionButton
        v-if="showFreeSpellCast"
        class="btn small"
        :disabled="!canFreeSpellCast"
        :label="t('controls.castPrepped')"
        @press="emit('debug-cast')"
      />
      <BoardActionButton
        v-if="showAbility"
        class="btn small"
        :class="{ 'end-turn-attention': endTurnActionTargetId === `ability-button:${displayPlayers.find(candidate => candidate.selected)?.id}` }"
        :data-main-action-id="endTurnActionTargetId === `ability-button:${displayPlayers.find(candidate => candidate.selected)?.id}` ? endTurnActionTargetId : undefined"
        :disabled="!canActivateAbility"
        :label="t('controls.activateAbility')"
        @press="emit('activate-ability')"
      />
      <div
        v-if="doomTokenTrack"
        class="doom-token-track"
        role="img"
        :aria-label="doomTokenTrack.label"

      >
        <img
          v-for="tokenIndex in 5"
          :key="tokenIndex"
          :src="doomTokenTrack.imageUrl"
          alt=""
          :class="{ 'is-active': doomTokenTrack.count >= tokenIndex }"
        >
      </div>
      <span v-if="knowledgeCount !== null" class="knowledge-status">
        <img class="resource-icon" :src="knowledgeIconUrl" :alt="t('controls.knowledge')" />
        <strong class="controls-number">{{ knowledgeCount }}</strong>
      </span>
      <span
        v-if="effectiveNotice"
        class="prep-notice"
        :class="effectiveNotice.tone === 'warn' ? 'prep-notice--warn' : 'prep-notice--info'"
        :role="effectiveNotice.tone === 'warn' ? 'alert' : 'status'"
        data-prep-notice
      >
        <strong v-if="effectiveNotice.title">{{ effectiveNotice.title }}</strong>
        <span>{{ effectiveNotice.detail }}</span>
      </span>
    </div>
    <div class="controls-utility">
      <button
        class="btn utility-icon-button destroyed-cards-button"
        data-card-flight-target="destroyed"
        :aria-label="t('controls.viewDestroyed', { count: displayPlayers.find(candidate => candidate.selected)?.destroyedCount ?? 0 })"
        :data-destroyed-card-count="displayPlayers.find(candidate => candidate.selected)?.destroyedCount ?? 0"
        @click="emit('open-destroyed')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 3v7m4-7v7" />
        </svg>
        <span class="destroyed-card-count" aria-hidden="true">
          {{ displayPlayers.find(candidate => candidate.selected)?.destroyedCount ?? 0 }}
        </span>
      </button>
      <button class="btn utility-icon-button help-button" :aria-label="t('controls.openHelp')" @click="emit('toggle-help')">?</button>
      <TouchCardPreview />
      <UiPreferencesControl />
      <GameThemeSwitcher />
      <GameMenu />
    </div>
  </div>
</template>

<style scoped>
.prep-notice {
  position: absolute;
  bottom: calc(100% + 10px);
  left: 50%;
  z-index: var(--z-modal, 40);
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: max-content;
  max-width: min(440px, calc(100vw - 32px));
  padding: 8px 10px;
  border: 1px solid var(--accent);
  border-radius: 8px;
  background: var(--panel);
  box-shadow: 0 8px 22px rgba(0, 0, 0, .28);
  color: var(--text);
  font-size: 12px;
  line-height: 1.35;
  text-align: left;
  white-space: normal;
  pointer-events: none;
  transform: translateX(-50%);
}
.prep-notice strong {
  color: var(--warn);
  font-weight: 700;
}
.prep-notice--info {
  border-color: var(--game-highlight-available, var(--accent));
}
.prep-notice--info strong {
  color: var(--text);
}
</style>
