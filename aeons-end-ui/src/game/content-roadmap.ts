// Generated from the Aeon's End Wiki (aeonsend.fandom.com via the aeonsend.wiki.gg mirror).
// Static catalogue of every box, season, Mage and Nemesis for the Compendium and Coming Soon panels.
// Implemented ids point at the engine catalogues; entries without an id are placeholders only.
import { MAGES, NEMESES } from '@engine/data'
import { HIDDEN_SEASON_IDS, isHiddenMage, isHiddenNemesis } from './content-visibility'

export type RoadmapSeasonId = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'digital'
export type RoadmapBoxKind = 'standalone' | 'expansion' | 'digital' | 'promo'
export type RoadmapBoxStatus = 'available' | 'partial' | 'coming-soon'
export interface RoadmapCounts { supplySets?: number; treasures?: number; upgradedBasics?: number; friends?: number; foes?: number; banners?: number; blankMages?: number }
export interface RoadmapMage { name: string; mageId?: string }
export interface RoadmapNemesis { name: string; nemesisId?: string }
export interface RoadmapBox { id: string; name: string; chineseName?: string; season: RoadmapSeasonId; kind: RoadmapBoxKind; counts: RoadmapCounts; mages: RoadmapMage[]; nemeses: RoadmapNemesis[] }
export interface RoadmapSeason { id: RoadmapSeasonId; enName: string; zhName: string; boxes: RoadmapBox[] }

