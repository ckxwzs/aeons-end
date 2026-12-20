<script setup lang="ts">
import { computed, getCurrentInstance, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PlayerTargetRef } from '@engine/types'
import { displayCardName, displayLocalizedMageName } from '../../i18n/display'
import { useI18n } from '../../i18n'
import { pulseTokenImageUrl } from '../../card-images'
import { createTurnOrderLabels, turnOrderActorLabel, turnOrderActorTokenUrl } from '../../game/turn-order-labels'
import { BATTLE_BOARD_ADAPTER_KEY, type BattleBoardAdapter } from '../../game/battle-board/adapter'
import CardSelectionPanel, { type CardSelectionItem } from '../CardSelectionPanel.vue'
import CardDistributionPanel from '../CardDistributionPanel.vue'
import TurnOrderTokenRow, { type TurnOrderTokenItem } from '../TurnOrderTokenRow.vue'
import PlayerDamageChoice, { type PlayerDamageChoiceItem } from '../PlayerDamageChoice.vue'
import TokenAmountChoicePanel from '../TokenAmountChoicePanel.vue'
import DecisionSharedActions from '../DecisionSharedActions.vue'
import {
  decisionAvailableButtons,
  decisionButtonByAction,
  isDecisionInputTarget,
  isDecisionSpaceEvent,
  type DecisionSharedAction,
} from '../decision-shared'
import { translateBoardText, useBoardText, type BoardActionEntry, type BoardPlayer } from './types'

const props = defineProps<{
  entries: BoardActionEntry[]
  disabled: boolean
}>()

const emit = defineEmits<{ (event: 'act', entry: BoardActionEntry): void }>()
const bt = useBoardText()
const { t, locale } = useI18n()

const instance = getCurrentInstance()
const injectedAdapter = inject(BATTLE_BOARD_ADAPTER_KEY, null)
const adapter = computed<BattleBoardAdapter | null>(() => {
  if (injectedAdapter) return injectedAdapter
  const parent = instance?.parent as { props?: { adapter?: BattleBoardAdapter } } | null | undefined
  const candidate = parent?.props?.adapter
  return candidate && typeof candidate === 'object' ? candidate : null
})
const viewChoice = computed<Record<string, unknown> | null>(() => {
  const raw = adapter.value?.view?.choice as unknown
  return asRecord(raw) as Record<string, unknown> | null
})
const players = computed<BoardPlayer[]>(() => {
  const list = adapter.value?.view?.players
  return Array.isArray(list) ? list : []
})

const rootEl = ref<HTMLElement | null>(null)

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function safeCardName(cardId: string | undefined): string {
  if (!cardId || cardId === 'unknown' || cardId === 'card_back') return t('online.hiddenCard')
  try {
    return displayCardName(cardId, locale.value) || t('online.unknownCard')
  } catch {
    return t('online.unknownCard')
  }
}

function playerNameFor(playerId: string): string {
  const player = players.value.find(candidate => candidate.id === playerId)
  if (!player) return playerId
  try {
    return displayLocalizedMageName(player.mageType, locale.value) || playerId
  } catch {
    return playerId
  }
}

function zoneLabelText(zone: string): string {
  switch (zone) {
    case 'hand': return t('decision.zone.hand')
    case 'discard': return t('decision.zone.discard')
    case 'deck': return t('decision.zone.deck')
    case 'swap_zone': return t('decision.zone.swap')
    case 'played_this_turn': return t('decision.zone.played')
    case 'player_cards_in_play': return t('decision.zone.inPlay')
    case 'specific_deck': return t('online.answer.zone.specificDeck')
    default: return zone.replace(/_/g, ' ').toUpperCase()
  }
}

interface EntryAnswer {
  entry: BoardActionEntry
  answer: Record<string, unknown>
}

function entryKind(entry: BoardActionEntry, answer: Record<string, unknown> | null): string {
  return entry.answerKind ?? asString(answer?.kind) ?? ''
}

const answerEntries = computed<EntryAnswer[]>(() => props.entries.flatMap(entry => {
  const answer = asRecord(entry.answer)
  return answer ? [{ entry, answer }] : []
}))

const answerKind = computed(() => {
  const first = props.entries[0]
  if (!first) return ''
  return entryKind(first, asRecord(first.answer))
})

function entriesOfKind(kind: string): EntryAnswer[] {
  return answerEntries.value.filter(({ entry, answer }) => entryKind(entry, answer) === kind)
}

function allEntriesAreKind(kind: string): boolean {
  return answerEntries.value.length === props.entries.length &&
    answerEntries.value.every(({ entry, answer }) => entryKind(entry, answer) === kind)
}

function submitEntry(entry: BoardActionEntry | null | undefined) {
  if (!entry || props.disabled) return
  emit('act', entry)
}

const decisionKey = computed(() => {
  const decisionId = props.entries[0]?.action?.args?.[0]
  return `${answerKind.value}:${typeof decisionId === 'string' ? decisionId : String(decisionId ?? '')}`
})

interface ActionView {
  items: DecisionSharedAction[]
  entries: Record<string, BoardActionEntry>
}

