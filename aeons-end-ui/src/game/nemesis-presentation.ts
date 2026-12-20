import type { SpecificPileDisplay } from '../components/NemesisSpecificPile.vue'
import { usesIncreasedDifficulty } from '@engine/types'
import type { NemesisDifficulty } from '@engine/types'
import type { SubBoardLayoutDocument } from '../components/sub-board-layout'
import normalTerrorLayout from './sub-board-layouts/the-terror-in-brass/normal.json'
import increasedTerrorLayout from './sub-board-layouts/the-terror-in-brass/increased-difficulty.json'
import normalTerrorBoard from '../../../image-database/cards/wave9/nemesis/The Terror in Brass/Worldsplitter Track Normal.png'
import increasedTerrorBoard from '../../../image-database/cards/wave9/nemesis/The Terror in Brass/Worldsplitter Track ID.png'
import normalCarapaceQueenLayout from './sub-board-layouts/carapace-queen/normal.json'
import normalBlightLordLayout from './sub-board-layouts/blight-lord/normal.json'
import normalWaywardOneLayout from './sub-board-layouts/wayward-one/normal.json'
import carapaceQueenTrack from '../../../image-database/common images/s1-accessories/Carapace Queen Husk Track.jpg'
import blightLordTrack from '../../../image-database/common images/s1-accessories/Blight Lord Tainted Track.jpg'
import waywardOneChart from '../../../image-database/common images/s1-accessories/Wayward One Position Chart.jpg'
import { useI18n } from '../i18n'
import { displayNemesisName, displayNemesisSpecificDeckLabel, displayNemesisSpecificDiscardLabel } from '../i18n/display'

/** Optional board regions belong to presentation, not saved rule state. */
export interface NemesisPresentation {
  subBoard: {
    enabled: boolean
    imageUrl?: string
    aspectRatio: number
    layout?: SubBoardLayoutDocument
  }
  /** This remains presentation-only so the saved rules state stays generic. */
  specificDeck: {
    enabled: boolean
    label: string
    display?: SpecificPileDisplay
    topCardAlwaysRevealed?: boolean
    /** Controls card faces inside the pile viewer, independently of the board pile back. */
    cardVisibility?: 'per_instance' | 'all_face_up'
    topCardAction?: 'buy'
    /** Use an affordable face-up top card itself as the action target. */
    primaryActionOnCard?: boolean
  }
  specificDiscard: { enabled: boolean; label: string }
}

export const nemesisPresentations: Record<string, NemesisPresentation> = {
  rageborne: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: { enabled: true, label: 'Strike Deck' },
    specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
  },
  prince_of_gluttons: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: { enabled: true, label: 'Devoured Pile', display: 'face_up', topCardAction: 'buy' },
    specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
  },
  crooked_mask: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: { enabled: true, label: 'Corruption Deck' },
    specificDiscard: { enabled: false, label: 'Corruption Discard' },
  },
  crooked_mask_core: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: { enabled: true, label: 'Corruption Deck' },
    specificDiscard: { enabled: false, label: 'Corruption Discard' },
  },
  oracle_of_filth: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: { enabled: true, label: 'Vortex Deck', cardVisibility: 'per_instance' },
    specificDiscard: { enabled: false, label: 'Vortex Discard' },
  },
  twice_dead_prophet: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: {
      enabled: true, label: 'Prophecy deck', display: 'face_up', cardVisibility: 'per_instance',
      topCardAlwaysRevealed: true,
    },
    specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
  },
  the_timeless: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: {
      enabled: true, label: 'Exiled pile', display: 'face_up', cardVisibility: 'all_face_up',
      topCardAction: 'buy', primaryActionOnCard: true,
    },
    specificDiscard: { enabled: true, label: 'Finality pile' },
  },
  the_terror_in_brass: {
    subBoard: {
      enabled: true,
      imageUrl: normalTerrorBoard,
      aspectRatio: 1903 / 1786,
      layout: normalTerrorLayout as SubBoardLayoutDocument,
    },
    specificDeck: {
      enabled: true,
      label: 'Regeneration deck',
      display: 'face_up',
      cardVisibility: 'all_face_up',
    },
    specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
  },
  carapace_queen: {
    subBoard: {
      enabled: true,
      imageUrl: carapaceQueenTrack,
      aspectRatio: 1372 / 1836,
      layout: normalCarapaceQueenLayout as SubBoardLayoutDocument,
    },
    specificDeck: { enabled: false, label: 'Nemesis Specific' },
    specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
  },
  blight_lord: {
    subBoard: {
      enabled: true,
      imageUrl: blightLordTrack,
      aspectRatio: 1380 / 1848,
      layout: normalBlightLordLayout as SubBoardLayoutDocument,
    },
    specificDeck: {
      enabled: true,
      label: 'Tainted Jade pile',
      display: 'face_up',
      cardVisibility: 'all_face_up',
    },
    specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
  },
  wayward_one: {
    subBoard: {
      enabled: true,
      imageUrl: waywardOneChart,
      aspectRatio: 1844 / 1368,
      layout: normalWaywardOneLayout as SubBoardLayoutDocument,
    },
    specificDeck: { enabled: false, label: 'Nemesis Specific' },
    specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
  },
  horde_crone: {
    subBoard: { enabled: false, aspectRatio: 1 },
    specificDeck: { enabled: true, label: 'Trogg deck' },
    specificDiscard: { enabled: true, label: 'Trogg discard' },
  },
}

const defaultPresentation: NemesisPresentation = {
  subBoard: { enabled: false, aspectRatio: 1 },
  specificDeck: { enabled: false, label: 'Nemesis Specific' },
  specificDiscard: { enabled: false, label: 'Nemesis Specific Discard' },
}

export function getNemesisPresentation(type: string, difficulty?: NemesisDifficulty): NemesisPresentation {
  const increased = difficulty !== undefined && usesIncreasedDifficulty(difficulty)
  const base = type === 'the_terror_in_brass' && increased
    ? {
        ...nemesisPresentations.the_terror_in_brass!,
        subBoard: {
          enabled: true,
          imageUrl: increasedTerrorBoard,
          aspectRatio: 1280 / 1198,
          layout: increasedTerrorLayout as SubBoardLayoutDocument,
        },
      }
    : nemesisPresentations[type] ?? defaultPresentation
  const { t, locale } = useI18n()
  const layout = base.subBoard.layout
  let subBoard = base.subBoard
  if (layout && type === 'the_terror_in_brass' && locale.value === 'zh') {
    const name = displayNemesisName(type)
    const side = t(increased ? 'inspector.difficultyIncreased' : 'inspector.difficultyNormal')
    subBoard = {
      ...subBoard,
      layout: {
        ...layout,
        boardName: `${name} · ${side}`,
        regions: layout.regions.map(region => {
          const index = region.id.slice(1)
          if (region.id.startsWith('a')) return { ...region, label: t('subBoard.armor', { index }) }
          if (region.id.startsWith('w')) return { ...region, label: t('subBoard.region', { name, index }) }
          return region
        }),
      },
    }
  }
  return {
    ...base,
    subBoard,
    specificDeck: {
      ...base.specificDeck,
      label: displayNemesisSpecificDeckLabel(type, base.specificDeck.label),
    },
    specificDiscard: {
      ...base.specificDiscard,
      label: displayNemesisSpecificDiscardLabel(type, base.specificDiscard.label),
    },
  }
}
