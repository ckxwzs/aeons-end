<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onBeforeUnmount, provide, ref, watch } from 'vue'
import { gameOverReason } from '@engine/engine/combat'
import { displayLocalizedMageName } from './i18n/display'
import { useGame } from './game/useGame'
import LogPanel from './components/LogPanel.vue'
import ContextHelp from './components/ContextHelp.vue'
import DamageFeedbackLayer from './components/DamageFeedbackLayer.vue'
import PileModal from './components/PileModal.vue'
import CardDecisionModal from './components/CardDecisionModal.vue'
import DebugPanel from './components/DebugPanel.vue'
import ModalBase from './components/ModalBase.vue'
import ModalCloseButton from './components/ModalCloseButton.vue'
import TutorialCoachMark from './components/TutorialCoachMark.vue'
import { useGameTheme } from './game/useGameTheme'
import { useModalDrag } from './game/useModalDrag'
import { useTutorial } from './game/useTutorial'
import { useUiPreferences } from './game/useUiPreferences'
import { playSound, silenceAudio, unlockAudio } from './game/useAudio'
import { dismissTopmostOverlay } from './game/dismissible-overlays'
import { useI18n } from './i18n'
import { inspecting } from './game/touch-preview'
import BattleBoard from './components/battle-board/BattleBoard.vue'
import { createLocalBattleAdapter } from './game/battle-board/local-adapter'
import type { LocalGameApi } from './game/battle-board/local-adapter'
import { BATTLE_BOARD_ADAPTER_KEY } from './game/battle-board/adapter'

const MainMenu = defineAsyncComponent(() => import('./components/MainMenu.vue'))
const SetupScreen = defineAsyncComponent(() => import('./components/SetupScreen.vue'))
const UiGallery = defineAsyncComponent(() => import('./components/UiGallery.vue'))

const gameApi = useGame()
const {
  state, newGame, undo, cancelPowerDiscard, toggleDebug, selectPlayer, openPile, closePile,
  toggleHelp, closeHelp, requestExit, cancelExit, returnToMainMenu,
  toMainPhase, requestEndTurn, resolveDecision, canRequestEndTurn, playAllGems,
  canConfirmRepeatedSpell, confirmRepeatedSpell,
} = gameApi
const localBattleAdapter = createLocalBattleAdapter(gameApi as unknown as LocalGameApi)
provide(BATTLE_BOARD_ADAPTER_KEY, localBattleAdapter)
const { t } = useI18n()
const isStaticBuild = import.meta.env.MODE === 'static' || import.meta.env.MODE === 'pages'
const outcome = computed(() => {
  if (!state.game?.gameOver) return ''
  const reason = gameOverReason(state.game)
  if (!reason || (reason === 'defeated') !== (state.game.winner === 'players')) return ''
  return t(`gameover.reason.${reason}`)
})
const saveWarning = computed(() => {
  const issue = state.saveIssues.find(item => item.code.startsWith('save_write_') || item.code === 'save_external_conflict')
  return issue ? t(`save.issue.${issue.code}`) : ''
})
const {
  active: tutorialActive, visible: tutorialVisible, index: tutorialIndex, total: tutorialTotal,
  currentStep: tutorialStep, start: startTutorial, stop: stopTutorial,
  next: tutorialNext, previous: tutorialPrevious,
} = useTutorial()
const { guidance } = useUiPreferences()
const showGuidance = computed(() => guidance.value === 'beginner' && !tutorialActive.value && state.phase !== 'gameover')
const tutorialMarketSlots = [
  'jade', 'burning_opal', 'diamond_cluster',
  'flexing_dagger', 'bottled_vortex',
  'amplify_vision', 'essence_theft', 'planar_insight', 'consuming_void',
]
function startGuidedTutorial() {
  newGame('brama', 'mist', 'rageborne', 'standard',
    { mode: 'manual', slots: tutorialMarketSlots }, { tutorial: true })
  startTutorial()
}

