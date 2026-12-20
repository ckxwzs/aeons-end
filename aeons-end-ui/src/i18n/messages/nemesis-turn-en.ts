import type { Message, MessageParams as P } from './en'

export const nemesisTurnEn = {
  'log.nemesis.emptySupply': (p: P) => `${p.targetCardId} is empty — Devour does not begin`,
  'log.nemesis.devour': (p: P) => `Devoured ${p.count} ${p.targetCardId} card(s)`,
  'log.nemesis.drawPhase': 'Nemesis Main Phase complete — entering Draw Phase',
  'log.nemesis.waiting': (p: P) => `Waiting to resolve ${p.targetCardId}`,
  'log.nemesis.persistent': (p: P) => `Resolving Persistent for ${p.targetCardId}${p.count ? ` (${p.count} block(s))` : ''}`,
  'log.nemesis.placed': (p: P) => `${p.targetCardId} was placed this turn — its Power does not decrease`,
  'log.nemesis.countdown': (p: P) => `${p.targetCardId} loses 1 Power token (${p.count} remaining)`,
  'log.nemesis.depleted': (p: P) => `Power depleted for ${p.targetCardId}${p.count ? ` — resolving ${p.count} block(s)` : ''}`,
  'log.nemesis.empty': 'Nemesis deck is empty — unleash three times instead of drawing',
  'log.nemesis.reveal': (p: P) => `Nemesis card revealed: ${p.targetCardId}`,
  'log.nemesis.ability': (p: P) => `${p.ability} is available before ${p.targetCardId} resolves`,
  'log.nemesis.ignored': (p: P) => `${p.targetCardId} has no effect and will not enter play`,
  'log.nemesis.attack': (p: P) => `Drew Attack: ${p.targetCardId} — resolve immediately`,
  'log.nemesis.immediate': (p: P) => `Resolving ${p.count} immediate effect block(s)`,
  'log.nemesis.enter': (p: P) => `Drew ${p.type === 'minion' ? 'Minion' : 'Power'}: ${p.targetCardId} — placed in play`,
  'log.nemesis.complete': 'Nemesis turn complete',
  'log.nemesis.strike': 'Rageborne strikes at the end of the Nemesis turn',
  'log.nemesis.finality': 'The Timeless summons a Finality for every 3 Nemesis tokens',
  'log.nemesis.prophecy': 'Twice-Dead Prophet puts the top Prophecy into play',
} as const satisfies Record<string, Message>