const RAW_ROADMAP_SEASONS: RoadmapSeason[] = [
  {
    id: "1",
    enName: "Season 1",
    zhName: "第 1 季",
    boxes: [
      {"id": "aeons_end", "name": "Aeon's End", "season": "1", "kind": "standalone", "counts": {"supplySets": 27}, "mages": [{"name": "Adelheim", "mageId": "adelheim"}, {"name": "Brama", "mageId": "brama"}, {"name": "Jian", "mageId": "jian"}, {"name": "Kadir", "mageId": "kadir"}, {"name": "Lash", "mageId": "lash"}, {"name": "Mist", "mageId": "mist"}, {"name": "Phaedraxa", "mageId": "phaedraxa"}, {"name": "Xaxos", "mageId": "xaxos"}], "nemeses": [{"name": "Carapace Queen", "nemesisId": "carapace_queen"}, {"name": "Crooked Mask", "nemesisId": "crooked_mask_core"}, {"name": "Prince of Gluttons", "nemesisId": "prince_of_gluttons"}, {"name": "Rageborne", "nemesisId": "rageborne"}], "chineseName": "末日决战"},
      {"id": "the_depths", "name": "The Depths", "season": "1", "kind": "expansion", "counts": {"supplySets": 8}, "mages": [{"name": "Nym", "mageId": "nym"}, {"name": "Reeve", "mageId": "reeve"}, {"name": "Z'hana", "mageId": "zhana"}], "nemeses": [{"name": "Horde-Crone", "nemesisId": "horde_crone"}], "chineseName": "地底深处"},
      {"id": "the_nameless", "name": "The Nameless", "season": "1", "kind": "expansion", "counts": {"supplySets": 7}, "mages": [{"name": "Malastar", "mageId": "malastar"}], "nemeses": [{"name": "Blight Lord", "nemesisId": "blight_lord"}, {"name": "Wayward One", "nemesisId": "wayward_one"}], "chineseName": "不可名状"}
    ],
  },
  {
    id: "2",
    enName: "Season 2",
    zhName: "第 2 季",
    boxes: [
      {"id": "war_eternal", "name": "War Eternal", "season": "2", "kind": "standalone", "counts": {"supplySets": 27}, "mages": [{"name": "Dezmodia"}, {"name": "Garu"}, {"name": "Gex"}, {"name": "Mazahaedron"}, {"name": "Mist (War Eternal)"}, {"name": "Quilius"}, {"name": "Ulgimor"}, {"name": "Yan Magda"}], "nemeses": [{"name": "Gate Witch"}, {"name": "Hollow Crown"}, {"name": "Magus of Cloaks"}, {"name": "Umbra Titan"}], "chineseName": "永恒之战"},
      {"id": "the_void", "name": "The Void", "season": "2", "kind": "expansion", "counts": {"supplySets": 8}, "mages": [{"name": "Sparrow"}, {"name": "Xaxos (The Void)"}], "nemeses": [{"name": "Knight of Shackles"}, {"name": "Maiden of Thorns"}], "chineseName": "虚空之境"},
      {"id": "the_outer_dark", "name": "The Outer Dark", "season": "2", "kind": "expansion", "counts": {"supplySets": 11}, "mages": [{"name": "Indira"}, {"name": "Remnant"}], "nemeses": [{"name": "Thrice-Dead Prophet"}, {"name": "Wraithmonger"}], "chineseName": "黑暗侵袭"}
    ],
  },
  {
    id: "3",
    enName: "Season 3",
    zhName: "第 3 季",
    boxes: [
      {"id": "legacy", "name": "Legacy", "season": "3", "kind": "standalone", "counts": {"blankMages": 4, "supplySets": 37}, "mages": [{"name": "Legacy Mage"}], "nemeses": [{"name": "Bladius"}, {"name": "Deathmind"}, {"name": "Fungal Mesh"}, {"name": "Haze Fiend"}, {"name": "Maelstrom: Risen"}, {"name": "Maelstrom"}, {"name": "Spawning Horror"}, {"name": "Xaxos: Ascended"}], "chineseName": "传承"},
      {"id": "buried_secrets", "name": "Buried Secrets", "season": "3", "kind": "expansion", "counts": {"supplySets": 22}, "mages": [], "nemeses": [], "chineseName": "埋藏的秘密"}
    ],
  },
  {
    id: "4",
    enName: "Season 4",
    zhName: "第 4 季",
    boxes: [
      {"id": "the_new_age", "name": "The New Age", "season": "4", "kind": "standalone", "counts": {"supplySets": 22, "treasures": 28, "upgradedBasics": 15}, "mages": [{"name": "Claudia"}, {"name": "Gygar"}, {"name": "Lost"}, {"name": "Rhia"}, {"name": "Sahala"}, {"name": "Soskel"}, {"name": "Talix"}, {"name": "Taqren"}], "nemeses": [{"name": "Ageless Walker"}, {"name": "Arachnos"}, {"name": "Fenrix"}, {"name": "Maggoth"}], "chineseName": "新纪元"},
      {"id": "shattered_dreams", "name": "Shattered Dreams", "season": "4", "kind": "expansion", "counts": {"supplySets": 10, "treasures": 5}, "mages": [{"name": "Nook"}], "nemeses": [{"name": "The Wailing"}], "chineseName": "破碎之梦"},
      {"id": "the_ancients", "name": "The Ancients", "season": "4", "kind": "expansion", "counts": {"supplySets": 7, "treasures": 10, "upgradedBasics": 4}, "mages": [{"name": "Mazra"}, {"name": "Qu"}], "nemeses": [{"name": "The Wanderer"}], "chineseName": "远古之物"},
      {"id": "into_the_wild", "name": "Into The Wild", "season": "4", "kind": "expansion", "counts": {"supplySets": 3, "treasures": 18}, "mages": [{"name": "Inco"}, {"name": "Razra"}], "nemeses": [{"name": "Necroswarm"}], "chineseName": "深入蛮荒"}
    ],
  },
  {
    id: "5",
    enName: "Season 5",
    zhName: "第 5 季",
    boxes: [
      {"id": "outcasts", "name": "Outcasts", "season": "5", "kind": "standalone", "counts": {"supplySets": 31, "treasures": 13, "upgradedBasics": 15}, "mages": [{"name": "Arachnos (Outcasts)"}, {"name": "Dezmodia (Outcasts)"}, {"name": "Ilya"}, {"name": "Kel"}, {"name": "Qu (Outcasts)"}, {"name": "Taqren (Outcasts)"}, {"name": "Thraxir"}, {"name": "Z'hana (Outcasts)"}], "nemeses": [{"name": "Experiment 153"}, {"name": "Fountain of Souls"}, {"name": "Risen Thrall"}, {"name": "Thief of Dreams"}], "chineseName": "放逐者"},
      {"id": "return_to_gravehold", "name": "Return To Gravehold", "season": "5", "kind": "expansion", "counts": {"supplySets": 3, "treasures": 11}, "mages": [{"name": "Cairna"}, {"name": "Ohat and Ulgimor"}], "nemeses": [{"name": "Burrower"}, {"name": "Fortress"}], "chineseName": "重返墓都"},
      {"id": "southern_village", "name": "Southern Village", "season": "5", "kind": "expansion", "counts": {"supplySets": 10, "treasures": 6}, "mages": [{"name": "Lucien"}, {"name": "Reth"}], "nemeses": [{"name": "The Burning Kor"}], "chineseName": "保卫南镇"}
    ],
  },
  {
    id: "6",
    enName: "Season 6",
    zhName: "第 6 季",
    boxes: [
      {"id": "legacy_of_gravehold", "name": "Legacy of Gravehold", "season": "6", "kind": "standalone", "counts": {"supplySets": 34, "upgradedBasics": 16}, "mages": [{"name": "Arachnos (Legacy of Gravehold)"}, {"name": "Claudia (Legacy of Gravehold)"}, {"name": "Dezmodia (Legacy of Gravehold)"}, {"name": "Gygar (Legacy of Gravehold)"}, {"name": "Ilya (Legacy of Gravehold)"}, {"name": "Inco (Legacy of Gravehold)"}, {"name": "Indira (Legacy of Gravehold)"}, {"name": "Kadir (Legacy of Gravehold)"}, {"name": "Kel (Legacy of Gravehold)"}, {"name": "Lost (Legacy of Gravehold)"}, {"name": "Malastar (Legacy of Gravehold)"}, {"name": "Mazra (Legacy of Gravehold)"}, {"name": "Nook (Legacy of Gravehold)"}, {"name": "Qu (Legacy of Gravehold)"}, {"name": "Razra (Legacy of Gravehold)"}, {"name": "Soskel (Legacy of Gravehold)"}, {"name": "Talix (Legacy of Gravehold)"}, {"name": "Taqren (Legacy of Gravehold)"}, {"name": "Thraxir (Legacy of Gravehold)"}, {"name": "Xaxos (Legacy of Gravehold)"}, {"name": "Yan Magda (Legacy of Gravehold)"}], "nemeses": [{"name": "Bishop of Scrolls"}, {"name": "Bishop: Returned"}, {"name": "Brama (Legacy of Gravehold)"}, {"name": "Fate Shepherd"}, {"name": "Griefweaver"}, {"name": "Mist Revealed"}, {"name": "Mother of Rust"}, {"name": "Paradox of Bone"}, {"name": "Paradox of Myth and Bone"}, {"name": "Paradox of Myth"}, {"name": "Rust Amalgam"}, {"name": "Rust Superion"}, {"name": "Z'hana (Legacy of Gravehold)"}], "chineseName": "墓都的遗产"},
      {"id": "the_ruins", "name": "The Ruins", "season": "6", "kind": "expansion", "counts": {"supplySets": 20}, "mages": [], "nemeses": []}
    ],
  },
  {
    id: "7",
    enName: "Season 7",
    zhName: "第 7 季",
    boxes: [
      {"id": "past_and_future", "name": "Past and Future", "season": "7", "kind": "expansion", "counts": {"supplySets": 18, "treasures": 26}, "mages": [{"name": "Auren"}, {"name": "Bayli"}, {"name": "Kavoc"}, {"name": "Lilly"}, {"name": "Nadea"}, {"name": "Naftir"}, {"name": "Ona"}, {"name": "Rhys"}, {"name": "Shoshana"}, {"name": "Willow"}], "nemeses": [{"name": "Corruption's Core"}, {"name": "Erythiza, Consumed"}, {"name": "Herald of the End"}, {"name": "Infested Mutation"}, {"name": "Stonemonger"}, {"name": "The Changeling Nest"}], "chineseName": "过去与未来"},
      {"id": "origins", "name": "Origins", "season": "7", "kind": "expansion", "counts": {"supplySets": 4, "treasures": 5}, "mages": [{"name": "Kiri and Phoenix"}], "nemeses": [{"name": "The Endless Decay"}], "chineseName": "魔法起源"},
      {"id": "evolution", "name": "Evolution", "season": "7", "kind": "expansion", "counts": {"supplySets": 4, "treasures": 5}, "mages": [{"name": "Dorian"}], "nemeses": [{"name": "Clouded Mesmer"}], "chineseName": "以太进化"}
    ],
  },
  {
    id: "8",
    enName: "Season 8",
    zhName: "第 8 季",
    boxes: [
      {"id": "the_descent", "name": "The Descent", "season": "8", "kind": "standalone", "counts": {"supplySets": 18, "treasures": 16, "upgradedBasics": 15, "friends": 4, "foes": 4, "banners": 6}, "mages": [{"name": "Brama (The Descent)"}, {"name": "Janti"}, {"name": "Leisan"}, {"name": "Mazahaedron (The Descent)"}, {"name": "Raven"}, {"name": "Thraxir (The Descent)"}], "nemeses": [{"name": "The Blight"}, {"name": "The Coven"}, {"name": "The Infecter"}, {"name": "The Wrath"}]},
      {"id": "the_caverns", "name": "The Caverns", "season": "8", "kind": "expansion", "counts": {"supplySets": 7, "treasures": 7, "friends": 1, "foes": 1, "banners": 1}, "mages": [{"name": "Alcheia"}, {"name": "Quilius (The Caverns)"}], "nemeses": [{"name": "Absorbing Wraith"}]},
      {"id": "the_abyss", "name": "The Abyss", "season": "8", "kind": "expansion", "counts": {"supplySets": 7, "treasures": 7, "friends": 1, "foes": 1, "banners": 1}, "mages": [{"name": "Xaxos (The Abyss)"}], "nemeses": [{"name": "The Reliquary"}]},
      {"id": "tales_of_old_gravehold", "name": "Tales of Old Gravehold", "season": "8", "kind": "expansion", "counts": {"supplySets": 2}, "mages": [{"name": "Kain"}], "nemeses": []}
    ],
  },
  {
    id: "9",
    enName: "Season 9",
    zhName: "第 9 季",
    boxes: [
      {"id": "beyond_the_breach", "name": "Beyond the Breach", "season": "9", "kind": "standalone", "counts": {"supplySets": 21, "treasures": 22, "upgradedBasics": 15, "friends": 3, "foes": 3, "banners": 6}, "mages": [{"name": "Dezmodia (Beyond the Breach)", "mageId": "dezmodia"}, {"name": "Indira (Beyond the Breach)", "mageId": "indira"}, {"name": "Nook (Beyond the Breach)", "mageId": "nook"}, {"name": "Remnant (Beyond the Breach)", "mageId": "remnant"}, {"name": "Stake", "mageId": "stake"}, {"name": "Wolf", "mageId": "wolf"}], "nemeses": [{"name": "Crooked Mask (Beyond the Breach)", "nemesisId": "crooked_mask"}, {"name": "Oracle of Filth", "nemesisId": "oracle_of_filth"}, {"name": "The Terror in Brass", "nemesisId": "the_terror_in_brass"}, {"name": "Twice-Dead Prophet", "nemesisId": "twice_dead_prophet"}, {"name": "Wayward Reflection"}]},
      {"id": "the_surface", "name": "The Surface", "season": "9", "kind": "expansion", "counts": {"supplySets": 7, "treasures": 10, "friends": 1, "foes": 1}, "mages": [{"name": "Inco (The Surface)", "mageId": "inco"}, {"name": "Qu (The Surface)", "mageId": "qu"}], "nemeses": [{"name": "The Timeless", "nemesisId": "the_timeless"}]},
      {"id": "the_returned", "name": "The Returned", "season": "9", "kind": "expansion", "counts": {"supplySets": 7, "treasures": 10, "friends": 1, "foes": 1}, "mages": [{"name": "Tressa", "mageId": "tressa"}, {"name": "Yan Magda (The Returned)", "mageId": "yan_magda"}], "nemeses": [{"name": "Rampaging Vin"}]}
    ],
  },
  {
    id: "digital",
    enName: "Digital",
    zhName: "数字版",
    boxes: [
      {"id": "aeons_end_digital", "name": "Aeon's End (Digital)", "season": "digital", "kind": "digital", "counts": {}, "mages": [], "nemeses": []},
      {"id": "promo_pack_1_digital", "name": "Promo Pack 1 (Digital)", "season": "digital", "kind": "digital", "counts": {"supplySets": 3}, "mages": [{"name": "Xae"}], "nemeses": []},
      {"id": "promo", "name": "Promo", "season": "digital", "kind": "promo", "counts": {}, "mages": [], "nemeses": [{"name": "Kusiciele Okazji"}, {"name": "Szalony Kotokronikarz"}]}
    ],
  }
]

