import { ALL_MARKET_CARDS, MAGES, NEMESES, MARKET_EXPANSION_SETS } from '@engine/data'
import type { MessageKey } from '../i18n'
import {
  HIDDEN_SEASON_IDS,
  VISIBLE_PREFERRED_CROOKED_MASK_ID,
  isHiddenMage,
  isHiddenMarketSet,
  isHiddenNemesis,
} from './content-visibility'

export interface OnlineBoxDef {
  id: string
  season: string
  labelKey: MessageKey
  mages: string[]
  nemeses: string[]
  marketSets: string[]
}

export interface OnlineSeasonDef {
  id: string
  labelKey: MessageKey
  boxes: OnlineBoxDef[]
}

const PREFERRED_CROOKED_MASK_ID = VISIBLE_PREFERRED_CROOKED_MASK_ID

interface RawBoxDef {
  id: string
  season: string
  labelKey: MessageKey
  mages: string[]
  nemeses: string[]
  marketSets: string[]
}

const RAW_SEASONS: Array<{ id: string; labelKey: MessageKey; boxes: RawBoxDef[] }> = [
  {
    id: '1',
    labelKey: 'online.season.1',
    boxes: [
      {
        id: 'aeons_end',
        season: '1',
        labelKey: 'online.box.aeons_end',
        mages: ['jian', 'brama', 'xaxos', 'adelheim', 'kadir', 'lash', 'mist', 'phaedraxa'],
        nemeses: ['rageborne', 'prince_of_gluttons', 'carapace_queen', PREFERRED_CROOKED_MASK_ID],
        marketSets: ['wave1'],
      },
      {
        id: 'the_depths',
        season: '1',
        labelKey: 'online.box.the_depths',
        mages: ['nym', 'reeve', 'zhana'],
        nemeses: ['horde_crone'],
        marketSets: ['wave1_depths'],
      },
      {
        id: 'the_nameless',
        season: '1',
        labelKey: 'online.box.the_nameless',
        mages: ['malastar'],
        nemeses: ['blight_lord', 'wayward_one'],
        marketSets: ['wave1_nameless'],
      },
    ],
  },
  {
    id: '9',
    labelKey: 'online.season.9',
    boxes: [
      {
        id: 'beyond_the_breach',
        season: '9',
        labelKey: 'online.box.beyond_the_breach',
        mages: ['nook', 'indira', 'dezmodia', 'remnant', 'stake', 'wolf'],
        nemeses: ['crooked_mask', 'oracle_of_filth', 'twice_dead_prophet', 'the_terror_in_brass'],
        marketSets: ['wave9'],
      },
      {
        id: 'the_surface',
        season: '9',
        labelKey: 'online.box.the_surface',
        mages: ['inco', 'qu'],
        nemeses: ['the_timeless'],
        marketSets: [],
      },
      {
        id: 'the_returned',
        season: '9',
        labelKey: 'online.box.the_returned',
        mages: ['tressa', 'yan_magda'],
        nemeses: [],
        marketSets: [],
      },
    ],
  },
]

function playableBox(box: RawBoxDef): OnlineBoxDef | null {
  const mages = box.mages.filter(mage => Object.prototype.hasOwnProperty.call(MAGES, mage) && !isHiddenMage(mage))
  const nemeses = box.nemeses.filter(nemesis => Object.prototype.hasOwnProperty.call(NEMESES, nemesis) && !isHiddenNemesis(nemesis))
  const marketSets = box.marketSets.filter(set => MARKET_EXPANSION_SETS.includes(set) && !isHiddenMarketSet(set))
  if (mages.length === 0 && nemeses.length === 0 && marketSets.length === 0) return null
  return { id: box.id, season: box.season, labelKey: box.labelKey, mages, nemeses, marketSets }
}

export const ONLINE_SEASONS: OnlineSeasonDef[] = RAW_SEASONS
  .filter(season => !(HIDDEN_SEASON_IDS as readonly string[]).includes(season.id))
  .map(season => ({
  id: season.id,
  labelKey: season.labelKey,
  boxes: season.boxes
    .map(playableBox)
    .filter((box): box is OnlineBoxDef => box !== null),
  })).filter(season => season.boxes.length > 0)

export const ONLINE_BOXES: OnlineBoxDef[] = ONLINE_SEASONS.flatMap(season => season.boxes)
export const ALL_ONLINE_BOX_IDS: string[] = ONLINE_BOXES.map(box => box.id)

export interface OnlineEnabledContent {
  mages: string[]
  nemeses: string[]
  marketSets: string[]
  boxes: string[]
}

export function enabledOnlineContent(boxIds: readonly string[]): OnlineEnabledContent {
  const selected = ONLINE_BOXES.filter(box => boxIds.includes(box.id))
  const allowedMages = new Set(selected.flatMap(box => box.mages))
  const allowedNemeses = new Set(selected.flatMap(box => box.nemeses))
  const allowedSets = new Set(selected.flatMap(box => box.marketSets))
  return {
    mages: Object.keys(MAGES).filter(mage => allowedMages.has(mage) && !isHiddenMage(mage)),
    nemeses: Object.keys(NEMESES).filter(nemesis => allowedNemeses.has(nemesis) && !isHiddenNemesis(nemesis)),
    marketSets: MARKET_EXPANSION_SETS.filter(set => allowedSets.has(set) && !isHiddenMarketSet(set)),
    boxes: selected.map(box => box.id),
  }
}

const MARKET_SET_LABEL_KEYS: Record<string, MessageKey> = {
  wave1: 'online.marketSet.wave1',
  wave1_depths: 'online.marketSet.wave1_depths',
  wave1_nameless: 'online.marketSet.wave1_nameless',
  wave9: 'online.marketSet.wave9',
}

export function onlineMarketSetLabelKey(set: string): MessageKey | null {
  return MARKET_SET_LABEL_KEYS[set] ?? null
}

const MARKET_SLOT_KEYS: Record<string, MessageKey> = {
  'gem (cost 3 or less)': 'online.marketSlot.gem3',
  'gem (cost 4)': 'online.marketSlot.gem4',
  'gem (cost 5 or more)': 'online.marketSlot.gem5',
  'relic (cost 3 or less)': 'online.marketSlot.relic3',
  'relic (cost 4 or more)': 'online.marketSlot.relic4',
  'spell (cost 3)': 'online.marketSlot.spell3',
  'spell (cost 4)': 'online.marketSlot.spell4',
  'spell (cost 5)': 'online.marketSlot.spell5',
  'spell (cost 6 or more)': 'online.marketSlot.spell6',
}

export function onlineMarketSlotKey(slot: string): MessageKey | null {
  return MARKET_SLOT_KEYS[slot] ?? null
}

export function onlineMarketPoolSize(marketSets: readonly string[]): number {
  return Object.values(ALL_MARKET_CARDS).filter(card =>
    !card.setupOnlyNemesisSupplyFor && marketSets.includes(card.set)).length
}
