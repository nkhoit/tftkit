const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const set19 = require('../web/traits/data.json');
const set18Fixture = JSON.parse(fs.readFileSync(
  path.join(__dirname, 'fixtures', 'set18-data.json'), 'utf8'));
const CompQuality = require('../web/traits/comp-quality.js');
const BoardScore = require('../web/traits/board-score.js');

const APHELIOS = '023fa4034224283ef3f343c430000000TFTSet18';
const SERAPHINE = 'DA_Seraphine19_Indie';
const MALZAHAR = 'DA_Malzahar19';

function indexes(names) {
  return names.map(name => set19.champions.findIndex(champion => champion.name === name));
}

function load(code) {
  const decoded = CompQuality.decodeTeamCode(set18Fixture, code);
  assert.ok(decoded.ok, 'legacy Set 18 code should decode with its fixture');
  assert.equal(decoded.unknown.length, 0, 'every fixture planner ID should resolve');
  const tables = BoardScore.tables(set18Fixture);
  const score = BoardScore.scoreRoster(set18Fixture, tables, decoded.roster, [], []);
  return { decoded, tables, score, roster: decoded.roster };
}

test('legacy Set 18 team planner code decoding remains covered by its fixture', () => {
  const { decoded } = load(APHELIOS);
  const keys = decoded.roster.map(index => set18Fixture.champions[index].key).sort();
  assert.deepEqual(keys, ['AncientSentinel', 'Aphelios', 'Brambleback', 'Diana',
    'Hecarim', 'Raptor', 'Taric', 'Zyra'].sort());
});

test('an all-AP Set 19 board is item-coherent', () => {
  const roster = indexes(['Ahri', 'Seraphine', 'Malzahar', 'Braum']);
  const quality = CompQuality.evaluate(set19, roster, null);
  assert.ok(quality.itemCoherent, quality.notes.join('; '));
  assert.ok(quality.frontline >= 1);
});

test('flags a Set 19 board whose inferred item candidates split AD and AP', () => {
  const roster = indexes(['Jinx', 'Ahri', 'Braum', 'Alistar']);
  const quality = CompQuality.evaluate(set19, roster, null);
  assert.equal(quality.itemCoherent, false);
  assert.deepEqual(quality.damageTypes.sort(), ['AD', 'AP']);
  assert.ok(quality.notes.some(note => /Shred and Sunder/.test(note)));
});

test('flags a backline-only board as a thin frontline', () => {
  const roster = indexes(['Jinx', 'Ahri', 'Seraphine']);
  const quality = CompQuality.evaluate(set19, roster, null);
  assert.ok(quality.notes.some(note => /thin frontline/.test(note)));
});

test('a Set 19 shred source lifts the split-damage penalty', () => {
  const split = indexes(['Jinx', 'Ahri', 'Braum', 'Alistar']);
  const freed = [...split, indexes(['Malzahar'])[0]];
  const before = CompQuality.evaluate(set19, split, null);
  const after = CompQuality.evaluate(set19, freed, null);
  assert.equal(before.itemCoherent, false);
  assert.equal(after.itemCoherent, true);
  assert.ok(after.freeShred.includes(MALZAHAR));
  assert.ok(after.notes.some(note => new RegExp(`freed by ${MALZAHAR}`).test(note)));
});

test('Set 18 Adaptor item candidates retain their set-specific flexibility', () => {
  const byKey = key => set18Fixture.champions.findIndex(champion => champion.key === key);
  const roster = ['Aphelios', 'Nidalee', 'Malphite', 'Taric'].map(byKey);
  const quality = CompQuality.evaluate(set18Fixture, roster, null);
  assert.equal(quality.itemCoherent, true);
  assert.ok(quality.notes.some(note => /Adaptor/.test(note)));
  assert.equal(CompQuality.damageType('APCarry', { traits: ['Adaptor'] }, set19), 'AP');
});

test('boards without itemizable roles do not report missing carry declarations', () => {
  const roster = indexes(['Braum', 'Alistar']);
  const quality = CompQuality.evaluate(set19, roster, null);
  assert.equal(quality.itemCoherent, true);
  assert.equal(quality.itemPlan, 'no damage package inferred');
  assert.ok(!quality.notes.some(note => /no itemized carry|no carry declared/i.test(note)));
  assert.ok(quality.notes.some(note => /thin frontline/.test(note)));
});