function buildEntriesView(list: EntryAnswer[]): ActionView {
  const entries: Record<string, BoardActionEntry> = {}
  const single = list.length === 1
  const items = list.map(({ entry, answer }) => {
    const kind = entryKind(entry, answer)
    let dataAction: string | undefined
    let primary = single
    if (kind === 'confirm_oracle_nemesis_damage_target') {
      const accepted = answer.accepted === true
      dataAction = accepted ? 'yes' : 'no'
      primary = accepted
    } else if (kind === 'choose_optional') {
      const accepted = answer.accepted === true
      dataAction = accepted ? 'accept' : 'skip'
      primary = accepted
    } else if (kind === 'allocate_divided_damage') {
      const action = asString(answer.action)
      if (action === 'confirm') {
        dataAction = 'confirm'
        primary = true
      } else {
        primary = false
      }
    } else if (kind === 'select_prepped_spell' || kind === 'select_conjure_breach') {
      if (answer.choice === null || answer.choice === undefined) {
        dataAction = 'skip'
        primary = false
      }
    } else if (kind.startsWith('confirm_') || kind === 'await_card_motions') {
      dataAction = 'confirm'
      primary = true
    } else if (kind === 'choose_turn_order_position') {
      dataAction = asString(answer.position)
      primary = answer.position === 'top'
    } else if (kind === 'select_life_target' || kind === 'select_player_target' ||
      kind === 'select_damage_target' || kind === 'choose_one') {
      primary = true
    } else if (kind === 'select_breach' || kind === 'select_exhaust_breach') {
      primary = false
    }
    entries[entry.key] = entry
    return {
      key: entry.key,
      label: entry.label,
      dataAction,
      answerKind: kind,
      primary,
    }
  })
  return { items, entries }
}

function choiceOptionLabel(option: Record<string, unknown>): string | undefined {
  const label = asString(option.label) ?? ''
  const labelKey = asString(option.labelKey)
  if (!labelKey) return label || undefined
  const params = asRecord(option.labelParams)
  const regionId = asString(option.regionId)
  const translated = translateBoardText(
    locale.value,
    label,
    labelKey,
    (params as Record<string, string | number> | null) ?? (regionId ? { region: regionId } : undefined),
  )
  return translated || label || undefined
}

const actionView = computed<ActionView>(() => {
  const kind = answerKind.value
  if (kind === 'choose_one' && allEntriesAreKind('choose_one')) {
    const optionLabels = new Map<string, string>()
    const rawOptions = viewChoice.value?.options
    if (Array.isArray(rawOptions)) {
      for (const rawOption of rawOptions) {
        const option = asRecord(rawOption)
        const id = asString(option?.id)
        if (!option || !id) continue
        const label = choiceOptionLabel(option)
        if (label) optionLabels.set(id, label)
      }
    }
    const list = entriesOfKind('choose_one')
    const view = buildEntriesView(list)
    view.items = view.items.map((item, index) => {
      const { entry, answer } = list[index]!
      const optionId = asString(answer.optionId) ?? ''
      return {
        ...item,
        label: optionLabels.get(optionId) ?? entry.label,
        primary: true,
        dataAction: list.length === 1 ? 'confirm' : undefined,
      }
    })
    return view
  }
  return buildEntriesView(answerEntries.value)
})

function chooseActionItem(item: DecisionSharedAction) {
  submitEntry(actionView.value.entries[item.key])
}

interface CardChoiceInfo {
  key: string
  cardId: string
  faceDown: boolean
  zone: string
  index: number
}

function isHiddenPreppedChoice(playerId: string, breachIndex: number, spellIndex: number): boolean {
  const player = players.value.find(candidate => candidate.id === playerId)
  if (!player) return false
  const breach = (player.breaches ?? []).find(candidate =>
    (typeof candidate.index === 'number' ? candidate.index : -1) === breachIndex)
  if (!breach) return false
  const visible = Array.isArray(breach.preppedSpells) ? breach.preppedSpells[spellIndex] : undefined
  return !visible || visible === 'unknown'
}

function cardChoiceInfo(value: unknown): CardChoiceInfo | null {
  const record = asRecord(value)
  if (!record) return null
  const zone = asString(record.zone)
  const index = asNumber(record.index)
  if (!zone || index === undefined) return null
  const cardId = asString(record.cardId) ?? 'unknown'
  const faceDown = cardId === 'unknown' || cardId === 'card_back'
  const key = faceDown ? `face_down:${zone}:${index}` : `${zone}:${index}:${cardId}`
  return { key, cardId, faceDown, zone, index }
}

function selectionCardName(info: { cardId: string; faceDown: boolean }): string {
  return info.faceDown
    ? t('pile.cardBack', { title: t('pile.deck') })
    : safeCardName(info.cardId)
}

interface SelectionModel {
  kind: 'select_cards' | 'select_collective_cards' | 'select_prepped_spells'
  items: CardSelectionItem[]
  min: number
  max: number
  reorderable: boolean
  initialSelectedKeys: string[]
  initialOrderKeys: string[]
  allowSkip: boolean
  summary: string
  confirmEntry: (selectedKeys: string[], orderKeys: string[]) => BoardActionEntry | null
  skipEntry: () => BoardActionEntry | null
}

