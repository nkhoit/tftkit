const assert = require('node:assert/strict');
const test = require('node:test');

const TraitCount = require('../web/traits/trait-count.js');
const set18 = require('../web/traits/sets/18/data.json');
const set19 = require('../web/traits/sets/19/data.json');
const BoardScore = require('../web/traits/board-score.js');

test('star-counted traits default to two points per unit', () => {
  const trait = { key: 'KDA', countBy: 'stars' };
  const champion = { key: 'ahri', traits: ['KDA'] };
  assert.equal(TraitCount.unitContribution(trait, champion), 2);
});

test('star-counted traits use explicit valid per-unit stars', () => {
  const trait = { key: 'KDA', countBy: 'stars' };
  const champion = { key: 'ahri', traits: ['KDA'] };
  for (const stars of [1, 2, 3]) {
    assert.equal(TraitCount.unitContribution(trait, champion, { ahri: stars }), stars);
  }
  assert.equal(TraitCount.unitContribution(trait, champion, { ahri: 4 }), 2);
});

test('non-star traits ignore star levels and preserve existing trait points', () => {
  const ordinary = { key: 'Ordinary' };
  const weighted = { key: 'Weighted' };
  const champion = {
    key: 'unit', traits: ['Ordinary', 'Weighted'],
    traitPoints: { Weighted: 2 },
  };
  assert.equal(TraitCount.unitContribution(ordinary, champion, { unit: 3 }), 1);
  assert.equal(TraitCount.unitContribution(weighted, champion, { unit: 3 }), 2);
});

test('Set 18 remains champion-counted when given star levels', () => {
  const t = BoardScore.tables(set18);
  const someTrait = t.traitKeys.find(key => set18.champions.some(c => c.traits.includes(key)));
  const champion = set18.champions.find(c => c.traits.includes(someTrait));
  const plain = BoardScore.rosterCounts(t, [t.championIndex.get(champion.key)], []);
  const starred = BoardScore.rosterCounts(t, [t.championIndex.get(champion.key)], [], {
    [champion.key]: 3,
  });
  assert.deepEqual([...starred.counts], [...plain.counts]);
});

test('Set 19 K/DA metadata selects star counting', () => {
  assert.equal(set19.traits.KDA.countBy, 'stars');
});
