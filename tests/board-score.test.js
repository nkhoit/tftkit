const assert = require('node:assert/strict');
const test = require('node:test');

const BoardScore = require('../web/traits/board-score.js');
const data = require('../web/traits/data.json');
const precomputed = require('../web/traits/precomputed-default.json');

const tables = BoardScore.tables(data);
const comparable = row => ({
  active: row.active,
  dead: row.dead,
  over: row.over,
  live: row.live,
  uniqN: row.uniqN,
  waste: row.waste,
  tierSum: row.tierSum,
  gold: row.gold,
  slots: row.slots,
});

test('shared scorer matches shipped DFS rows', () => {
  for (const expected of precomputed.result.rows) {
    const keys = expected.units.map(index => data.champions[index].key);
    const validated = BoardScore.validateRoster(data, tables, keys, {
      size: 8,
      emblems: [],
      muted: [],
    });
    assert.equal(validated.error, undefined, `${keys.join(', ')} should be valid`);
    assert.deepEqual(comparable(validated.row), comparable(expected));
  }
});

test('shared roster validation rejects impossible boards', () => {
  const ahri = 'DA_19_Ahri';
  assert.match(BoardScore.validateRoster(data, tables, [ahri, ahri], {
    size: 2,
  }).error, /duplicate/i);
  assert.match(BoardScore.validateRoster(data, tables, [ahri], {
    size: 8,
  }).error, /slots/i);
  assert.match(BoardScore.validateRoster(data, tables, ['NotAChampion'], {
    size: 2,
  }).error, /unknown/i);

  const forms = {
    traits: {},
    champions: [
      { key: 'form-a', name: 'Form A', cost: 2, traits: [], group: 'shared-form' },
      { key: 'form-b', name: 'Form B', cost: 2, traits: [], group: 'shared-form' },
    ],
  };
  assert.match(BoardScore.validateRoster(forms, BoardScore.tables(forms),
    ['form-a', 'form-b'], { size: 2 }).error, /shared-form/);
});

test('K/DA totals use default and explicit star levels for active tiers', () => {
  const ahri = tables.championIndex.get('DA_19_Ahri');
  const evelynn = tables.championIndex.get('DA_Evelynn19');
  const trait = tables.traitIndex.get('KDA');
  const defaults = BoardScore.scoreRoster(data, tables, [ahri, evelynn], [], []);
  assert.deepEqual(defaults.active.find(([index]) => index === trait), [trait, 4, 0]);

  const explicit = BoardScore.scoreRoster(data, tables, [ahri, evelynn], [], [], {
    DA_19_Ahri: 3,
    DA_19_Evelynn: 2,
  });
  assert.deepEqual(explicit.active.find(([index]) => index === trait), [trait, 5, 1]);
});

test('K/DA star weights flow through roster validation and emblem stays +1', () => {
  const roster = ['DA_19_Ahri', 'DA_Evelynn19'];
  const result = BoardScore.validateRoster(data, tables, roster, {
    size: 2,
    stars: { DA_19_Ahri: 3, DA_Evelynn19: 2 },
    emblems: ['KDA'],
  });
  assert.equal(result.error, undefined);
  const trait = tables.traitIndex.get('KDA');
  assert.equal(result.row.active.find(([index]) => index === trait)[1], 6);
});

test('shared validation handles weighted slots and trait points', () => {
  const fixture = {
    traits: { Example: { key: 'Example', bp: [2], styles: [{ style: 'bronze', min: 2 }] } },
    champions: [{
      key: 'weighted', name: 'Weighted', cost: 2, traits: ['Example'],
      traitPoints: { Example: 2 }, slots: 2,
    }],
  };
  const fixtureTables = BoardScore.tables(fixture);
  const validated = BoardScore.validateRoster(fixture, fixtureTables, ['weighted'], {
    size: 2,
    emblems: [],
    muted: [],
  });
  assert.equal(validated.error, undefined);
  assert.equal(validated.row.slots, 2);
  const example = fixtureTables.traitIndex.get('Example');
  assert.ok(validated.row.active.some(([trait, count]) =>
    trait === example && count === 2));
});