function joinNames(names: string[]): string {
  return [...new Set(names)].join(locale.value === 'zh' ? '、' : ', ')
}

function buildSelectCardsModel(): SelectionModel | null {
  if (!allEntriesAreKind('select_cards')) return null
  const list = entriesOfKind('select_cards')
  if (list.length === 0) return null
  const reorderable = viewChoice.value?.reorderable === true ||
    list.some(({ answer }) => Array.isArray(answer.order))
  const candidateMap = new Map<string, CardChoiceInfo>()
  let orderSource: unknown[] | null = null
  const addCandidate = (value: unknown): CardChoiceInfo | null => {
    const info = cardChoiceInfo(value)
    if (info && !candidateMap.has(info.key)) candidateMap.set(info.key, info)
    return info
  }
  if (reorderable) {
    let longest: unknown[] = []
    for (const { answer } of list) {
      const order = Array.isArray(answer.order) ? answer.order : []
      for (const value of order) addCandidate(value)
      if (order.length > longest.length) {
        longest = order
        orderSource = order
      }
    }
    if (candidateMap.size === 0) {
      for (const { answer } of list) {
        const choices = Array.isArray(answer.choices) ? answer.choices : []
        for (const value of choices) addCandidate(value)
      }
    }
  } else {
    for (const { answer } of list) {
      const choices = Array.isArray(answer.choices) ? answer.choices : []
      for (const value of choices) addCandidate(value)
    }
  }
  // An empty-card selection (for example "choose none") keeps the legacy action list.
  if (candidateMap.size === 0) return null

  const candidateOrder: string[] = []
  if (reorderable && orderSource) {
    for (const value of orderSource) {
      const info = cardChoiceInfo(value)
      if (info && !candidateOrder.includes(info.key)) candidateOrder.push(info.key)
    }
  }
  for (const key of candidateMap.keys()) {
    if (!candidateOrder.includes(key)) candidateOrder.push(key)
  }

  const choiceKeys = (answer: Record<string, unknown>): string[] => {
    const choices = Array.isArray(answer.choices) ? answer.choices : []
    return choices.flatMap(value => {
      const info = cardChoiceInfo(value)
      return info ? [info.key] : []
    })
  }
  const orderKeys = (answer: Record<string, unknown>): string[] => {
    const order = Array.isArray(answer.order) ? answer.order : []
    return order.flatMap(value => {
      const info = cardChoiceInfo(value)
      return info ? [info.key] : []
    })
  }
  const lengths = list.map(({ answer }) => choiceKeys(answer).length)
  const min = Math.min(...lengths)
  const max = Math.max(...lengths)
  if (!reorderable && list.length === 1 && min === 1 && max === 1) return null

  const match = (selectedKeys: string[], selectedOrderKeys: string[]): BoardActionEntry | null => {
    const selected = new Set(selectedKeys)
    if (selected.size !== selectedKeys.length) return null
    for (const { entry, answer } of list) {
      const keys = choiceKeys(answer)
      if (keys.length !== selected.size || keys.some(key => !selected.has(key))) continue
      if (reorderable) {
        const order = orderKeys(answer)
        if (order.length !== selectedOrderKeys.length ||
          order.some((key, index) => key !== selectedOrderKeys[index])) continue
      }
      return entry
    }
    return null
  }
  const findEmpty = (): BoardActionEntry | null => {
    for (const { entry, answer } of list) {
      if (choiceKeys(answer).length === 0) return entry
    }
    return null
  }

  const items = candidateOrder.flatMap(key => {
    const info = candidateMap.get(key)
    if (!info) return []
    return [{
      key: info.key,
      cardId: info.faceDown ? 'card_back' : info.cardId,
      cardName: selectionCardName(info),
      faceDown: info.faceDown,
      groupKey: info.zone,
      groupLabel: zoneLabelText(info.zone),
    } satisfies CardSelectionItem]
  })
  return {
    kind: 'select_cards',
    items,
    min,
    max,
    reorderable,
    initialSelectedKeys: [],
    initialOrderKeys: reorderable ? candidateOrder.slice() : [],
    allowSkip: min === 0 && !reorderable && findEmpty() !== null,
    summary: joinNames(items.map(item => item.cardName)),
    confirmEntry: match,
    skipEntry: findEmpty,
  }
}

interface CollectiveChoiceInfo {
  key: string
  playerId: string
  cardId: string
  faceDown: boolean
  zone: string
  index: number
}

function collectiveChoiceInfo(value: unknown): CollectiveChoiceInfo | null {
  const record = asRecord(value)
  if (!record) return null
  const playerId = asString(record.playerId)
  const inner = cardChoiceInfo(record.choice)
  if (!playerId || !inner) return null
  return {
    key: `${playerId}:${inner.key}`,
    playerId,
    cardId: inner.cardId,
    faceDown: inner.faceDown,
    zone: inner.zone,
    index: inner.index,
  }
}

