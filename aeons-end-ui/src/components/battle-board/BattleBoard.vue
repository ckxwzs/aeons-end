<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import {
  translateBoardText,
  type BoardActionEntry,
  type BoardAllocationTarget,
  type BoardMarketSetCard,
  type BoardBreach,
  type BoardChoice,
  type BoardNemesis,
  type BoardPlayer,
  type BoardSubBoardAllocation,
  type BoardView,
  type BoardZoomTarget,
  type BreachActionGroup,
  type HandActionGroup,
  type OnlineAction,
  type OnlineChoiceCard,
  type OnlineChoiceOption,
  type OnlinePowerTargetLike,
  type OnlineSubBoardToken,
  type OnlineSupplyPile,
} from './types'
import { displayAbilityName, displayCardName, displayLocalizedMageName, displayNemesisName } from '../../i18n/display'
import { useI18n, type MessageKey } from '../../i18n'
import BattleSeatBar from './BattleSeatBar.vue'
import BattleMarket from './BattleMarket.vue'
import BattleNemesis from './BattleNemesis.vue'
import BattlePlayerPanel from './BattlePlayerPanel.vue'
import BattleActionBar from './BattleActionBar.vue'
import BattleDecisionPanel from './BattleDecisionPanel.vue'
import BattlePreview from './BattlePreview.vue'
import { BATTLE_BOARD_ADAPTER_KEY, type BattleBoardAdapter } from '../../game/battle-board/adapter'
import '../../styles/online-board.css'

const props = defineProps<{
  adapter: BattleBoardAdapter
}>()

const { t, locale } = useI18n()
const providedAdapter = new Proxy({} as BattleBoardAdapter, {
  get(_target, key) {
    const adapter = props.adapter
    const value = Reflect.get(adapter, key)
    return typeof value === 'function' ? value.bind(adapter) : value
  },
  has(_target, key) { return key in props.adapter },
  ownKeys() { return Reflect.ownKeys(props.adapter) },
  getOwnPropertyDescriptor(_target, key) {
    const descriptor = Object.getOwnPropertyDescriptor(props.adapter, key)
    return descriptor ? { ...descriptor, configurable: true } : undefined
  },
})
provide(BATTLE_BOARD_ADAPTER_KEY, providedAdapter)
const isLocal = computed(() => props.adapter.mode === 'local')
const presentation = computed(() => props.adapter.presentation)

const PHASE_KEYS: Record<string, MessageKey> = {
  casting: 'online.phase.casting',
  main: 'online.phase.main',
  draw: 'online.phase.draw',
  nemesis_main: 'online.phase.nemesis_main',
  nemesis_draw: 'online.phase.nemesis_draw',
}

const view = computed<BoardView>(() => props.adapter.view)
const players = computed<BoardPlayer[]>(() => (Array.isArray(view.value.players) ? view.value.players : []))
const supply = computed<OnlineSupplyPile[]>(() => (Array.isArray(view.value.supply) ? view.value.supply : []))
const powerTargets = computed<OnlinePowerTargetLike[]>(() =>
  Array.isArray(view.value.powerTargets) ? view.value.powerTargets : [])
const nemesisPlayArea = computed(() => (Array.isArray(view.value.nemesis?.playArea) ? view.value.nemesis.playArea : []))
const subBoardTokens = computed<OnlineSubBoardToken[]>(() =>
  Array.isArray(view.value.nemesis?.subBoardTokens) ? view.value.nemesis.subBoardTokens : [])
const rawActions = computed(() => (Array.isArray(view.value.actions) ? view.value.actions : []))
const viewChoice = computed<BoardChoice | null>(() => {
  const record = asRecord(view.value.choice)
  return record ? record as unknown as BoardChoice : null
})

const selectedSeat = ref(props.adapter.seatIndex)
watch(() => props.adapter.seatIndex, (seat) => {
  if (Number.isInteger(seat) && seat >= 0 && seat < players.value.length) selectedSeat.value = seat
})
watch(() => players.value.length, (count) => {
  if (selectedSeat.value >= count) selectedSeat.value = Math.max(0, Math.min(props.adapter.seatIndex, count - 1))
})

const zoomTarget = ref<BoardZoomTarget | null>(null)
watch(() => props.adapter.seq, () => {
  zoomTarget.value = null
})

const selectedPlayer = computed<BoardPlayer | null>(() =>
  players.value[selectedSeat.value] ?? players.value[props.adapter.seatIndex] ?? null)
const selectedPresentation = computed(() =>
  presentation.value?.players?.[selectedSeat.value] ?? presentation.value?.players?.[props.adapter.seatIndex] ?? undefined)
const selectedControls = computed(() => presentation.value?.controls)

function selectSeat(seat: number) {
  selectedSeat.value = seat
  if (isLocal.value) props.adapter.selectSeat?.(seat)
}
const selectedIsSelf = computed(() => selectedSeat.value === props.adapter.seatIndex)
const selectedIsCurrentTurn = computed(() => selectedPlayer.value?.id === view.value.currentTurn)
const selfPlayer = computed<BoardPlayer | null>(() => players.value[props.adapter.seatIndex] ?? null)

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
  if (!cardId || cardId === 'unknown') return t('online.hiddenCard')
  try {
    const name = displayCardName(cardId, locale.value)
    return name || t('online.unknownCard')
  } catch {
    return t('online.unknownCard')
  }
}

function isHiddenCard(cardId: string | undefined): boolean {
  return !cardId || cardId === 'unknown'
}

function isHiddenPreppedChoice(item: unknown): boolean {
  const record = asRecord(item)
  if (!record) return false
  const inner = asRecord(record.choice)
  const target = inner && asNumber(inner.breachIndex) !== undefined ? inner : record
  const playerId = asString(target.playerId) ?? asString(record.playerId)
  const breachIndex = asNumber(target.breachIndex)
  const spellIndex = asNumber(target.spellIndex)
  if (!playerId || breachIndex === undefined || spellIndex === undefined) return false
  const player = players.value.find(candidate => candidate.id === playerId)
  const breach = (player?.breaches ?? []).find(candidate =>
    (typeof candidate.index === 'number' ? candidate.index : -1) === breachIndex)
  if (!breach) return false
  const visible = Array.isArray(breach.preppedSpells) ? breach.preppedSpells[spellIndex] : undefined
  return !visible || visible === 'unknown'
}

