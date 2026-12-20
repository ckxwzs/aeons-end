<script setup lang="ts">
import { computed } from 'vue'
import { displayLocalizedMageName } from '../../i18n/display'
import { useI18n } from '../../i18n'
import { mageImageUrls } from '../../mage-images'
import { useBoardText, type BoardPlayer } from './types'

const props = defineProps<{
  players: BoardPlayer[]
  seatIndex: number
  selectedSeat: number
  connected: number[]
  currentTurn: string
}>()

const emit = defineEmits<{ (event: 'select', seat: number): void }>()
const { t, locale } = useI18n()
const bt = useBoardText()

function mageName(mageType: string): string {
  try {
    return displayLocalizedMageName(mageType, locale.value)
  } catch {
    return t('online.unknownPlayer')
  }
}

function seatConnected(index: number): boolean {
  return props.connected.includes(index)
}

const seats = computed(() => props.players.map((player, index) => ({
  player,
  index,
  name: mageName(player.mageType),
  avatar: mageImageUrls(player.mageType)?.front,
})))
</script>

<template>
  <div class="ob-seats" role="group" :aria-label="bt('onlineBoard.teammates')" data-online-seat-bar>
    <button
      v-for="seat in seats"
      :key="`${seat.player.id}-${seat.index}`"
      type="button"
      class="ob-seat"
      :class="{
        'is-self': seat.index === seatIndex,
        'is-selected': seat.index === selectedSeat,
        'is-current': currentTurn === seat.player.id,
      }"
      :data-online-seat="seat.index"
      :aria-pressed="seat.index === selectedSeat"
      :aria-label="bt('onlineBoard.seatButton', { seat: seat.index + 1, name: seat.name })"
      @click="emit('select', seat.index)"
    >
      <span class="ob-seat__portrait">
        <img v-if="seat.avatar" :src="seat.avatar" alt="" draggable="false" />
        <span v-else aria-hidden="true">{{ seat.name.slice(0, 1) }}</span>
      </span>
      <span class="ob-seat__body">
        <span class="ob-seat__name">
          {{ seat.name }}
          <span v-if="seat.index === seatIndex" class="ob-seat__tag">{{ t('online.you') }}</span>
          <span v-if="currentTurn === seat.player.id" class="ob-seat__tag ob-seat__tag--turn">
            {{ bt('onlineBoard.currentTurnTag') }}
          </span>
        </span>
        <span class="ob-seat__stats">
          <span class="ob-seat__hp">{{ t('online.life') }} {{ seat.player.hp }}</span>
          <span class="ob-seat__charge">{{ t('online.charge') }} {{ seat.player.charges }}</span>
          <span class="ob-seat__aether">{{ t('online.aether') }} {{ seat.player.aether }}</span>
        </span>
        <span class="ob-seat__state" :class="{ 'is-online': seatConnected(seat.index) }">
          {{ seatConnected(seat.index) ? t('online.connected') : t('online.disconnected') }}
        </span>
      </span>
    </button>
  </div>
</template>