function buildCollectiveModel(): SelectionModel | null {
  if (!allEntriesAreKind('select_collective_cards')) return null
  const list = entriesOfKind('select_collective_cards')
  if (list.length === 0) return null
  const candidateMap = new Map<string, CollectiveChoiceInfo>()
  for (const { answer } of list) {
    const choices = Array.isArray(answer.choices) ? answer.choices : []
    for (const value of choices) {
      const info = collectiveChoiceInfo(value)
      if (info && !candidateMap.has(info.key)) candidateMap.set(info.key, info)
    }
  }
  if (candidateMap.size === 0) return null
  const choiceKeys = (answer: Record<string, unknown>): string[] => {
    const choices = Array.isArray(answer.choices) ? answer.choices : []
    return choices.flatMap(value => {
      const info = collectiveChoiceInfo(value)
      return info ? [info.key] : []
    })
  }
  const lengths = list.map(({ answer }) => choiceKeys(answer).length)
  const min = Math.min(...lengths)
  const max = Math.max(...lengths)
  const match = (selectedKeys: string[]): BoardActionEntry | null => {
    const selected = new Set(selectedKeys)
    if (selected.size !== selectedKeys.length) return null
    for (const { entry, answer } of list) {
      const keys = choiceKeys(answer)
      if (keys.length === selected.size && keys.every(key => selected.has(key))) return entry
    }
    return null
  }
  const findEmpty = (): BoardActionEntry | null => {
    for (const { entry, answer } of list) {
      if (choiceKeys(answer).length === 0) return entry
    }
    return null
  }
  const items = [...candidateMap.values()].map<CardSelectionItem>(info => ({
    key: info.key,
    cardId: info.faceDown ? 'card_back' : info.cardId,
    cardName: selectionCardName(info),
    faceDown: info.faceDown,
    groupKey: `${info.playerId}:${info.zone}`,
    groupLabel: t('decision.collectiveGroup', {
      name: playerNameFor(info.playerId),
      zone: zoneLabelText(info.zone),
    }),
  }))
  return {
    kind: 'select_collective_cards',
    items,
    min,
    max,
    reorderable: false,
    initialSelectedKeys: [],
    initialOrderKeys: [],
    allowSkip: min === 0 && findEmpty() !== null,
    summary: joinNames(items.map(item => item.cardName)),
    confirmEntry: selectedKeys => match(selectedKeys),
    skipEntry: findEmpty,
  }
}

interface PreppedChoiceInfo {
  key: string
  playerId: string
  cardId: string
  faceDown: boolean
}

function preppedChoiceInfo(value: unknown): PreppedChoiceInfo | null {
  const record = asRecord(value)
  if (!record) return null
  const playerId = asString(record.playerId)
  const breachIndex = asNumber(record.breachIndex)
  const spellIndex = asNumber(record.spellIndex)
  const cardId = asString(record.cardId) ?? 'unknown'
  if (!playerId || breachIndex === undefined || spellIndex === undefined) return null
  const faceDown = isHiddenPreppedChoice(playerId, breachIndex, spellIndex) ||
    cardId === 'unknown' || cardId === 'card_back'
  const key = faceDown
    ? `face_down:${playerId}:${breachIndex}:${spellIndex}`
    : `${playerId}:${breachIndex}:${spellIndex}:${cardId}`
  return { key, playerId, cardId, faceDown }
}

function buildPreppedModel(): SelectionModel | null {
  if (!allEntriesAreKind('select_prepped_spells')) return null
  const list = entriesOfKind('select_prepped_spells')
  if (list.length === 0) return null
  const candidateMap = new Map<string, PreppedChoiceInfo>()
  for (const { answer } of list) {
    const choices = Array.isArray(answer.choices) ? answer.choices : []
    for (const value of choices) {
      const info = preppedChoiceInfo(value)
      if (info && !candidateMap.has(info.key)) candidateMap.set(info.key, info)
    }
  }
  if (candidateMap.size === 0) return null
  const choiceKeys = (answer: Record<string, unknown>): string[] => {
    const choices = Array.isArray(answer.choices) ? answer.choices : []
    return choices.flatMap(value => {
      const info = preppedChoiceInfo(value)
      return info ? [info.key] : []
    })
  }
  const answerKeySets = list.map(({ answer }) => new Set(choiceKeys(answer)))
  const requiredKeys = [...candidateMap.keys()].filter(key =>
    answerKeySets.every(keys => keys.has(key)))
  const lengths = list.map(({ answer }) => choiceKeys(answer).length)
  const min = Math.min(...lengths)
  const max = Math.max(...lengths)
  const match = (selectedKeys: string[]): BoardActionEntry | null => {
    const selected = new Set(selectedKeys)
    if (selected.size !== selectedKeys.length) return null
    for (const { entry, answer } of list) {
      const keys = choiceKeys(answer)
      if (keys.length === selected.size && keys.every(key => selected.has(key))) return entry
    }
    return null
  }
  const items = [...candidateMap.values()].map<CardSelectionItem>(info => ({
    key: info.key,
    cardId: info.faceDown ? 'card_back' : info.cardId,
    cardName: selectionCardName(info),
    faceDown: info.faceDown,
    groupKey: info.playerId,
    groupLabel: playerNameFor(info.playerId),
  }))
  return {
    kind: 'select_prepped_spells',
    items,
    min,
    max,
    reorderable: false,
    initialSelectedKeys: requiredKeys,
    initialOrderKeys: [],
    allowSkip: false,
    summary: joinNames(items.map(item => item.cardName)),
    confirmEntry: selectedKeys => match(selectedKeys),
    skipEntry: () => null,
  }
}

