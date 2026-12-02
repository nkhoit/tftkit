const crypto = require('node:crypto');

const BoardScore = require('../../generated/board-score.js');
const Collab = require('../../generated/collab.js');
const TraitCount = require('../../generated/trait-count.js');
const dataBySet = {
  '18': require('../../generated/sets/18/data.json'),
  '19': require('../../generated/sets/19/data.json'),
};
const SearchUtils = require('../../generated/search-utils.js');
const { PREVIEW_RENDER_SCHEMA } = require('./preview-version.js');
const tablesBySet = Object.fromEntries(Object.entries(dataBySet)
  .map(([setId, setData]) => [setId, BoardScore.tables(setData)]));
const data = dataBySet['19'];
const tables = tablesBySet['19'];
const PREVIEW_ROUTE_VERSION = `${PREVIEW_RENDER_SCHEMA}-${
  crypto.createHash('sha256')
    .update(Object.entries(dataBySet).map(([id, setData]) => `${id}:${setData.builtAt}`).join('|'))
    .digest('base64url').slice(0, 10)}`;

function selectedSet(state) {
  return state?.set === '19' || state?.set === 19 ? '19' : '18';
}

function strings(value, limit) {
  return Array.isArray(value)
    ? value.filter(item => typeof item === 'string').slice(0, limit)
    : [];
}

function expandedEmblems(state, data) {
  const emblems = [];
  for (const entry of Array.isArray(state.e) ? state.e.slice(0, 35) : []) {
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const [key, count] = entry;
    const trait = data.traits[key];
    if (!trait || !Number.isFinite(SearchUtils.scoreFloor(trait))
        || SearchUtils.antiStack(trait)
        || !Number.isInteger(count) || count < 1) continue;
    for (let i = 0; i < Math.min(count, 20 - emblems.length); i++) emblems.push(key);
    if (emblems.length >= 20) break;
  }
  return emblems;
}

function selectedStars(state, data) {
  const valid = new Set(data.champions.map(champion => champion.key));
  const stars = {};
  if (!state.st || typeof state.st !== 'object' || Array.isArray(state.st)) return stars;
  for (const [key, value] of Object.entries(state.st).slice(0, data.champions.length)) {
    if (valid.has(key) && TraitCount.normalizeStars(value)) stars[key] = value;
  }
  return stars;
}

function teamProfile(champions, data) {
  const profile = { tanks: 0, AD: 0, AP: 0, Hybrid: 0 };
  for (const champion of champions) {
    const role = champion.role || '';
    if (role.endsWith('Tank')) profile.tanks++;
    else if ((data.set === 'set18' && champion.traits.includes('Adaptor'))
      || role.startsWith('Hybrid')) profile.Hybrid++;
    else if (role.startsWith('AD')) profile.AD++;
    else if (role.startsWith('AP')) profile.AP++;
  }
  return profile;
}

function previewState(state) {
  const set = selectedSet(state);
  const data = Collab.applyCollabGroup(dataBySet[set], set === '19' ? state.collab : null);
  const tables = BoardScore.tables(data);
  const size = Number.isInteger(state.l) && state.l >= 2 && state.l <= 10 ? state.l : 8;
  const emblems = expandedEmblems(state, data);
  const stars = selectedStars(state, data);
  const muted = strings(state.m, 35)
    .filter(key => data.traits[key] && Number.isFinite(SearchUtils.scoreFloor(data.traits[key])))
    .map(key => tables.traitIndex.get(key));
  const selected = [];
  let dropped = 0;
  const seen = new Set();
  for (const roster of Array.isArray(state.sel) ? state.sel.slice(0, 12) : []) {
    const validated = BoardScore.validateRoster(data, tables, roster, {
      size, emblems, muted, stars,
    });
    if (validated.error) {
      dropped++;
      continue;
    }
    const signature = validated.indexes.slice().sort((a, b) => a - b).join(',');
    if (seen.has(signature)) continue;
    seen.add(signature);
    const champions = validated.indexes.map(index => data.champions[index]);
    const selectedStarLevels = Object.fromEntries(roster.filter(key => stars[key])
      .map(key => [key, stars[key]]));
    const traits = validated.row.active.slice(0, 10).map(([trait, count]) => {
      const info = data.traits[tables.traitKeys[trait]];
      return {
        count,
        countLabel: info.countBy === 'stars' ? `${count}\u2605` : String(count),
        name: info.name,
      };
    });
    selected.push({
      keys: roster.slice(),
      stars: selectedStarLevels,
      champions,
      profile: teamProfile(champions, data),
      row: validated.row,
      traits,
    });
  }
  return {
    dataBuiltAt: data.builtAt,
    dropped,
    emblems,
    featured: selected[0] || null,
    otherCount: Math.max(0, selected.length - 1),
    selected,
    set,
    size,
    stars,
  };
}

function previewDigest(token) {
  return crypto.createHash('sha256')
    .update(PREVIEW_ROUTE_VERSION)
    .update('\0')
    .update(token)
    .digest('base64url');
}

function etag(token) {
  return `"${previewDigest(token).slice(0, 24)}"`;
}

module.exports = {
  data,
  etag,
  PREVIEW_ROUTE_VERSION,
  previewDigest,
  previewState,
  tables,
};