function mageName(mageType: string | undefined): string {
  return mageType ? displayLocalizedMageName(mageType, locale.value) : t('online.unknownPlayer')
}

const TOKEN_NAME_KEYS: Record<string, MessageKey> = {
  husk: 'online.token.husk',
  larva: 'online.token.husk',
  blight: 'online.token.blight',
  tainted: 'online.token.blight',
  position: 'online.token.position',
  wayward: 'online.token.position',
  nemesis: 'online.token.nemesis',
  terror: 'online.token.terror',
}

const MINION_TAG_KEYS: Record<string, MessageKey> = {
  hybrid: 'online.minionTag.hybrid',
  trogg: 'online.minionTag.trogg',
}

function tokenName(tokenId: string | undefined): string {
  if (!tokenId) return t('online.answer.subBoardTokenTarget')
  const key = TOKEN_NAME_KEYS[tokenId]
  return key ? t(key) : tokenId
}

function tokenRegionLabel(regionId: string | undefined): string {
  return regionId ? t('online.tokenRegion', { region: regionId }) : ''
}

function tokenLifeLabel(token: OnlineSubBoardToken): string | undefined {
  if (token.lifeTokens === undefined) return undefined
  if (token.maxLifeTokens !== undefined) {
    return t('online.tokenLifeMax', { life: token.lifeTokens, max: token.maxLifeTokens })
  }
  return t('online.tokenLife', { life: token.lifeTokens })
}

function minionTagLabel(tag: string): string {
  const key = MINION_TAG_KEYS[tag]
  if (key) return t('online.minionTag', { tag: t(key) })
  try {
    return t('online.minionTag', { tag: displayCardName(tag, locale.value) })
  } catch {
    return t('online.minionTag', { tag })
  }
}

const specificDeckLabel = computed(() => {
  const nemesis = view.value.nemesis
  const count = nemesis?.specificDeckCount
  if (typeof count !== 'number') return undefined
  if (nemesis?.type === 'horde_crone') return t('online.troggDeck', { count })
  if (nemesis?.type === 'blight_lord') return t('online.taintedJadeCount', { count })
  return t('online.specificDeckCount', { count })
})

const specificDiscardLabel = computed(() => {
  const nemesis = view.value.nemesis
  const count = nemesis?.specificDiscardCount
  if (typeof count !== 'number') return undefined
  if (nemesis?.type === 'horde_crone') return t('online.troggDiscard', { count })
  return t('online.specificDiscardCount', { count })
})

const nemesisName = computed(() => {
  const type = view.value.nemesis?.type
  if (!type) return t('online.unknownPlayer')
  try {
    return displayNemesisName(type)
  } catch {
    return t('online.unknownPlayer')
  }
})

function playerBySeatPlayerId(playerId: string | undefined): BoardPlayer | undefined {
  if (!playerId) return undefined
  return players.value.find((player) => player.id === playerId)
}

function playerNameById(playerId: string | undefined): string {
  const player = playerBySeatPlayerId(playerId)
  return player ? mageName(player.mageType) : t('online.unknownPlayer')
}

const currentTurnName = computed(() => {
  const turn = view.value.currentTurn
  if (turn === 'nemesis') return nemesisName.value
  const player = playerBySeatPlayerId(turn)
  return player ? mageName(player.mageType) : t('online.unknownPlayer')
})

const phaseLabel = computed(() => {
  const phase = asString(view.value.currentPhase)
  const key = phase ? PHASE_KEYS[phase] : undefined
  return key ? t(key) : t('online.phase.unknown')
})

function seatConnected(index: number): boolean {
  return Array.isArray(props.adapter.connected) && props.adapter.connected.includes(index)
}

function preppedSpells(player: BoardPlayer, breachIndex: number): string[] {
  const breach = Array.isArray(player.breaches) ? player.breaches[breachIndex] : undefined
  return Array.isArray(breach?.preppedSpells) ? breach.preppedSpells : []
}

function preppedSpellsByNumber(player: BoardPlayer, breachNumber: number | undefined): string[] {
  if (breachNumber === undefined) return []
  const breach = (player.breaches ?? []).find((item) => item.index === breachNumber)
  if (breach) return Array.isArray(breach.preppedSpells) ? breach.preppedSpells : []
  return preppedSpells(player, breachNumber - 1)
}

function extractCardId(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  const record = asRecord(value)
  if (!record) return undefined
  const direct = asString(record.cardId)
  if (direct) return direct
  if ('choice' in record) return extractCardId(record.choice)
  return undefined
}

function zoneLabel(zone: string | undefined): string | undefined {
  switch (zone) {
    case 'hand': return t('online.answer.zone.hand')
    case 'deck': return t('online.answer.zone.deck')
    case 'discard': return t('online.answer.zone.discard')
    case 'played_this_turn': return t('online.answer.zone.playedThisTurn')
    case 'swap_zone': return t('online.answer.zone.swapZone')
    case 'specific_deck': return t('online.answer.zone.specificDeck')
    case 'player_cards_in_play': return t('online.answer.zone.playerCardsInPlay')
    default: return undefined
  }
}

