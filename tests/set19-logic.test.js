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
