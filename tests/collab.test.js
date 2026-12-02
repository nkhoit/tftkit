const assert = require('node:assert/strict');
const test = require('node:test');
const data = require('../web/traits/sets/19/data.json');
const Collab = require('../web/traits/collab.js');
const BoardScore = require('../web/traits/board-score.js');

test('collab overlay adds the selected group and preserves Sona', () => {
  const group = data.collabGroups[0];
  const overlaid = Collab.applyCollabGroup(data, group.id);
  for (const key of group.champions) {
    assert.ok(overlaid.champions.find(champion => champion.key === key).traits.includes('Collab'));
  }
  assert.ok(overlaid.champions.find(champion => champion.key === 'DA_Sona19').traits.includes('Collab'));
  assert.equal(data.champions.find(champion => champion.key === group.champions[0]).traits.includes('Collab'), false);
});

test('unknown and absent groups preserve baseline data', () => {
  assert.equal(Collab.applyCollabGroup(data, null), data);
  assert.equal(Collab.applyCollabGroup(data, 'not-a-group'), data);
});

test('board scoring counts the active Collab overlay at its breakpoint', () => {
  const group = data.collabGroups[0];
  const overlaid = Collab.applyCollabGroup(data, group.id);
  const tables = BoardScore.tables(overlaid);
  const indexes = group.champions.slice(0, 3).map(key =>
    overlaid.champions.findIndex(champion => champion.key === key));
  const result = BoardScore.scoreRoster(overlaid, tables, indexes, [], []);
  const collabIndex = tables.traitIndex.get('Collab');
  const counts = new Map(result.active.map(([trait, count]) => [trait, count]));
  assert.equal(counts.get(collabIndex), 3);
});

test('narrowing by a known pair isolates its group', () => {
  const group = data.collabGroups.find(candidate => candidate.champions.length >= 5);
  const pair = group.champions.slice(0, 2);
  assert.deepEqual(Collab.matchingGroups(data.collabGroups, pair).map(item => item.id), [group.id]);
});

test('URL collab parameters are Set 19 only and reject unknown IDs', () => {
  const id = data.collabGroups[0].id;
  assert.equal(Collab.fromSearch(`?set=19&collab=${encodeURIComponent(id)}`, data), id);
  assert.equal(Collab.fromSearch(`?set=18&collab=${encodeURIComponent(id)}`, data), null);
  assert.equal(Collab.fromSearch('?set=19&collab=bogus', data), null);
});