function choiceLabel(item: unknown): string {
  const record = asRecord(item)
  const cardName = isHiddenPreppedChoice(item) ? t('online.hiddenCard') : safeCardName(extractCardId(item))
  const ownerId = record ? asString(record.playerId) : undefined
  const cardRecord = record ? asRecord(record.choice) ?? record : null
  const breachIndex = cardRecord ? asNumber(cardRecord.breachIndex) : undefined
  const zone = cardRecord ? zoneLabel(asString(cardRecord.zone)) : undefined
  const cardIndex = cardRecord ? asNumber(cardRecord.index) : undefined
  if (breachIndex !== undefined) {
    return t('online.answer.ownerBreachCard', {
      player: ownerId ? playerNameById(ownerId) : t('online.unknownPlayer'),
      breach: breachIndex,
      card: cardName,
    })
  }
  if (zone && cardIndex !== undefined) {
    const zoned = t('online.answer.zoneCard', { zone, position: cardIndex + 1, card: cardName })
    return ownerId ? t('online.answer.ownerCard', { player: playerNameById(ownerId), card: zoned }) : zoned
  }
  if (ownerId) return t('online.answer.ownerCard', { player: playerNameById(ownerId), card: cardName })
  return cardName
}

function joinLabels(labels: string[]): string {
  return labels.join(locale.value === 'zh' ? '、' : ', ')
}

function breachChoiceLabel(choice: unknown, key: MessageKey): string {
  const record = asRecord(choice)
  if (!record) return t('online.answer.genericTarget')
  const breach = asNumber(record.breachIndex) ?? 1
  const ownerId = asString(record.playerId)
  return t(key, {
    player: ownerId ? playerNameById(ownerId) : t('online.unknownPlayer'),
    breach,
  })
}

function turnOrderActorLabel(cardId: string | undefined): string {
  if (!cardId) return t('online.unknownCard')
  if (cardId === 'nemesis') return nemesisName.value
  if (cardId === 'wild') return t('online.answer.wildTurnOrder')
  const player = playerBySeatPlayerId(cardId)
  if (player) return mageName(player.mageType)
  return safeCardName(cardId)
}

function choiceOptions(): OnlineChoiceOption[] {
  const choice = viewChoice.value
  return choice && Array.isArray(choice.options) ? choice.options : []
}

function choiceCards(): OnlineChoiceCard[] {
  const choice = viewChoice.value
  return choice && Array.isArray(choice.cards) ? choice.cards : []
}

const choiceTargets = computed<BoardAllocationTarget[]>(() => {
  const choice = viewChoice.value
  return choice && Array.isArray(choice.targets) ? choice.targets : []
})

const choiceTargetsById = computed<Record<string, BoardAllocationTarget>>(() => {
  const map: Record<string, BoardAllocationTarget> = {}
  for (const target of choiceTargets.value) {
    if (target && typeof target.id === 'string') map[target.id] = target
  }
  return map
})

function chooseOneOptionText(optionId: string | undefined): string | undefined {
  if (!optionId) return undefined
  const option = choiceOptions().find((candidate) => asRecord(candidate) && asString(candidate.id) === optionId)
  if (!option) return undefined
  const label = asString(option.label)
  const labelKey = asString(option.labelKey)
  if (labelKey) {
    const params = asRecord(option.labelParams)
    const regionId = asString(option.regionId)
    const translated = translateBoardText(
      locale.value,
      label ?? '',
      labelKey,
      (params as Record<string, string | number> | null) ?? (regionId ? { region: regionId } : undefined),
    )
    if (translated) return translated
  }
  return label || undefined
}

function promptFallback(kind: string): string {
  switch (kind) {
    case 'choose_one': return t('online.prompt.chooseOne')
    case 'allocate_divided_damage': return t('online.prompt.allocateDamage')
    case 'reorder_turn_order': return t('online.prompt.reorderTurnOrder')
    case 'distribute_cards': return t('online.prompt.distributeCards')
    default: return t('online.prompt.pending')
  }
}

const promptText = computed(() => {
  const choice = viewChoice.value
  if (!choice) return ''
  const kind = asString(choice.kind) ?? ''
  const promptParams = asRecord(choice.promptParams)
  const fallback = kind === 'select_cards' && choice.reorderable === true
    ? t('online.prompt.reorderCards')
    : promptFallback(kind)
  const prompt = translateBoardText(
    locale.value,
    fallback,
    asString(choice.promptKey),
    promptParams as Record<string, string | number> | undefined,
  )
  const total = asNumber(choice.total)
  const remaining = asNumber(choice.remaining)
  if (kind === 'allocate_divided_damage' && total !== undefined && remaining !== undefined) {
    const progress = t('online.prompt.damageProgress', { remaining, total })
    return prompt ? `${prompt} · ${progress}` : progress
  }
  return prompt
})

function targetLabel(target: unknown): string {
  const record = asRecord(target)
  if (!record) return t('online.answer.unknownTarget')
  if (record.kind === 'gravehold' || record.id === 'gravehold') return t('online.gravehold')
  if (record.kind === 'nemesis' || record.id === 'nemesis') return nemesisName.value
  if (typeof record.kind === 'string' && record.kind === 'minion') {
    const cardId = asString(record.cardId)
    const card = cardId ? safeCardName(cardId) : t('online.answer.minionTarget')
    const placedAt = asNumber(record.placedAt)
    return placedAt !== undefined
      ? t('online.answer.minionAt', { card, position: placedAt })
      : card
  }
  if (record.kind === 'sub_board_token') {
    const tokenId = asString(record.tokenId)
    const regionId = asString(record.regionId)
    if (tokenId && regionId) {
      return t('online.answer.subBoardTokenAt', { token: tokenName(tokenId), region: regionId })
    }
    if (tokenId) return tokenName(tokenId)
    return t('online.answer.subBoardTokenTarget')
  }
  const playerId = asString(record.playerId) ?? asString(record.id)
  const player = playerBySeatPlayerId(playerId)
  if (player) return mageName(player.mageType)
  const cardId = asString(record.cardId)
  if (cardId) return safeCardName(cardId)
  return t('online.answer.unknownTarget')
}