const selectionModel = computed<SelectionModel | null>(() => {
  const kind = answerKind.value
  if (kind === 'select_cards') return buildSelectCardsModel()
  if (kind === 'select_collective_cards') return buildCollectiveModel()
  if (kind === 'select_prepped_spells') return buildPreppedModel()
  return null
})

const selectedCardKeys = ref<string[]>([])
const selectedCardOrderKeys = ref<string[]>([])

const selectionModelKey = computed(() => {
  const model = selectionModel.value
  if (!model) return ''
  return `${model.kind}:${model.items.map(item => item.key).join(',')}:${model.min}:${model.max}:${model.reorderable}`
})

watch([decisionKey, selectionModelKey], () => {
  const model = selectionModel.value
  selectedCardKeys.value = model ? model.initialSelectedKeys.slice() : []
  selectedCardOrderKeys.value = model ? model.initialOrderKeys.slice() : []
}, { immediate: true })

const orderedSelectionItems = computed<CardSelectionItem[]>(() => {
  const model = selectionModel.value
  if (!model) return []
  if (!model.reorderable) return model.items
  const order = new Map(selectedCardOrderKeys.value.map((key, index) => [key, index]))
  return [...model.items].sort((left, right) =>
    (order.get(left.key) ?? Number.MAX_SAFE_INTEGER) - (order.get(right.key) ?? Number.MAX_SAFE_INTEGER))
})

function reorderSelection(keys: string[]) {
  const model = selectionModel.value
  if (!model?.reorderable) return
  const validKeys = new Set(model.items.map(item => item.key))
  const next = keys.filter((key, index) => validKeys.has(key) && keys.indexOf(key) === index)
  for (const item of model.items) {
    if (!next.includes(item.key)) next.push(item.key)
  }
  selectedCardOrderKeys.value = next
}

function confirmSelection() {
  const model = selectionModel.value
  if (!model) return
  if (props.disabled) return
  const selectedCount = selectedCardKeys.value.length
  if (selectedCount < model.min || selectedCount > model.max) return
  submitEntry(model.confirmEntry(selectedCardKeys.value, selectedCardOrderKeys.value))
}

function skipSelection() {
  const model = selectionModel.value
  if (!model) return
  submitEntry(model.skipEntry())
}

interface TurnOrderReorderModel {
  cards: Array<{ index: number; cardId: string }>
  initialOrder: number[]
  match: (order: number[]) => BoardActionEntry | null
}

const turnOrderLabels = computed(() => createTurnOrderLabels(players.value))

const reorderModel = computed<TurnOrderReorderModel | null>(() => {
  if (!allEntriesAreKind('reorder_turn_order')) return null
  const list = entriesOfKind('reorder_turn_order')
  if (list.length === 0) return null
  const rawCards = viewChoice.value?.cards
  if (!Array.isArray(rawCards)) return null
  const cards = rawCards.flatMap(value => {
    const record = asRecord(value)
    const index = asNumber(record?.index)
    const cardId = asString(record?.cardId)
    return index !== undefined && cardId ? [{ index, cardId }] : []
  })
  if (cards.length === 0) return null
  const match = (order: number[]): BoardActionEntry | null => {
    for (const { entry, answer } of list) {
      const candidateOrder = Array.isArray(answer.order) ? answer.order : []
      if (candidateOrder.length !== order.length) continue
      if (candidateOrder.every((value, index) => value === order[index])) return entry
    }
    return null
  }
  return {
    cards,
    initialOrder: cards.map(card => card.index),
    match,
  }
})

const selectedOrder = ref<number[]>([])

watch([decisionKey, computed(() => reorderModel.value?.cards.map(card => card.index).join(',') ?? '')], () => {
  selectedOrder.value = reorderModel.value ? reorderModel.value.initialOrder.slice() : []
}, { immediate: true })

function reorderTurnOrderItem(cardId: string): string {
  return turnOrderActorLabel(cardId, turnOrderLabels.value)
}

function turnOrderTokenUrl(cardId: string): string | undefined {
  return turnOrderActorTokenUrl(cardId, players.value)
}

const reorderItems = computed<TurnOrderTokenItem[]>(() => {
  const model = reorderModel.value
  if (!model) return []
  return selectedOrder.value.flatMap(index => {
    const card = model.cards.find(candidate => candidate.index === index)
    if (!card) return []
    return [{
      key: String(card.index),
      label: reorderTurnOrderItem(card.cardId),
      tokenUrl: turnOrderTokenUrl(card.cardId),
    }]
  })
})

function reorderTurnOrder(keys: string[]) {
  if (!reorderModel.value) return
  selectedOrder.value = keys.map(Number).filter(index => Number.isInteger(index))
}