export const ROADMAP_SEASONS: RoadmapSeason[] = RAW_ROADMAP_SEASONS.filter(
  season => !(HIDDEN_SEASON_IDS as readonly string[]).includes(season.id),
)

export const ROADMAP_BOXES: RoadmapBox[] = ROADMAP_SEASONS.flatMap(season => season.boxes)

for (const box of ROADMAP_BOXES) {
  for (const mage of box.mages) {
    if (mage.mageId && (!MAGES[mage.mageId] || isHiddenMage(mage.mageId))) delete mage.mageId
  }
  for (const nemesis of box.nemeses) {
    if (nemesis.nemesisId && (!NEMESES[nemesis.nemesisId] || isHiddenNemesis(nemesis.nemesisId))) delete nemesis.nemesisId
  }
}

export interface RoadmapBoxStats {
  totalMages: number
  availableMages: number
  totalNemeses: number
  availableNemeses: number
  status: RoadmapBoxStatus
}

export function roadmapBoxStats(box: RoadmapBox): RoadmapBoxStats {
  const totalMages = box.mages.length
  const availableMages = box.mages.filter(mage => !!mage.mageId).length
  const totalNemeses = box.nemeses.length
  const availableNemeses = box.nemeses.filter(nemesis => !!nemesis.nemesisId).length
  const availableTotal = availableMages + availableNemeses
  const rosterTotal = totalMages + totalNemeses
  const pendingExtras = (['treasures', 'upgradedBasics', 'friends', 'foes', 'banners'] as const)
    .some(key => (box.counts[key] ?? 0) > 0)
  let status: RoadmapBoxStatus = 'coming-soon'
  if (availableTotal > 0) {
    status = availableTotal === rosterTotal && !pendingExtras ? 'available' : 'partial'
  }
  return { totalMages, availableMages, totalNemeses, availableNemeses, status }
}

export const ROADMAP_TOTALS = {
  seasons: ROADMAP_SEASONS.length,
  boxes: ROADMAP_BOXES.length,
  mages: ROADMAP_BOXES.reduce((sum, box) => sum + box.mages.length, 0),
  nemeses: ROADMAP_BOXES.reduce((sum, box) => sum + box.nemeses.length, 0),
  availableMages: ROADMAP_BOXES.reduce((sum, box) => sum + box.mages.filter(mage => !!mage.mageId).length, 0),
  availableNemeses: ROADMAP_BOXES.reduce((sum, box) => sum + box.nemeses.filter(nemesis => !!nemesis.nemesisId).length, 0),
} as const