const { modalEl: helpModalEl, modalStyle: helpModalStyle, dragging: helpDragging, startDrag: startHelpDrag } = useModalDrag()
const { modalEl: gameoverModalEl, modalStyle: gameoverModalStyle, dragging: gameoverDragging, startDrag: startGameoverDrag } = useModalDrag()
const routeParams = new URLSearchParams(window.location.search)
const isUiGallery = !isStaticBuild && routeParams.get('ui-gallery') === '1'
const isGameBackgroundPreview = !isStaticBuild && routeParams.get('board-bg-preview') === '1'
const { activeTheme: gameBackgroundTheme, applyThemeForGameEntry } = useGameTheme()
const gameBackgroundChoices = [
  { id: 'original', label: 'Original' },
  { id: 'aether', label: 'Aether Glow' },
  { id: 'violet', label: 'Violet Rift' },
  { id: 'ember', label: 'Ember Tide' },
  { id: 'jade', label: 'Jade Pulse' },
  { id: 'moonlight', label: 'Moonlight' },
  { id: 'custom', label: 'Custom' },
] as const
type GameBackgroundChoice = typeof gameBackgroundChoices[number]['id']
const selectedGameBackground = ref<GameBackgroundChoice>('aether')
const customAetherCore = ref('#6f9cff')
const customAetherEcho = ref('#9a68d2')
const customAetherX = ref(52)
const customAetherY = ref(45)
const customAetherIntensity = ref(56)
const customAetherSpread = ref(52)
function colorWithAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map(index => Number.parseInt(value.slice(index, index + 2), 16))
  return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${alpha})`
}
const customAetherStyle = computed(() => ({
  '--custom-aether-core': colorWithAlpha(customAetherCore.value, .08 + customAetherIntensity.value / 100 * .5),
  '--custom-aether-echo': colorWithAlpha(customAetherEcho.value, .04 + customAetherIntensity.value / 100 * .32),
  '--custom-aether-x': `${customAetherX.value}%`,
  '--custom-aether-y': `${customAetherY.value}%`,
  '--custom-aether-spread': `${customAetherSpread.value}%`,
}))
function resetCustomAether() {
  customAetherCore.value = '#6f9cff'
  customAetherEcho.value = '#9a68d2'
  customAetherX.value = 52
  customAetherY.value = 45
  customAetherIntensity.value = 56
  customAetherSpread.value = 52
}
const logVisible = ref(false)
const mobilePane = ref<'player' | 'market' | 'nemesis'>('player')
const mobileMore = ref(false)
const mobileViewport = window.matchMedia('(max-width: 760px)')
const showMobileNav = ref(mobileViewport.matches)
function syncMobileNav() {
  showMobileNav.value = mobileViewport.matches
  mobileMore.value = false
}
onMounted(() => mobileViewport.addEventListener('change', syncMobileNav))
onBeforeUnmount(() => mobileViewport.removeEventListener('change', syncMobileNav))
const mainColumn = ref<HTMLElement>()
watch(mobilePane, () => mainColumn.value?.scrollTo(0, 0), { flush: 'post' })
watch([() => state.game, () => state.game?.currentTurn, () => state.game?.pendingDecision?.id, () => state.phase], () => {
  mobileMore.value = false
  const decision = state.game?.pendingDecision
  if (decision && ['select_market_pile', 'select_setup_devour_pile', 'select_setup_exiled_pile', 'select_setup_supply_replacement'].includes(decision.kind)) {
    mobilePane.value = 'market'
  } else if (decision?.kind === 'allocate_divided_damage') {
    mobilePane.value = decision.targets.every(target => target.kind === 'player') ? 'player' : 'nemesis'
  } else if (decision?.kind === 'select_damage_target' || decision?.kind === 'confirm_nemesis_effect'
    || decision?.kind === 'confirm_nemesis_draw' || decision?.kind === 'confirm_oracle_nemesis_damage_target'
    || (decision?.kind === 'choose_one' && decision.layout === 'sub-board-region-choice')) {
    mobilePane.value = 'nemesis'
  } else if (decision?.kind !== 'await_card_motions') {
    mobilePane.value = !decision && state.game?.currentTurn === 'nemesis' ? 'nemesis' : 'player'
  }
}, { immediate: true })
const launchScreen = ref<'main-menu' | 'setup'>(
  !isStaticBuild && import.meta.env.VITE_E2E_SETUP_ENTRY === 'true' && routeParams.get('main-menu') !== '1'
    ? 'setup'
    : 'main-menu',
)

watch(() => state.game, (game, previousGame) => {
  if (game && !previousGame) applyThemeForGameEntry()
  if (!game && previousGame) launchScreen.value = 'main-menu'
})

function toggleDebugEntry() {
  if (!isStaticBuild) toggleDebug()
}

function setLogVisibility(visible: boolean) {
  logVisible.value = visible
}

let helpTrigger: HTMLElement | null = null
watch(() => state.helpOpen, open => {
  if (open) {
    helpTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
  } else {
    const trigger = helpTrigger
    helpTrigger = null
    void nextTick(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    })
  }
})

const handoffMage = computed(() => state.game?.players.find(player => player.id === state.handoff))
const handoffDialog = ref<HTMLDialogElement>()
watch(handoffMage, async mage => {
  if (!mage) return
  await nextTick()
  handoffDialog.value?.showModal()
})

function onKeydown(e: KeyboardEvent) {
  if (state.handoff) return
  if (e.defaultPrevented) return
  if (e.key === 'F1' && state.game && !state.debugOpen && !state.exitPrompt && !state.viewPile &&
    !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault()
    if (!e.repeat) toggleHelp()
    return
  }
  if (state.helpOpen) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeHelp()
    } else if (e.key === 'Tab') {
      e.preventDefault()
      const controls = helpModalEl.value?.querySelectorAll<HTMLElement>('button:not(:disabled), summary')
      if (!controls?.length) return
      const index = Array.from(controls).findIndex(item => item === document.activeElement)
      const next = index < 0 ? (e.shiftKey ? controls.length - 1 : 0)
        : (index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length
      controls[next]?.focus()
    } else if ((e.ctrlKey || e.metaKey) && ['z', 'd'].includes(e.key.toLowerCase())) {
      e.preventDefault()
    }
    return
  }
  if (state.debugOpen && isDebugTextInputTarget(e.target)) {
    if (e.key === 'Escape') {
      e.preventDefault()
      toggleDebugEntry()
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      if (!e.shiftKey) cycleDisplayedPlayer()
      return
    }
    // Ctrl+D is also a browser bookmark shortcut. Keep it from stealing input
    // while a Debug Tools text field is active; Ctrl+Z remains native text undo.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') e.preventDefault()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    undo()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault()
    toggleDebugEntry()
    return
  }
  if (!state.game || e.ctrlKey || e.metaKey || e.altKey) return

  if (e.key.toLowerCase() === 'a') {
    if (e.repeat || isEditableTarget(e.target) || state.viewPile || state.helpOpen ||
      state.exitPrompt || state.debugOpen || state.cardMotionBatchActive || state.turnTransitionActive) return
    e.preventDefault()
    void playAllGems()
    return
  }

  if (e.key === 'Tab') {
    // Keep native Tab behavior available while editing a field, but do not
    // let any board control become the keyboard-focused object.
    if (isEditableTarget(e.target)) return
    e.preventDefault()
    // Tab is the game's player-view shortcut rather than native focus
    // navigation. Clear the element that was clicked before switching views,
    // otherwise the browser keeps its white focus ring on the old card/button.
    clearActiveElementFocus()
    if (!e.shiftKey) cycleDisplayedPlayer()
    return
  }

  // Deliberately use the physical Digit keys, never the numeric keypad.
  if (e.code.startsWith('Digit')) {
    // Number inputs in Debug Tools own digit keys while focused. Do not let
    // the global player-view shortcuts consume those keystrokes.
    if (isEditableTarget(e.target)) return
    const playerIndex = Number(e.code.slice('Digit'.length)) - 1
    const player = state.game.players[playerIndex]
    if (player) {
      e.preventDefault()
      selectPlayer(player.id)
    }
    return
  }
  if (e.key.toLowerCase() === 'q') {
    e.preventDefault()
    togglePlayerPile('deck')
    return
  }
  if (e.key.toLowerCase() === 'w') {
    e.preventDefault()
    togglePlayerPile('discard')
    return
  }
  if (e.code === 'Space' && !e.shiftKey && canConfirmRepeatedSpell()) {
    e.preventDefault()
    if (e.repeat || isEditableTarget(e.target) || state.viewPile || state.helpOpen ||
      state.exitPrompt || state.debugOpen) return
    confirmRepeatedSpell()
    return
  }
  if (e.code === 'Space' && !e.shiftKey && state.game?.pendingDecision?.kind === 'confirm_nemesis_draw') {
    e.preventDefault()
    if (e.repeat || !canConfirmNemesisDrawWithSpace()) return
    resolveDecision({ kind: 'confirm_nemesis_draw', accepted: true })
    return
  }
  if (e.code === 'Space' && !e.shiftKey && canConfirmNemesisEffectWithSpace()) {
    e.preventDefault()
    if (e.repeat) return
    resolveDecision({ kind: 'confirm_nemesis_effect', accepted: true })
    return
  }
  if (e.code === 'Space' && !e.shiftKey && canConfirmPlayerCardEffectWithSpace()) {
    e.preventDefault()
    if (e.repeat) return
    resolveDecision({ kind: 'confirm_player_card_effect', accepted: true })
    return
  }
  if (e.code === 'Space' && !e.shiftKey && canConfirmDividedDamageWithSpace()) {
    e.preventDefault()
    if (e.repeat) return
    resolveDecision({ kind: 'allocate_divided_damage', action: 'confirm' })
    return
  }
  if (e.code === 'Space' && !e.shiftKey && canAdvancePhaseWithSpace()) {
    e.preventDefault()
    if (e.repeat) return
    if (state.phase === 'casting') toMainPhase()
    else requestEndTurn()
    return
  }
  if (e.key === 'Escape' && state.game) {
    e.preventDefault()
    if (state.viewPile) {
      closePile()
      return
    }
    if (state.exitPrompt) {
      cancelExit()
      return
    }
    if (dismissTopmostOverlay()) {
      return
    }
    if (!state.debugOpen && cancelPowerDiscard()) return
    // Nemesis Main's red-highlighted card is an inline confirmation rather
    // than a dialog, so it is safe to save and resume at that point. Keep all
    // actual decisions and suspended effects modal until the player answers.
    if ((state.game.pendingDecision || state.game.pendingEffect) && !canConfirmNemesisEffectWithSpace()) {
      return
    }
    if (state.debugOpen) {
      toggleDebugEntry()
      return
    }
    if (state.phase === 'gameover') {
      returnToMainMenu()
      return
    }
    requestExit()
  }
}

/** Match the visible Confirm button for a revealed Nemesis card. */
function canConfirmNemesisDrawWithSpace(): boolean {
  const game = state.game
  const decision = game?.pendingDecision
  return !!game
    && decision?.kind === 'confirm_nemesis_draw'
    && (decision.source === 'specific_deck' || !state.nemesisDrawRevealAnimating)
    && !state.viewPile
    && !state.helpOpen
    && !state.exitPrompt
    && !state.debugOpen
}

/** Match the red-highlighted Nemesis card awaiting Main Phase confirmation. */
function canConfirmNemesisEffectWithSpace(): boolean {
  const game = state.game
  return !!game
    && state.phase === 'nemesis_main'
    && game.currentTurn === 'nemesis'
    && game.pendingDecision?.kind === 'confirm_nemesis_effect'
    && !state.viewPile
    && !state.helpOpen
    && !state.exitPrompt
    && !state.debugOpen
}

/** Match the required board-card confirmation at the end of a player's Casting Phase. */
function canConfirmPlayerCardEffectWithSpace(): boolean {
  const game = state.game
  const decision = game?.pendingDecision
  return !!game
    && state.phase === 'casting'
    && decision?.kind === 'confirm_player_card_effect'
    && game.currentTurn === decision.playerId
    && !state.viewPile
    && !state.helpOpen
    && !state.exitPrompt
    && !state.debugOpen
}

/** Match the second-click confirmation for a completed divided-damage allocation. */
function canConfirmDividedDamageWithSpace(): boolean {
  const game = state.game
  const pendingSpell = game?.pendingEffect?.pendingSpellCast
  const allocation = game?.pendingEffect?.dividedDamageAllocation
  return !!game
    && game.pendingDecision?.kind === 'allocate_divided_damage'
    && allocation?.remaining === 0
    && !!pendingSpell
    && pendingSpell.breachIndex >= 0
    && pendingSpell.spellIndex >= 0
    && pendingSpell.playerId === state.selectedPlayer
    && !state.viewPile
    && !state.helpOpen
    && !state.exitPrompt
    && !state.debugOpen
}

/** Match the visible phase-advance buttons without bypassing an open interaction. */
function canAdvancePhaseWithSpace(): boolean {
  const game = state.game
  if (state.phase === 'main') return canRequestEndTurn.value
  return !!game
    && state.phase === 'casting'
    && state.selectedPlayer === game.currentTurn
    && !game.pendingDecision
    && !game.pendingEffect
    && !state.cardMotionBatchActive
    && !state.turnTransitionActive
    && !state.viewPile
    && !state.helpOpen
    && !state.exitPrompt
    && !state.debugOpen
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && !!target.closest('input, textarea, select, [contenteditable="true"]')
}

function isDebugTextInputTarget(target: EventTarget | null): boolean {
  return target instanceof Element
    && !!target.closest('.debug-panel input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), .debug-panel textarea, .debug-panel [contenteditable="true"]')
}

function clearActiveElementFocus() {
  const activeElement = document.activeElement
  if (activeElement instanceof HTMLElement) activeElement.blur()
}

function togglePlayerPile(pile: 'deck' | 'discard') {
  if (state.viewPile === pile) closePile()
  else openPile(pile)
}

function cycleDisplayedPlayer() {
  const players = state.game?.players ?? []
  if (players.length === 0) return
  const currentIndex = players.findIndex(player => player.id === state.selectedPlayer)
  const nextIndex = (currentIndex + 1 + players.length) % players.length
  selectPlayer(players[nextIndex]!.id)
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  if (state.game) applyThemeForGameEntry()
  if (isGameBackgroundPreview && !state.game) {
    // Give a direct preview URL a real board without touching the user's active tab or saved games.
    newGame('mist', 'brama', 'rageborne', 'standard')
  }
})
onMounted(() => {
  window.addEventListener('pointerdown', unlockAudio, true)
  window.addEventListener('keydown', unlockAudio, true)
  document.addEventListener('visibilitychange', silenceAudio)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pointerdown', unlockAudio, true)
  window.removeEventListener('keydown', unlockAudio, true)
  document.removeEventListener('visibilitychange', silenceAudio)
  silenceAudio()
})

watch(() => [state.game, state.phase] as const, ([game, phase], [previousGame, previousPhase]) => {
  if (game !== previousGame) {
    if (previousGame) silenceAudio()
    return
  }
  if (game?.gameOver && phase === 'gameover' && previousPhase !== 'gameover') {
    playSound(game.winner === 'players' ? 'victory' : 'defeat')
  }
})
</script>

<template>
  <UiGallery v-if="isUiGallery" class="ui-gold-theme" />
  <MainMenu
    v-else-if="!state.game && launchScreen === 'main-menu'"
    class="ui-gold-theme"
    @start-game="launchScreen = 'setup'"
    @tutorial="startGuidedTutorial"
  />
  <SetupScreen
    v-else-if="!state.game"
    class="ui-gold-theme"
    @back-to-menu="launchScreen = 'main-menu'"
  />
  <div
    v-else
    class="app ui-gold-theme"
    :data-mobile-pane="mobilePane"
    :data-battle-turn="state.game?.currentTurn"
    :data-battle-phase="state.game?.currentPhase"
    :class="[
      { 'card-motion-batch-active': state.cardMotionBatchActive, 'without-log': !logVisible },
      isGameBackgroundPreview ? 'game-background-preview' : '',
      isGameBackgroundPreview
        ? `game-background-preview--${selectedGameBackground}`
        : `game-background-theme--${gameBackgroundTheme}`,
    ]"
    :style="isGameBackgroundPreview && selectedGameBackground === 'custom' ? customAetherStyle : undefined"
  >
    <div v-if="saveWarning && !state.exitPrompt" class="save-write-warning" role="status">{{ saveWarning }}</div>
    <div v-if="isGameBackgroundPreview" class="game-background-preview-toolbar">
      <label for="game-background-choice">Board background</label>
      <select id="game-background-choice" v-model="selectedGameBackground" aria-label="Select game background">
        <option v-for="choice in gameBackgroundChoices" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
      </select>
    </div>
    <div v-if="isGameBackgroundPreview && selectedGameBackground === 'custom'" class="game-background-preview-tuner" aria-label="Custom Aether Glow controls">
      <div class="game-background-preview-tuner__colors">
        <label>
          <span>Core color</span>
          <input v-model="customAetherCore" type="color" aria-label="Aether core color" />
        </label>
        <label>
          <span>Echo color</span>
          <input v-model="customAetherEcho" type="color" aria-label="Aether echo color" />
        </label>
      </div>
      <label class="game-background-preview-tuner__range">
        <span><span>Glow X</span><output>{{ customAetherX }}%</output></span>
        <input v-model.number="customAetherX" type="range" min="0" max="100" aria-label="Aether glow horizontal position" />
      </label>
      <label class="game-background-preview-tuner__range">
        <span><span>Glow Y</span><output>{{ customAetherY }}%</output></span>
        <input v-model.number="customAetherY" type="range" min="0" max="100" aria-label="Aether glow vertical position" />
      </label>
      <label class="game-background-preview-tuner__range">
        <span><span>Intensity</span><output>{{ customAetherIntensity }}%</output></span>
        <input v-model.number="customAetherIntensity" type="range" min="0" max="100" aria-label="Aether glow intensity" />
      </label>
      <label class="game-background-preview-tuner__range">
        <span><span>Spread</span><output>{{ customAetherSpread }}%</output></span>
        <input v-model.number="customAetherSpread" type="range" min="25" max="85" aria-label="Aether glow spread" />
      </label>
      <button class="game-background-preview-tuner__reset" type="button" @click="resetCustomAether">Reset controls</button>
    </div>
    <dialog v-if="handoffMage" ref="handoffDialog" class="handoff-overlay" @cancel.prevent @keydown.stop>
      <h2>{{ t('party.handoff', { name: displayLocalizedMageName(handoffMage.mageType) }) }}</h2>
      <button class="btn primary" autofocus @click="state.handoff = null">{{ t('party.ready') }}</button>
    </dialog>
    <nav v-if="showMobileNav" class="mobile-nav" :aria-label="t('touch.board')">
      <button data-pane="player" :aria-pressed="mobilePane === 'player'" @click="mobileMore = false; mobilePane = 'player'">{{ t('touch.player') }}</button>
      <button data-pane="market" :aria-pressed="mobilePane === 'market'" @click="mobileMore = false; mobilePane = 'market'">{{ t('market.title') }}</button>
      <button data-pane="nemesis" :aria-pressed="mobilePane === 'nemesis'" @click="mobileMore = false; mobilePane = 'nemesis'">{{ t('touch.nemesis') }}</button>
      <button :aria-pressed="inspecting" @click="mobileMore = false; inspecting = !inspecting">{{ t(inspecting ? 'touch.cancel' : 'touch.inspect') }}</button>
      <button :aria-expanded="mobileMore" @click="mobileMore = !mobileMore">{{ t('touch.more') }}</button>
      <div v-if="mobileMore" class="mobile-actions" @click="mobileMore = false">
        <button @click="undo()">{{ t('touch.undo') }}</button>
        <button @click="toggleHelp()">{{ t('help.title') }}</button>
        <button @click="requestExit()">{{ t('exit.return') }}</button>
      </div>
    </nav>
    <div ref="mainColumn" class="main-col" @pointerdown="mobileMore = false">
      <ContextHelp v-if="showGuidance" inline />
      <BattleBoard :adapter="localBattleAdapter" />
    </div>
    <LogPanel v-if="logVisible" class="log-col" />
    <DamageFeedbackLayer />
    <div v-if="state.cardMotionBatchActive" class="card-motion-shield" aria-hidden="true" />
    <div v-if="state.turnTransitionActive" class="turn-transition-shield" aria-hidden="true" />

    <PileModal />
    <CardDecisionModal />
    <TutorialCoachMark
      v-if="tutorialVisible"
      :title="tutorialStep.title"
      :text="tutorialStep.text"
      :anchor="tutorialStep.anchor"
      :step="tutorialIndex + 1"
      :total="tutorialTotal"
      :previous-label="t('tutorial.previous')"
      :next-label="t('tutorial.next')"
      :skip-label="t('tutorial.skip')"
      @previous="tutorialPrevious"
      @next="tutorialNext"
      @skip="stopTutorial"
    />
    <DebugPanel v-if="!isStaticBuild" :log-visible="logVisible" @log-visibility-change="setLogVisibility" />

    <ModalBase
      v-if="state.helpOpen"
      overlay-class="help-overlay"
      v-model:panel-ref="helpModalEl"
      panel-class="help-modal context-help draggable-modal"
      :panel-style="helpModalStyle"
      :dragging="helpDragging"
      panel-aria-labelledby="help-title"
      @overlay-click="closeHelp"
      @panel-pointerdown="startHelpDrag"
    >
        <div class="help-head">
          <h2 id="help-title">{{ t('help.title') }}</h2>
          <ModalCloseButton :label="t('help.close')" @close="closeHelp" />
        </div>

        <ContextHelp />
        <section class="help-section">
          <h3>{{ t('help.keyboard') }}</h3>
          <div class="help-list">
            <div class="help-row"><kbd>F1</kbd><span>{{ t('rules.shortcut') }}</span></div>
            <div class="help-row"><kbd>ESC</kbd><span>{{ t('help.escape') }}</span></div>
            <div class="help-row"><kbd>Ctrl + Z</kbd><span>{{ t('help.undo') }}</span></div>
            <div v-if="!isStaticBuild" class="help-row"><kbd>Ctrl + D</kbd><span>{{ t('help.debug') }}</span></div>
            <div class="help-row"><kbd>A</kbd><span>{{ t('help.playGems') }}</span></div>
            <div class="help-row"><kbd>1–4</kbd><span>{{ t('help.switchMage') }}</span></div>
            <div class="help-row"><kbd>Tab</kbd><span>{{ t('help.cyclePlayers') }}</span></div>
            <div class="help-row"><kbd>Q</kbd><span>{{ t('help.viewDeck') }}</span></div>
            <div class="help-row"><kbd>W</kbd><span>{{ t('help.viewDiscard') }}</span></div>
            <div class="help-row"><kbd>Space</kbd><span>{{ t('help.space') }}</span></div>
          </div>
        </section>

        <section class="help-section">
          <h3>{{ t('help.previews') }}</h3>
          <div class="help-list">
            <div class="help-row"><kbd>{{ t('help.mouseWheel') }}</kbd><span>{{ t('help.zoom') }}</span></div>
          </div>
        </section>

    </ModalBase>

    <ModalBase
      v-if="state.phase === 'gameover'"
      overlay-class="overlay"
      v-model:panel-ref="gameoverModalEl"
      panel-class="draggable-modal"
      :panel-style="gameoverModalStyle"
      :dragging="gameoverDragging"
      @overlay-click="returnToMainMenu"
      @panel-pointerdown="startGameoverDrag"
    >
        <h2 class="gameover-title">{{ state.game.winner === 'players' ? t('gameover.victory') : t('gameover.defeat') }}</h2>
        <p v-if="outcome" class="gameover-reason">{{ outcome }}</p>
        <button class="btn primary" @click="returnToMainMenu">{{ t('gameover.back') }}</button>
    </ModalBase>
  </div>
</template>

<style scoped>
.handoff-overlay { margin: auto; text-align: center; padding: 32px; background: var(--panel); color: var(--text); border: 1px solid var(--accent); border-radius: 12px; }
.handoff-overlay::backdrop { background: #10131c; }
.handoff-overlay h2 { margin: 0 0 20px; }
</style>
