import { computed, ref, watch } from 'vue'
import { useI18n } from '../i18n'
import { useGame } from './useGame'

type TutorialStepId = 'welcome' | 'turn' | 'gems' | 'market' | 'charge' | 'breach' | 'spell' | 'end' | 'nemesis' | 'complete'

const stepIds: TutorialStepId[] = ['welcome', 'turn', 'gems', 'market', 'charge', 'breach', 'spell', 'end', 'nemesis', 'complete']
const anchors: Partial<Record<TutorialStepId, string>> = {
  turn: '.turn-order-cards',
  gems: '.hand',
  market: '.market-col',
  charge: '.controls',
  breach: '.breaches',
  spell: '.hand',
  end: '.controls',
  nemesis: '.nemesis-info-region',
}

interface TutorialBaseline {
  played: number
  discarded: number
  charge: number
  breachProgress: number
  prepped: number
}

export function useTutorial() {
  const { state } = useGame()
  const { t } = useI18n()
  const active = ref(false)
  const index = ref(0)
  const baseline = ref<TutorialBaseline>({ played: 0, discarded: 0, charge: 0, breachProgress: 0, prepped: 0 })
  const turnAtEndStep = ref<string | null>(null)
  let advanceTimer: number | undefined

  const id = computed(() => stepIds[index.value] ?? 'complete')
  const currentStep = computed(() => ({
    id: id.value,
    title: t(`tutorial.${id.value}.title`),
    text: t(`tutorial.${id.value}.text`),
    anchor: anchors[id.value],
  }))
  const visible = computed(() => active.value && !!state.game && !state.game.pendingDecision
    && !state.viewPile && !state.helpOpen && !state.exitPrompt && !state.cardMotionBatchActive)

  function metrics(): TutorialBaseline {
    const players = state.game?.players ?? []
    return {
      played: players.reduce((sum, player) => sum + player.playedThisTurn.length, 0),
      discarded: players.reduce((sum, player) => sum + player.discard.length, 0),
      charge: players.reduce((sum, player) => sum + player.charge, 0),
      breachProgress: players.reduce((sum, player) => sum + player.breaches.reduce((breachSum, breach) =>
        breachSum + breach.focusCount + (breach.opened ? 1 : 0), 0), 0),
      prepped: players.reduce((sum, player) => sum + player.breaches.reduce((breachSum, breach) =>
        breachSum + breach.prepSpells.length, 0), 0),
    }
  }

  function completed(stepId: TutorialStepId): boolean {
    const current = metrics()
    if (stepId === 'gems') return current.played > baseline.value.played
    if (stepId === 'market') return current.discarded > baseline.value.discarded
    if (stepId === 'charge') return current.charge > baseline.value.charge
    if (stepId === 'breach') return current.breachProgress > baseline.value.breachProgress
    if (stepId === 'spell') return current.prepped > baseline.value.prepped
    if (stepId === 'end') return state.phase === 'discard_order'
      || (!!turnAtEndStep.value && state.game?.currentTurn !== turnAtEndStep.value)
    return false
  }

  function clearAdvanceTimer() {
    if (advanceTimer !== undefined) window.clearTimeout(advanceTimer)
    advanceTimer = undefined
  }

  function start() {
    if (!state.game) return
    clearAdvanceTimer()
    baseline.value = metrics()
    turnAtEndStep.value = null
    index.value = 0
    active.value = true
  }

  function stop() {
    clearAdvanceTimer()
    active.value = false
  }

  function next() {
    clearAdvanceTimer()
    if (index.value >= stepIds.length - 1) {
      stop()
      return
    }
    index.value += 1
    if (id.value === 'end') turnAtEndStep.value = state.game?.currentTurn ?? null
  }

  function previous() {
    clearAdvanceTimer()
    if (index.value > 0) index.value -= 1
    if (id.value === 'end') turnAtEndStep.value = state.game?.currentTurn ?? null
  }

  watch(() => [
    visible.value,
    state.phase,
    state.game?.currentTurn,
    ...Object.values(metrics()),
  ], () => {
    if (!state.game) {
      stop()
      return
    }
    if (!active.value || !visible.value || !completed(id.value)) return
    clearAdvanceTimer()
    advanceTimer = window.setTimeout(() => {
      if (active.value && completed(id.value)) next()
    }, 300)
  })

  return {
    active,
    visible,
    index,
    total: stepIds.length,
    currentStep,
    start,
    stop,
    next,
    previous,
  }
}