function resetReorder() {
  selectedOrder.value = reorderModel.value ? reorderModel.value.initialOrder.slice() : []
}

const reorderFooterItems = computed<DecisionSharedAction[]>(() => {
  const model = reorderModel.value
  if (!model) return []
  const matched = model.match(selectedOrder.value)
  return [{
    key: 'confirm',
    label: t('decision.returnCards'),
    dataAction: 'confirm',
    answerKind: 'reorder_turn_order',
    primary: true,
    disabled: selectedOrder.value.length !== model.cards.length || matched === null,
  }]
})

function chooseReorderFooter(item: DecisionSharedAction) {
  if (item.disabled || item.key !== 'confirm' || !reorderModel.value) return
  submitEntry(reorderModel.value.match(selectedOrder.value))
}

const turnOrderCardModel = computed<{ items: TurnOrderTokenItem[]; entries: Record<string, BoardActionEntry> } | null>(() => {
  if (!allEntriesAreKind('select_turn_order_card')) return null
  const list = entriesOfKind('select_turn_order_card')
  if (list.length === 0) return null
  const entries: Record<string, BoardActionEntry> = {}
  const items: TurnOrderTokenItem[] = []
  for (const { entry, answer } of list) {
    const choice = asRecord(answer.choice)
    const index = asNumber(choice?.index)
    const cardId = asString(choice?.cardId)
    if (index === undefined || !cardId) return null
    const key = String(index)
    if (entries[key]) continue
    entries[key] = entry
    items.push({
      key,
      label: reorderTurnOrderItem(cardId),
      tokenUrl: turnOrderTokenUrl(cardId),
    })
  }
  return { items, entries }
})

function chooseTurnOrderCard(item: TurnOrderTokenItem) {
  submitEntry(turnOrderCardModel.value?.entries[item.key])
}

interface DistributionModel {
  cards: Array<{ cardId: string; instanceId: string }>
  players: Array<{ playerId: string; mageName: string }>
  match: (assignments: Array<{ instanceId: string; playerId: string }>) => BoardActionEntry | null
}

const distributionModel = computed<DistributionModel | null>(() => {
  if (!allEntriesAreKind('distribute_cards')) return null
  const list = entriesOfKind('distribute_cards')
  if (list.length === 0) return null
  const rawCards = viewChoice.value?.cards
  if (!Array.isArray(rawCards)) return null
  const cards = rawCards.flatMap(value => {
    const record = asRecord(value)
    const cardId = asString(record?.cardId)
    const instanceId = asString(record?.instanceId)
    return cardId && instanceId ? [{ cardId, instanceId }] : []
  })
  if (cards.length === 0) return null
  const assignmentsByEntry = list.map(({ entry, answer }) => {
    const rawAssignments = Array.isArray(answer.assignments) ? answer.assignments : []
    const map = new Map<string, string>()
    for (const value of rawAssignments) {
      const record = asRecord(value)
      const instanceId = asString(record?.instanceId)
      const playerId = asString(record?.playerId)
      if (instanceId && playerId) map.set(instanceId, playerId)
    }
    return { entry, map }
  })
  const playerIds: string[] = []
  for (const { map } of assignmentsByEntry) {
    for (const playerId of map.values()) {
      if (!playerIds.includes(playerId)) playerIds.push(playerId)
    }
  }
  if (playerIds.length === 0) return null
  const match = (assignments: Array<{ instanceId: string; playerId: string }>): BoardActionEntry | null => {
    for (const { entry, map } of assignmentsByEntry) {
      if (map.size !== assignments.length) continue
      if (assignments.every(assignment => map.get(assignment.instanceId) === assignment.playerId)) return entry
    }
    return null
  }
  return {
    cards,
    players: playerIds.map(playerId => ({ playerId, mageName: playerNameFor(playerId) })),
    match,
  }
})

function confirmDistribution(assignments: Array<{ instanceId: string; playerId: string }>) {
  submitEntry(distributionModel.value?.match(assignments))
}

interface TokenAmountModel {
  min: number
  max: number
  entryFor: (amount: number) => BoardActionEntry | null
}

const tokenAmountModel = computed<TokenAmountModel | null>(() => {
  if (!allEntriesAreKind('choose_token_amount')) return null
  const list = entriesOfKind('choose_token_amount')
  if (list.length === 0) return null
  const byAmount = new Map<number, BoardActionEntry>()
  for (const { entry, answer } of list) {
    const amount = asNumber(answer.amount)
    if (amount === undefined || !Number.isInteger(amount)) return null
    if (!byAmount.has(amount)) byAmount.set(amount, entry)
  }
  const values = [...byAmount.keys()].sort((left, right) => left - right)
  const min = values[0]!
  const max = values[values.length - 1]!
  if (max - min > 100) return null
  return {
    min,
    max,
    entryFor: amount => Number.isInteger(amount) ? byAmount.get(amount) ?? null : null,
  }
})

const selectedTokenAmount = ref(0)

const tokenAmountModelKey = computed(() => {
  const model = tokenAmountModel.value
  return model ? `${model.min}:${model.max}` : ''
})

