import type { MessageParams } from './en'

export const partyEn = {
  'party.playerCount': 'Player count',
  'party.playerCountOption': (p: MessageParams) => `${p.count} Player${Number(p.count) === 1 ? '' : 's'}`,
  'party.hotseat': 'Pass and play',
  'party.kicker': (p: MessageParams) => `PREPARE FOR THE BREACH · ${p.count} PLAYER${Number(p.count) === 1 ? '' : 'S'}`,
  'party.intro': (p: MessageParams) => {
    const count = Number(p.count)
    const mages = count === 1 ? 'one Mage' : count === 2 ? 'two Mages' : `${count} Mages`
    return `Choose ${mages}, a Nemesis and nine market cards.`
  },
} as const