function targetById(targetId: string | undefined): string {
  if (!targetId) return t('online.answer.unknownTarget')
  if (targetId === 'gravehold') return t('online.gravehold')
  if (targetId === 'nemesis') return nemesisName.value
  const known = choiceTargetsById.value[targetId]
  if (known) {
    if (known.kind === 'nemesis') return nemesisName.value
    if (known.kind === 'gravehold') return t('online.gravehold')
    if (known.kind === 'player') {
      const player = playerBySeatPlayerId(known.playerId)
      return player ? mageName(player.mageType) : t('online.unknownPlayer')
    }
    if (known.kind === 'minion') {
      const card = known.cardId ? safeCardName(known.cardId) : t('online.answer.minionTarget')
      return known.placedAt !== undefined
        ? t('online.answer.minionAt', { card, position: known.placedAt })
        : card
    }
    if (known.kind === 'sub_board_token') {
      const token = tokenName(known.tokenId)
      return known.regionId
        ? t('online.answer.subBoardTokenAt', { token, region: known.regionId })
        : token
    }
  }
  const player = players.value.find((item) => item.id === targetId || `player:${item.id}` === targetId)
  if (player) return mageName(player.mageType)
  if (targetId.startsWith('minion:')) return t('online.answer.minionTarget')
  if (targetId.startsWith('sub-board:')) return t('online.answer.subBoardTokenTarget')
  const playAreaCard = nemesisPlayArea.value.find((card) => card.cardId === targetId)
  if (playAreaCard) return safeCardName(playAreaCard.cardId)
  return t('online.answer.unknownTarget')
}

function describeAnswer(answer: unknown, chooseOneOrdinal?: number): string {
  const record = asRecord(answer)
  if (!record) return t('online.answer.generic')
  const kind = asString(record.kind)
  switch (kind) {
    case 'choose_one': {
      const optionText = chooseOneOptionText(asString(record.optionId))
      if (optionText) return optionText
      return chooseOneOrdinal !== undefined
        ? t('online.answer.chooseOneOption', { index: chooseOneOrdinal })
        : t('online.answer.chooseOne')
    }
    case 'choose_optional':
      return record.accepted === true ? t('online.answer.accept') : t('online.answer.decline')
    case 'choose_token_amount':
      return t('online.answer.chooseAmount', { amount: asNumber(record.amount) ?? 0 })
    case 'select_cards':
    case 'select_collective_cards': {
      const choices = Array.isArray(record.choices) ? record.choices : []
      const order = kind === 'select_cards' && Array.isArray(record.order) ? record.order : []
      if (order.length > 0) {
        const orderLabels = joinLabels(order.map(choiceLabel))
        if (choices.length === 0) return t('online.answer.reorderCards', { order: orderLabels })
        return t('online.answer.selectAndReorderCards', {
          cards: joinLabels(choices.map(choiceLabel)),
          order: orderLabels,
        })
      }
      if (choices.length === 0) return t('online.answer.confirmNoCards')
      return t('online.answer.selectCards', { cards: joinLabels(choices.map(choiceLabel)) })
    }
    case 'distribute_cards': {
      const assignments = Array.isArray(record.assignments) ? record.assignments : []
      if (assignments.length === 0) return t('online.answer.generic')
      const cards = choiceCards()
      const details = assignments.map((assignment) => {
        const item = asRecord(assignment)
        const instanceId = item ? asString(item.instanceId) : undefined
        const playerId = item ? asString(item.playerId) : undefined
        const card = instanceId
          ? cards.find((candidate) => asRecord(candidate) && asString(candidate.instanceId) === instanceId)
          : undefined
        const cardName = safeCardName(card ? asString(card.cardId) : undefined)
        const recipient = playerId ? playerNameById(playerId) : t('online.unknownPlayer')
        return t('online.answer.distributeAssignment', { card: cardName, player: recipient })
      })
      return t('online.answer.distributeAssignments', { assignments: joinLabels(details) })
    }
    case 'reorder_turn_order': {
      const order = Array.isArray(record.order)
        ? record.order.map((entry) => asNumber(entry)).filter((entry): entry is number => entry !== undefined)
        : []
      if (order.length === 0) return t('online.answer.generic')
      const cards = choiceCards()
      const labels = order.map((entry) => {
        const card = cards.find((candidate) => asRecord(candidate) && asNumber(candidate.index) === entry)
        const cardId = card ? asString(card.cardId) : undefined
        return cardId ? turnOrderActorLabel(cardId) : String(entry + 1)
      })
      return t('online.answer.reorderTurnOrder', { order: labels.join(' → ') })
    }
    case 'select_breach':
      return breachChoiceLabel(record.choice, 'online.answer.selectBreach')
    case 'select_exhaust_breach':
      return breachChoiceLabel(record.choice, 'online.answer.exhaustBreach')
    case 'select_conjure_breach':
      if (!record.choice) return t('online.answer.skipConjure')
      return breachChoiceLabel(record.choice, 'online.answer.conjureBreach')
    case 'select_prepped_spell': {
      if (!record.choice) return t('online.answer.skipSpell')
      const choice = asRecord(record.choice)
      if (!choice) return t('online.answer.skipSpell')
      const breachIndex = asNumber(choice.breachIndex) ?? 1
      const partner = asNumber(choice.partnerBreachIndex)
      return t('online.answer.castSpell', {
        player: playerNameById(asString(choice.playerId)),
        card: isHiddenPreppedChoice(choice) ? t('online.hiddenCard') : safeCardName(asString(choice.cardId)),
        breach: partner !== undefined ? Math.min(breachIndex, partner) : breachIndex,
      })
    }
    case 'select_prepped_spells': {
      const choices = Array.isArray(record.choices) ? record.choices : []
      if (choices.length === 0) return t('online.answer.confirm')
      return t('online.answer.selectCards', { cards: joinLabels(choices.map(choiceLabel)) })
    }
    case 'select_life_target':
      return t('online.answer.lifeTarget', { target: targetLabel(record.target) })
    case 'select_player_target':
      return t('online.answer.playerTarget', { target: targetLabel(record.target) })
    case 'select_damage_target':
      return t('online.answer.damageTarget', { target: targetLabel(record.target) })
    case 'allocate_divided_damage': {
      const action = asString(record.action)
      if (action === 'confirm') return t('online.answer.confirmAllocation')
      const target = targetById(asString(record.targetId))
      if (action === 'add') return t('online.answer.addDamage', { target })
      if (action === 'remove') return t('online.answer.removeDamage', { target })
      return t('online.answer.generic')
    }
    case 'confirm_oracle_nemesis_damage_target':
      return record.accepted === true
        ? t('online.answer.confirmOracleAccept')
        : t('online.answer.confirmOracleDecline')
    case 'select_market_pile':
      return t('online.answer.selectCards', { cards: choiceLabel(record.choice) })
    case 'select_setup_devour_pile':
    case 'select_setup_exiled_pile':
    case 'select_setup_supply_replacement':
      return t('online.answer.selectCards', { cards: choiceLabel(record.choice) })
    case 'select_turn_order_card': {
      const choice = asRecord(record.choice)
      const cardId = choice ? asString(choice.cardId) : undefined
      const cardIndex = choice ? asNumber(choice.index) : undefined
      const actor = turnOrderActorLabel(cardId)
      if (cardIndex === undefined) return t('online.answer.selectCards', { cards: actor })
      return t('online.answer.turnOrderCard', { position: cardIndex + 1, card: actor })
    }
    case 'confirm_turn_order_reveal':
      return t('online.answer.confirmTurnOrderReveal')
    case 'confirm_nemesis_draw':
      return t('online.answer.confirmNemesisDraw')
    case 'confirm_nemesis_effect':
      return t('online.answer.confirmNemesisEffect')
    case 'confirm_revealed_card':
      return t('online.answer.confirmRevealedCard')
    case 'confirm_prepped_effect':
      return t('online.answer.confirmPreppedEffect')
    case 'confirm_player_card_effect':
      return t('online.answer.confirmPlayerCardEffect')
    case 'choose_turn_order_position':
      return record.position === 'bottom'
        ? t('online.answer.turnOrderBottom')
        : t('online.answer.turnOrderTop')
    case 'place_specific_deck_card': {
      const placement = record.placement === 'bottom' ? t('online.answer.bottom') : t('online.answer.top')
      return t('online.answer.placeCard', { card: safeCardName(asString(record.cardId)), placement })
    }
    default:
      return t('online.answer.generic')
  }
}

