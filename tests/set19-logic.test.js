const assert = require('node:assert/strict');
const test = require('node:test');

const data = require('../web/traits/data.json');
const BoardScore = require('../web/traits/board-score.js');
const LpModel = require('../web/traits/lp-model.js');

test('seven-cost units stay in board scoring and LP candidate pools', () => {
  const index = data.champions.findIndex(champion => champion.cost === 7);
  assert.notEqual(index, -1, 'Set 19 has 7-cost units');
  const tables = BoardScore.tables(data);
  const score = BoardScore.scoreRoster(data, tables, [index], [], []);
  assert.equal(score.gold, 21, 'board value uses the 7-cost champion price');

  const model = LpModel.buildLP(data, {
    size: 1,
    maxWaste: 10,
    poolIdx: [index],
  });
  assert.deepEqual(model.pool, [index]);
  assert.match(model.lp, new RegExp(`\\bx${index}\\b`));
});

test('Set 19 has no Team Planner mapping and exposes no stale Set 18 traits', () => {
  assert.equal(data.teamPlannerSet, null);
  assert.equal(data.traits.Coven, undefined);
  assert.equal(data.set, 'set19');
});

test('every Set 19 trait with breakpoints has per-breakpoint effect text', () => {
  const set19 = require('../web/traits/sets/19/data.json');
  for (const trait of Object.values(set19.traits)) {
    if (!(trait.bp || []).length) continue;
    assert.equal(trait.tiers.length, trait.bp.length, `${trait.name} tier rows match breakpoints`);
    trait.tiers.forEach((text, i) =>
      assert.ok(text && text.trim(), `${trait.name} (${trait.bp[i]}) has effect text`));
  }
});

test('Set 19 trait summaries drop in-game live counters', () => {
  const set19 = require('../web/traits/sets/19/data.json');
  for (const trait of Object.values(set19.traits)) {
    assert.ok(!trait.lead.includes('?'), `${trait.name} lead has no "?" placeholders`);
  }
  assert.match(set19.traits.Jazz.tiers[0], /1% %i:scaleHealth%/);
});