watch([decisionKey, tokenAmountModelKey], () => {
  selectedTokenAmount.value = tokenAmountModel.value?.min ?? 0
}, { immediate: true })

function confirmTokenAmount() {
  const model = tokenAmountModel.value
  if (!model || props.disabled) return
  const amount = selectedTokenAmount.value
  if (!Number.isInteger(amount) || amount < model.min || amount > model.max) return
  submitEntry(model.entryFor(amount))
}

interface PlayerAllocationModel {
  choices: PlayerDamageChoiceItem[]
  allocation: { total: number; remaining: number }
  targetIds: Record<string, string>
  addEntry: (playerId: string) => BoardActionEntry | null
  removeEntry: (playerId: string) => BoardActionEntry | null
  confirmEntry: BoardActionEntry | null
}

const playerAllocationModel = computed<PlayerAllocationModel | null>(() => {
  if (!allEntriesAreKind('allocate_divided_damage')) return null
  const choice = viewChoice.value
  if (!choice || choice.kind !== 'allocate_divided_damage') return null
  const total = asNumber(choice.total)
  const remaining = asNumber(choice.remaining)
  const rawTargets = choice.targets
  if (total === undefined || remaining === undefined || !Array.isArray(rawTargets) || rawTargets.length === 0) {
    return null
  }
  const targets: Array<{ id: string; playerId: string; amount: number }> = []
  for (const rawTarget of rawTargets) {
    const record = asRecord(rawTarget)
    if (!record || record.kind !== 'player') return null
    const id = asString(record.id)
    const playerId = asString(record.playerId)
    if (!id || !playerId) return null
    targets.push({ id, playerId, amount: asNumber(record.amount) ?? 0 })
  }
  const list = entriesOfKind('allocate_divided_damage')
  const confirm = list.find(({ answer }) => answer.action === 'confirm')?.entry ?? null
  const addEntry = (playerId: string): BoardActionEntry | null => {
    const targetId = targets.find(target => target.playerId === playerId)?.id
    if (!targetId) return null
    return list.find(({ entry, answer }) =>
      answer.action === 'add' && asString(answer.targetId) === targetId)?.entry ?? null
  }
  const removeEntry = (playerId: string): BoardActionEntry | null => {
    const targetId = targets.find(target => target.playerId === playerId)?.id
    if (!targetId) return null
    return list.find(({ entry, answer }) =>
      answer.action === 'remove' && asString(answer.targetId) === targetId)?.entry ?? null
  }
  const targetIds: Record<string, string> = {}
  const choices = targets.map<PlayerDamageChoiceItem>(target => {
    targetIds[target.playerId] = target.id
    const player = players.value.find(candidate => candidate.id === target.playerId)
    return {
      target: { kind: 'player', playerId: target.playerId } as PlayerTargetRef,
      mageName: playerNameFor(target.playerId),
      hp: player ? player.hp : null,
      tokenUrl: turnOrderTokenUrl(target.playerId),
      damage: target.amount,
    }
  })
  return {
    choices,
    allocation: { total, remaining },
    targetIds,
    addEntry,
    removeEntry,
    confirmEntry: confirm,
  }
})

function allocatePlayerDamage(target: PlayerTargetRef) {
  if (target.kind !== 'player') return
  submitEntry(playerAllocationModel.value?.addEntry(target.playerId))
}

function removePlayerDamage(target: PlayerTargetRef) {
  if (target.kind !== 'player') return
  submitEntry(playerAllocationModel.value?.removeEntry(target.playerId))
}

function confirmPlayerAllocation() {
  submitEntry(playerAllocationModel.value?.confirmEntry)
}

function onDecisionKeydown(event: KeyboardEvent) {
  if (!isDecisionSpaceEvent(event)) return
  if (props.disabled || props.entries.length === 0) return
  if (isDecisionInputTarget(event)) return
  const root = rootEl.value
  if (!root || root.getClientRects().length === 0) return
  const openDialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]'))
    .filter(element => element.getClientRects().length > 0 && !root.contains(element) && !element.contains(root))
  if (openDialogs.length > 0) return

  const kind = answerKind.value
  const availableButtons = decisionAvailableButtons(root)
  if (availableButtons.length === 1) {
    event.preventDefault()
    if (event.repeat) return
    availableButtons[0]!.click()
    return
  }

  const clickAction = (action: string): void => {
    const button = decisionButtonByAction(root, action)
    if (!button) return
    event.preventDefault()
    if (event.repeat || button.disabled) return
    button.click()
  }

  if (kind === 'confirm_oracle_nemesis_damage_target') {
    clickAction('yes')
    return
  }
  if (kind === 'choose_optional') {
    clickAction('accept')
    return
  }
  if (kind === 'select_cards' || kind === 'select_collective_cards' || kind === 'select_prepped_spells') {
    if (!selectionModel.value) return
    event.preventDefault()
    if (!event.repeat) confirmSelection()
    return
  }
  if (kind === 'reorder_turn_order') {
    if (!reorderModel.value) return
    const matched = reorderModel.value.match(selectedOrder.value)
    if (!matched) return
    event.preventDefault()
    if (!event.repeat) submitEntry(matched)
    return
  }
  if (kind === 'choose_token_amount') {
    if (!tokenAmountModel.value) return
    event.preventDefault()
    if (!event.repeat) confirmTokenAmount()
    return
  }
  if (kind === 'distribute_cards') {
    const confirmButton = root.querySelector<HTMLButtonElement>('.card-distribution-footer button.primary')
    if (!confirmButton) return
    event.preventDefault()
    if (event.repeat || confirmButton.disabled) return
    confirmButton.click()
    return
  }
  if (kind === 'allocate_divided_damage') {
    if (playerAllocationModel.value) {
      if (!playerAllocationModel.value.confirmEntry) return
      event.preventDefault()
      if (!event.repeat) confirmPlayerAllocation()
      return
    }
    clickAction('confirm')
  }
}