function actionLabel(action: OnlineAction, chooseOneOrdinal?: number): string {
  const args = Array.isArray(action.args) ? action.args : []
  switch (action.type) {
    case 'cast': {
      const player = playerBySeatPlayerId(asString(args[0]))
      const breachIndex = asNumber(args[1])
      const spellIndex = asNumber(args[2])
      const cardId = player && breachIndex !== undefined && spellIndex !== undefined
        ? preppedSpellsByNumber(player, breachIndex)[spellIndex]
        : undefined
      return t('online.action.cast', { card: safeCardName(cardId), breach: breachIndex ?? 1 })
    }
    case 'main':
      return t('online.action.main')
    case 'play':
      return t('online.action.play', { card: safeCardName(asString(args[1])) })
    case 'prep':
      return t('online.action.prep', {
        card: safeCardName(asString(args[1])),
        breach: asNumber(args[2]) ?? 1,
      })
    case 'buy': {
      const pileIndex = asNumber(args[1])
      const pile = pileIndex !== undefined ? supply.value[pileIndex] : undefined
      return t('online.action.buy', { card: safeCardName(pile?.cardId) })
    }
    case 'buySpecific': {
      const cardId = asString(view.value.specificPurchase)
      return cardId
        ? t('online.action.buySpecific', { card: safeCardName(cardId) })
        : t('online.action.buySpecificFallback')
    }
    case 'charge':
      return t('online.action.charge', { amount: asNumber(args[1]) ?? 1 })
    case 'focus':
      return t('online.action.focus', { breach: asNumber(args[1]) ?? 1 })
    case 'open':
      return t('online.action.open', { breach: asNumber(args[1]) ?? 1 })
    case 'preppedCard': {
      const choice = asRecord(args[1])
      const cardId = choice ? asString(choice.cardId) : undefined
      return cardId && !isHiddenCard(cardId)
        ? t('online.action.preppedCard', { card: safeCardName(cardId) })
        : t('online.action.preppedCardFallback')
    }
    case 'preppedSpell': {
      const player = playerBySeatPlayerId(asString(args[0]))
      const breachIndex = asNumber(args[1])
      const spellIndex = asNumber(args[2])
      const breach = breachIndex ?? 1
      const cardId = player && breachIndex !== undefined && spellIndex !== undefined
        ? preppedSpellsByNumber(player, breachIndex)[spellIndex]
        : undefined
      return cardId && !isHiddenCard(cardId)
        ? t('online.action.preppedSpell', { card: safeCardName(cardId), breach })
        : t('online.action.preppedSpellFallback', { breach })
    }
    case 'inPlay': {
      const cardIndex = asNumber(args[1])
      return cardIndex !== undefined
        ? t('online.action.inPlay', { position: cardIndex + 1 })
        : t('online.action.inPlayFallback')
    }
    case 'discardPower': {
      const instanceId = asString(args[1])
      const target = powerTargets.value.find((entry) => entry.instanceId === instanceId)
      return target
        ? t('online.action.discardPower', {
            card: safeCardName(target.cardId),
            position: target.position,
          })
        : t('online.action.discardPowerFallback')
    }
    case 'endTurn':
      return t('online.action.endTurn')
    case 'ability': {
      const player = playerBySeatPlayerId(asString(args[0]))
      const ability = player ? displayAbilityName(player.mageType, locale.value) : undefined
      return ability
        ? t('online.action.ability', { ability })
        : t('online.action.abilityFallback')
    }
    case 'developSupply':
      return t('online.action.developSupply', { card: safeCardName(asString(args[2])) })
    case 'developZone':
      return t('online.action.developZone', { card: safeCardName(asString(args[2])) })
    case 'recall':
      return t('online.action.recall', { card: safeCardName(asString(args[2])) })
    case 'firethorn':
      return t('online.action.firethorn', { card: safeCardName(asString(args[1])) })
    case 'placeToken':
      return t('online.action.placeToken', {
        token: tokenName(asString(args[1])),
        region: tokenRegionLabel(asString(args[2])) || asString(args[2]) || '',
      })
    case 'decide':
      return t('online.action.decide', { detail: describeAnswer(args[1], chooseOneOrdinal) })
    default:
      return t('online.action.generic')
  }
}

