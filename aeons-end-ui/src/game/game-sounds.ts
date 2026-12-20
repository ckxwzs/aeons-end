import type { LogMessageKey } from '../i18n/messages/logs-en'
import type { LogEntry } from './useGame'
import { playSound, type Sound } from './useAudio'

const sounds: Partial<Record<LogMessageKey, Sound>> = {
  'log.turn.player': 'player',
  'log.turn.nemesis': 'nemesis',
  'log.action.buyCard': 'buy',
  'log.action.gainCharge': 'charge',
  'log.action.focusBreach': 'focus',
  'log.action.focusBreachOpened': 'open',
  'log.action.openBreach': 'open',
  'log.effect.damage': 'damage',
  'log.effect.minion': 'damage',
  'log.effect.exhausted': 'damage',
  'log.effect.defeated': 'defeated',
  'log.effect.heal': 'heal',
  'log.effect.charge': 'charge',
  'log.cards.play': 'play',
  'log.cards.prep': 'play',
  'log.cards.cast': 'cast',
  'log.cards.castKeep': 'cast',
  'log.cards.castAlly': 'cast',
  'log.cards.castAllyKeep': 'cast',
  'log.cards.draw': 'draw',
  'log.cards.aether': 'aether',
  'log.cards.aetherToken': 'aether',
  'log.cards.conditionalAether': 'aether',
  'log.cards.discard': 'discard',
  'log.cards.playerDiscard': 'discard',
  'log.cards.discardPrep': 'discard',
  'log.cards.collective': 'discard',
  'log.cards.collectivePrepped': 'discard',
  'log.cards.destroy': 'destroy',
  'log.cards.destroyTop': 'destroy',
  'log.cards.destroyInPlay': 'destroy',
  'log.cards.destroySupply': 'destroy',
  'log.cards.destroyFromDeck': 'destroy',
  'log.cards.destroySpecific': 'destroy',
  'log.cards.devoured': 'buy',
  'log.cards.exiled': 'buy',
  'log.cards.firethorn': 'buy',
  'log.nemesis.reveal': 'reveal',
  'log.nemesis.depleted': 'power',
  'log.nemesisEffect.resolveStrike': 'strike',
}

/** Consume new entries, never rendered text: changing language must not replay history. */
export function playEntrySounds(entry: LogEntry) {
  const played = new Set<Sound>()
  for (const part of entry.parts ?? [entry]) {
    const sound = sounds[part.messageKey as LogMessageKey]
    if (!sound || played.has(sound) || part.params?.amount === 0) continue
    if ((sound === 'draw' || sound === 'destroy') && part.params?.count === 0) continue
    played.add(sound)
    playSound(sound)
  }
}