onMounted(() => document.addEventListener('keydown', onDecisionKeydown, true))
onBeforeUnmount(() => document.removeEventListener('keydown', onDecisionKeydown, true))
</script>

<template>
  <section
    v-if="entries.length"
    ref="rootEl"
    class="ob-decision panel online-shared-decision"
    :aria-label="bt('onlineBoard.decisionTitle')"
    :aria-disabled="disabled || undefined"
    data-online-decision
    data-battle-decision
    data-decision-shared
    data-decision-shared-variant="panel"
  >
    <div class="ob-section-label">{{ bt('onlineBoard.decisionTitle') }}</div>

    <template v-if="selectionModel">
      <p v-if="selectionModel.summary" class="online-shared-selection-summary">{{ selectionModel.summary }}</p>
      <div class="online-shared-card-selection">
        <CardSelectionPanel
          :key="`${decisionKey}:${selectionModel.kind}`"
          v-model:selected-keys="selectedCardKeys"
          :choices="orderedSelectionItems"
          :min="selectionModel.min"
          :max="selectionModel.max"
          :group-labels="true"
          :reorderable="selectionModel.reorderable"
          @reorder="reorderSelection"
          @confirm="confirmSelection"
          @skip="skipSelection"
        />
      </div>
    </template>

    <template v-else-if="reorderModel">
      <p class="decision-hint">{{ t('decision.reorderTurnOrder') }}</p>
      <TurnOrderTokenRow
        :items="reorderItems"
        :draggable-items="true"
        :aria-label="t('decision.revealedTurnOrder')"
        @reorder="reorderTurnOrder"
      />
      <div class="decision-footer turn-order-decision-footer online-shared-decision-footer">
        <div class="decision-footer-actions">
          <button class="btn" type="button" :disabled="disabled" @click="resetReorder">
            {{ t('common.reset') }}
          </button>
          <DecisionSharedActions
            variant="footer"
            :online="true"
            :items="reorderFooterItems"
            :disabled="disabled"
            @choose="chooseReorderFooter"
          />
        </div>
      </div>
    </template>

    <template v-else-if="turnOrderCardModel">
      <p class="decision-hint">{{ t('decision.chooseTurnOrder') }}</p>
      <TurnOrderTokenRow
        :items="turnOrderCardModel.items"
        :aria-label="t('decision.turnOrderDiscard')"
        @choose="chooseTurnOrderCard"
      />
    </template>

    <template v-else-if="distributionModel">
      <CardDistributionPanel
        :key="`${decisionKey}:distribute`"
        :cards="distributionModel.cards"
        :players="distributionModel.players"
        @confirm="confirmDistribution"
      />
    </template>

    <template v-else-if="tokenAmountModel">
      <div class="online-shared-token-amount">
        <TokenAmountChoicePanel
          :token-name="t('decision.pulse')"
          :token-image-url="pulseTokenImageUrl()"
          :min-amount="tokenAmountModel.min"
          :max-amount="tokenAmountModel.max"
          v-model="selectedTokenAmount"
          @confirm="confirmTokenAmount"
        />
      </div>
    </template>

    <template v-else-if="playerAllocationModel">
      <div class="online-shared-player-allocation">
        <PlayerDamageChoice
          :choices="playerAllocationModel.choices"
          :allocation="playerAllocationModel.allocation"
          @allocate="allocatePlayerDamage"
          @remove="removePlayerDamage"
          @confirm="confirmPlayerAllocation"
        />
      </div>
    </template>

    <DecisionSharedActions
      v-else
      :items="actionView.items"
      :online="true"
      :disabled="disabled"
      @choose="chooseActionItem"
    />
  </section>
</template>

<style scoped>
.online-shared-decision {
  min-width: 0;
}

.online-shared-selection-summary {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.online-shared-decision-footer {
  flex-wrap: wrap;
}

@media (pointer: coarse), (hover: none), (max-width: 760px) {
  .online-shared-decision :deep(.btn),
  .online-shared-decision :deep(.decision-card-choice),
  .online-shared-decision :deep(.turn-order-token-choice) {
    touch-action: manipulation;
  }

  .online-shared-decision :deep(.card-distribution-footer .btn.primary),
  .online-shared-decision :deep(.card-distribution-player-heading .btn) {
    min-height: 44px;
  }
}
</style>