const actionEntries = computed<BoardActionEntry[]>(() => {
  const normalizedActions = rawActions.value.map((action) => {
    const normalized: OnlineAction = {
      type: typeof action?.type === 'string' ? action.type : '',
      args: Array.isArray(action?.args) ? action.args : [],
    }
    const answer = normalized.type === 'decide' ? asRecord(normalized.args[1]) : null
    return { action, normalized, answer, answerKind: answer ? asString(answer.kind) : undefined }
  })
  const chooseOneCount = normalizedActions.filter((entry) => entry.answerKind === 'choose_one').length
  let chooseOneSeen = 0
  return normalizedActions.map(({ normalized, answer, answerKind }, index) => {
    let produceOrdinal: number | undefined
    if (answerKind === 'choose_one') {
      chooseOneSeen += 1
      if (chooseOneCount > 1) produceOrdinal = chooseOneSeen
    }
    const entry: BoardActionEntry = {
      key: `${index}-${normalized.type}`,
      action: normalized,
      type: normalized.type,
      label: actionLabel(normalized, produceOrdinal),
      answerKind,
    }
    if (answer) entry.answer = answer
    return entry
  })
})

const decideEntries = computed(() => actionEntries.value.filter((entry) => entry.type === 'decide'))

const buyEntriesByPile = computed<Record<number, BoardActionEntry>>(() => {
  const map: Record<number, BoardActionEntry> = {}
  for (const entry of actionEntries.value) {
    if (entry.type !== 'buy') continue
    const pileIndex = asNumber(entry.action.args[1])
    if (pileIndex !== undefined) map[pileIndex] = entry
  }
  return map
})

const MARKET_DECISION_KINDS = new Set([
  'select_market_pile',
  'select_setup_devour_pile',
  'select_setup_exiled_pile',
  'select_setup_supply_replacement',
])

const marketDecideByPile = computed<Record<number, BoardActionEntry>>(() => {
  const map: Record<number, BoardActionEntry> = {}
  for (const entry of decideEntries.value) {
    if (!entry.answerKind || !MARKET_DECISION_KINDS.has(entry.answerKind)) continue
    const choice = asRecord(entry.answer?.choice)
    const pileIndex = choice ? asNumber(choice.pileIndex) : undefined
    if (pileIndex !== undefined) map[pileIndex] = entry
  }
  return map
})

const buySpecificEntry = computed(() => actionEntries.value.find((entry) => entry.type === 'buySpecific'))

const developSupplyEntries = computed<Record<number, BoardActionEntry>>(() => {
  const map: Record<number, BoardActionEntry> = {}
  for (const entry of actionEntries.value) {
    if (entry.type !== 'developSupply') continue
    const pileIndex = asNumber(entry.action.args[1])
    if (pileIndex !== undefined) map[pileIndex] = entry
  }
  return map
})

function activateMarketSetCard(card: BoardMarketSetCard) {
  if (props.adapter.disabled) return
  const entry: BoardActionEntry = {
    key: `set-card-${card.ownerId}-${card.cardIndex}`,
    action: { type: 'inPlay', args: [card.ownerId, card.cardIndex] },
    type: 'inPlay',
    label: 'Activate',
  }
  void props.adapter.submit(entry.action)
}

const subBoardRegionEntries = computed<Record<string, BoardActionEntry>>(() => {
  const map: Record<string, BoardActionEntry> = {}
  const options = choiceOptions()
  for (const entry of decideEntries.value) {
    if (entry.answerKind !== 'choose_one') continue
    const optionId = asString(entry.answer?.optionId)
    if (!optionId) continue
    const option = options.find((candidate) => asString(candidate.id) === optionId)
    const regionId = option ? asString(option.regionId) : undefined
    if (regionId) map[regionId] = entry
  }
  for (const entry of actionEntries.value) {
    if (entry.type !== 'placeToken') continue
    const regionId = asString(entry.action.args[2])
    if (regionId) map[regionId] = entry
  }
  return map
})

const subBoardTokenEntries = computed<Record<string, BoardActionEntry[]>>(() => {
  const map: Record<string, BoardActionEntry[]> = {}
  for (const entry of decideEntries.value) {
    if (entry.answerKind !== 'select_damage_target' && entry.answerKind !== 'select_life_target') continue
    const target = asRecord(entry.answer?.target)
    if (!target || target.kind !== 'sub_board_token') continue
    const tokenId = asString(target.tokenId)
    const regionId = asString(target.regionId)
    if (!tokenId || !regionId) continue
    const key = `${tokenId}@${regionId}`
    map[key] = [...(map[key] ?? []), entry]
  }
  return map
})

const allocationEntriesByTarget = computed<Record<string, { add?: BoardActionEntry; remove?: BoardActionEntry }>>(() => {
  const map: Record<string, { add?: BoardActionEntry; remove?: BoardActionEntry }> = {}
  for (const entry of decideEntries.value) {
    if (entry.answerKind !== 'allocate_divided_damage') continue
    const action = asString(entry.answer?.action)
    const targetId = asString(entry.answer?.targetId)
    if (!targetId || (action !== 'add' && action !== 'remove')) continue
    const slot = map[targetId] ?? {}
    slot[action] = entry
    map[targetId] = slot
  }
  return map
})

function allocationForTarget(target: BoardAllocationTarget): BoardSubBoardAllocation {
  const entries = allocationEntriesByTarget.value[target.id] ?? {}
  return { add: entries.add, remove: entries.remove, amount: target.amount ?? 0 }
}

