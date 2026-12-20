'use strict';

const data = require('../aeons-end-engine/dist/data.js');

// The Beyond the Breach Crooked Mask is the preferred online version. The
// base-box entry is intentionally omitted from new-client content boxes.
const PREFERRED_CROOKED_MASK_ID = 'crooked_mask';

const RAW_BOXES = [
  {
    id: 'aeons_end',
    season: '1',
    mages: ['jian', 'brama', 'xaxos', 'adelheim', 'kadir', 'lash', 'mist', 'phaedraxa'],
    nemeses: ['rageborne', 'prince_of_gluttons', 'carapace_queen', PREFERRED_CROOKED_MASK_ID],
    marketSets: ['wave1'],
    basicNemesisWaves: ['wave1'],
  },
  {
    id: 'the_depths',
    season: '1',
    mages: ['nym', 'reeve', 'zhana'],
    nemeses: ['horde_crone'],
    marketSets: ['wave1_depths'],
  },
  {
    id: 'the_nameless',
    season: '1',
    mages: ['malastar'],
    nemeses: ['blight_lord', 'wayward_one'],
    marketSets: ['wave1_nameless'],
  },
  {
    id: 'beyond_the_breach',
    season: '9',
    mages: ['nook', 'indira', 'dezmodia', 'remnant', 'stake', 'wolf'],
    nemeses: ['crooked_mask', 'oracle_of_filth', 'twice_dead_prophet', 'the_terror_in_brass'],
    marketSets: ['wave9'],
    basicNemesisWaves: ['wave9'],
  },
  {
    id: 'the_surface',
    season: '9',
    mages: ['inco', 'qu'],
    nemeses: ['the_timeless'],
    marketSets: [],
  },
  {
    id: 'the_returned',
    season: '9',
    mages: ['tressa', 'yan_magda'],
    nemeses: [],
    marketSets: [],
  },
];

const BOXES = RAW_BOXES.map((box) => ({
  id: box.id,
  season: box.season,
  mages: box.mages.filter((id) => Object.prototype.hasOwnProperty.call(data.MAGES, id)),
  nemeses: box.nemeses.filter((id) => Object.prototype.hasOwnProperty.call(data.NEMESES, id)),
  marketSets: box.marketSets.filter((set) => data.MARKET_EXPANSION_SETS.includes(set)),
  basicNemesisWaves: [...(box.basicNemesisWaves || [])],
}));

const BOX_BY_ID = new Map(BOXES.map((box) => [box.id, box]));

function cloneBasicPool(pool) {
  return { 1: [...pool[1]], 2: [...pool[2]], 3: [...pool[3]] };
}

function resolveBasicNemesisPool(waves) {
  const wave1 = waves.has('wave1');
  const wave9 = waves.has('wave9');
  if (wave1 && wave9) return cloneBasicPool(data.BASIC_NEMESIS_CARDS_BY_TIER);
  if (wave1) return cloneBasicPool(data.WAVE1_BASIC_NEMESIS_CARDS_BY_TIER);
  if (wave9) return cloneBasicPool(data.WAVE9_BASIC_NEMESIS_CARDS_BY_TIER);
  return null;
}

function resolveContent(expansionIds) {
  if (!Array.isArray(expansionIds) || expansionIds.length === 0) return null;
  const selected = [];
  const seen = new Set();
  for (const id of expansionIds) {
    if (typeof id !== 'string' || !BOX_BY_ID.has(id) || seen.has(id)) return null;
    seen.add(id);
    selected.push(BOX_BY_ID.get(id));
  }
  const mages = new Set();
  const nemeses = new Set();
  const selectedMarketSets = new Set();
  const basicNemesisWaves = new Set();
  for (const box of selected) {
    for (const mage of box.mages) mages.add(mage);
    for (const nemesis of box.nemeses) nemeses.add(nemesis);
    for (const set of box.marketSets) selectedMarketSets.add(set);
    for (const wave of box.basicNemesisWaves) basicNemesisWaves.add(wave);
  }
  const marketSets = data.MARKET_EXPANSION_SETS.filter((set) => selectedMarketSets.has(set));
  const basicNemesisPool = resolveBasicNemesisPool(basicNemesisWaves);
  return {
    expansionIds: [...expansionIds],
    mages,
    nemeses,
    marketSets,
    basicNemesisPool,
  };
}

module.exports = {
  BOXES,
  PREFERRED_CROOKED_MASK_ID,
  resolveContent,
};