const subBoardAllocations = computed<Record<string, BoardSubBoardAllocation>>(() => {
  const map: Record<string, BoardSubBoardAllocation> = {}
  for (const target of choiceTargets.value) {
    if (target.kind !== 'sub_board_token' || !target.tokenId || !target.regionId) continue
    map[`${target.tokenId}@${target.regionId}`] = allocationForTarget(target)
  }
  return map
})

const minionAllocations = computed<Record<number, BoardSubBoardAllocation>>(() => {
  const map: Record<number, BoardSubBoardAllocation> = {}
  for (const target of choiceTargets.value) {
    if (target.kind !== 'minion' || target.placedAt === undefined) continue
    map[target.placedAt] = allocationForTarget(target)
  }
  return map
})

const nemesisAllocation = computed<BoardSubBoardAllocation | undefined>(() => {
  const target = choiceTargets.value.find((item) => item.kind === 'nemesis')
  return target ? allocationForTarget(target) : undefined
})

const graveholdAllocation = computed<BoardSubBoardAllocation | undefined>(() => {
  const target = choiceTargets.value.find((item) => item.kind === 'gravehold')
  return target ? allocationForTarget(target) : undefined
})

const minionDecideByPosition = computed<Record<number, BoardActionEntry[]>>(() => {
  const map: Record<number, BoardActionEntry[]> = {}
  const add = (position: number | undefined, entry: BoardActionEntry) => {
    if (position === undefined) return
    map[position] = [...(map[position] ?? []), entry]
  }
  for (const entry of decideEntries.value) {
    if (entry.answerKind === 'select_damage_target' || entry.answerKind === 'select_life_target') {
      const target = asRecord(entry.answer?.target)
      if (target && target.kind === 'minion') add(asNumber(target.placedAt), entry)
    } else if (entry.answerKind === 'allocate_divided_damage') {
      const targetId = asString(entry.answer?.targetId)
      const match = targetId ? /^minion:(\d+)$/.exec(targetId) : null
      if (match) add(Number(match[1]), entry)
    }
  }
  return map
})

const nemesisDecideEntries = computed(() => decideEntries.value.filter((entry) => {
  if (entry.answerKind === 'select_damage_target' || entry.answerKind === 'select_life_target') {
    const target = asRecord(entry.answer?.target)
    return target?.kind === 'nemesis' || target?.id === 'nemesis'
  }
  if (entry.answerKind === 'allocate_divided_damage') {
    return asString(entry.answer?.targetId) === 'nemesis'
  }
  return false
}))

const graveholdDecideEntries = computed(() => decideEntries.value.filter((entry) => {
  if (entry.answerKind === 'select_damage_target' || entry.answerKind === 'select_life_target') {
    const target = asRecord(entry.answer?.target)
    return target?.kind === 'gravehold' || target?.id === 'gravehold'
  }
  if (entry.answerKind === 'allocate_divided_damage') {
    return asString(entry.answer?.targetId) === 'gravehold'
  }
  return false
}))

const powerDiscardByPosition = computed<Record<number, BoardActionEntry>>(() => {
  const map: Record<number, BoardActionEntry> = {}
  for (const entry of actionEntries.value) {
    if (entry.type !== 'discardPower') continue
    const instanceId = asString(entry.action.args[1])
    const target = powerTargets.value.find((candidate) => candidate.instanceId === instanceId)
    if (target) map[target.position] = entry
  }
  return map
})

const mappedDiscardPowerKeys = computed(() => new Set(
  Object.values(powerDiscardByPosition.value).map((entry) => entry.key),
))

const preppedActionEntries = computed(() => {
  const map: Record<string, BoardActionEntry[]> = {}
  for (const entry of actionEntries.value) {
    if (entry.type !== 'cast' && entry.type !== 'preppedSpell') continue
    const breachIndex = asNumber(entry.action.args[1])
    const spellIndex = asNumber(entry.action.args[2])
    if (breachIndex === undefined || spellIndex === undefined) continue
    const key = `${breachIndex}:${spellIndex}`
    map[key] = [...(map[key] ?? []), entry]
  }
  return map
})

const breachActionEntries = computed<Record<number, BreachActionGroup>>(() => {
  const map: Record<number, BreachActionGroup> = {}
  for (const entry of actionEntries.value) {
    if (entry.type !== 'focus' && entry.type !== 'open') continue
    const breachIndex = asNumber(entry.action.args[1])
    if (breachIndex === undefined) continue
    map[breachIndex] = { ...(map[breachIndex] ?? {}), [entry.type]: entry }
  }
  return map
})

const handActionEntries = computed<Record<number, HandActionGroup>>(() => {
  const map: Record<number, HandActionGroup> = {}
  const ensure = (index: number): HandActionGroup => {
    if (!map[index]) map[index] = { play: [], prep: [] }
    return map[index]!
  }
  for (const entry of actionEntries.value) {
    if (entry.type === 'play') {
      const handIndex = asNumber(entry.action.args[2])
      if (handIndex !== undefined) ensure(handIndex).play.push(entry)
    } else if (entry.type === 'prep') {
      const handIndex = asNumber(entry.action.args[3])
      if (handIndex !== undefined) ensure(handIndex).prep.push(entry)
    }
  }
  return map
})

const inPlayActionEntries = computed<Record<number, BoardActionEntry>>(() => {
  const map: Record<number, BoardActionEntry> = {}
  for (const entry of actionEntries.value) {
    if (entry.type !== 'inPlay') continue
    const cardIndex = asNumber(entry.action.args[1])
    if (cardIndex !== undefined) map[cardIndex] = entry
  }
  return map
})

const mappedInPlayKeys = computed(() => {
  const inPlay = selfPlayer.value?.inPlay ?? []
  const keys = new Set<string>()
  for (const [index, entry] of Object.entries(inPlayActionEntries.value)) {
    if (Number(index) < inPlay.length) keys.add(entry.key)
  }
  return keys
})

const BAR_ORDER: Record<string, number> = {
  main: 0,
  charge: 1,
  ability: 2,
  preppedCard: 3,
  inPlay: 4,
  discardPower: 5,
  buySpecific: 6,
  developSupply: 7,
  developZone: 7,
  recall: 7,
  firethorn: 7,
  placeToken: 7,
  endTurn: 9,
}

const actionBarEntries = computed(() => actionEntries.value
  .filter((entry) => {
    if (entry.type === 'decide') return false
    if (entry.type === 'buy' || entry.type === 'play' || entry.type === 'prep' ||
      entry.type === 'cast' || entry.type === 'preppedSpell' ||
      entry.type === 'focus' || entry.type === 'open') return false
    if (entry.type === 'discardPower' && mappedDiscardPowerKeys.value.has(entry.key)) return false
    if (entry.type === 'inPlay' && mappedInPlayKeys.value.has(entry.key)) return false
    if (entry.type === 'buySpecific' && buySpecificEntry.value) return false
    return true
  })
  .sort((left, right) => (BAR_ORDER[left.type] ?? 20) - (BAR_ORDER[right.type] ?? 20)))

function submitAction(entry: BoardActionEntry | undefined) {
  if (props.adapter.disabled) return
  if (!entry || typeof entry.action.type !== 'string' || !Array.isArray(entry.action.args)) return
  void props.adapter.submit({ type: entry.action.type, args: entry.action.args })
}

function openZoom(target: BoardZoomTarget) {
  zoomTarget.value = target
}
</script>

<template>
  <div class="battle-board-root" :class="isLocal ? 'battle-board-local' : 'online-board-shell'">
    <section
      :class="isLocal ? 'battle-board-surface' : 'online-board'"
      :data-online-board="isLocal ? undefined : ''"
      data-battle-board
      :data-battle-mode="adapter.mode"
      :data-battle-seq="adapter.seq"
      :data-battle-seat="adapter.seatIndex"
      :data-seq="isLocal ? undefined : adapter.seq"
      :aria-label="t('online.boardTitle')"
    >
      <header v-if="!isLocal" class="ob-header">
        <div class="ob-heading">
          <p class="ob-eyebrow">{{ t('online.boardTitle') }}</p>
          <h3>{{ t('online.currentTurn') }}: {{ currentTurnName }} · {{ phaseLabel }}</h3>
        </div>
        <dl class="ob-summary">
          <div class="ob-summary__item">
            <dt>{{ t('online.gravehold') }}</dt>
            <dd :data-online-gravehold="isLocal ? undefined : ''">{{ view.graveholdHp }}</dd>
          </div>
          <div class="ob-summary__item">
            <dt>{{ t('online.syncSeq') }}</dt>
            <dd :data-online-seq="isLocal ? undefined : ''">{{ adapter.seq }}</dd>
          </div>
        </dl>
      </header>

      <BattleSeatBar
        v-if="!isLocal"
        :players="players"
        :seat-index="adapter.seatIndex"
        :selected-seat="selectedSeat"
        :connected="adapter.connected"
        :current-turn="view.currentTurn"
        @select="selectSeat"
      />

      <p v-if="!isLocal && view.gameOver" class="ob-game-over" role="status">
        {{ t(view.winner === 'players' ? 'gameover.victory' : view.winner === 'nemesis' ? 'gameover.defeat' : 'online.gameOver') }}
      </p>

      <p v-if="!isLocal && promptText" class="ob-prompt" data-online-prompt role="status">
        {{ promptText }}
      </p>

      <BattleDecisionPanel
        v-if="!isLocal"
        :entries="decideEntries"
        :disabled="adapter.disabled"
        @act="submitAction"
      />

      <div :class="isLocal ? 'top-section' : 'ob-top'">
        <BattleNemesis
          :nemesis="view.nemesis"
          :gravehold-hp="view.graveholdHp"
          :gravehold-max-hp="view.graveholdMaxHp"
          :disabled="adapter.disabled"
          :power-discard-by-position="powerDiscardByPosition"
          :minion-decide-by-position="minionDecideByPosition"
          :nemesis-decide-entries="nemesisDecideEntries"
          :gravehold-decide-entries="graveholdDecideEntries"
          :sub-board-tokens="subBoardTokens"
          :sub-board-region-entries="subBoardRegionEntries"
          :sub-board-token-entries="subBoardTokenEntries"
          :sub-board-allocations="subBoardAllocations"
          :minion-allocations="minionAllocations"
          :nemesis-allocation="nemesisAllocation"
          :gravehold-allocation="graveholdAllocation"
          :specific-purchase="view.specificPurchase"
          :buy-specific-entry="buySpecificEntry"
          @act="submitAction"
          @zoom="openZoom"
        />
        <BattleMarket
          :supply="supply"
          :buy-entries="buyEntriesByPile"
          :decide-entries="marketDecideByPile"
          :develop-entries="developSupplyEntries"
          :market="presentation?.market"
          :disabled="adapter.disabled"
          :online="!isLocal"
          @act="submitAction"
          @zoom="openZoom"
          @set-card="activateMarketSetCard"
        />
      </div>

      <BattlePlayerPanel
        v-if="selectedPlayer"
        :player="selectedPlayer"
        :seat-index="selectedSeat"
        :is-self="selectedIsSelf"
        :is-current-turn="selectedIsCurrentTurn"
        :connected="seatConnected(selectedSeat)"
        :disabled="adapter.disabled || !selectedIsSelf"
        :prepped-entries="preppedActionEntries"
        :breach-action-map="breachActionEntries"
        :hand-entries="handActionEntries"
        :in-play-entries="inPlayActionEntries"
        :presentation="selectedPresentation"
        :controls="selectedControls"
        :mode="isLocal ? 'local' : 'online'"
        @act="submitAction"
        @zoom="openZoom"
      />

      <BattleActionBar
        v-if="!isLocal"
        :current-turn-name="currentTurnName"
        :phase-label="phaseLabel"
        :entries="actionBarEntries"
        :disabled="adapter.disabled"
        @act="submitAction"
      />
    </section>
    <BattlePreview :target="zoomTarget" @close="zoomTarget = null" />
  </div>
</template>
