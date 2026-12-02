const assert = require('node:assert/strict');
const test = require('node:test');
const SetSelection = require('../web/traits/set-selection.js');
const ShareState = require('../web/traits/share-state.js');
const SavedSearches = require('../web/traits/saved-searches.js');

function storage(value = null) {
  const values = new Map();
  if (value != null) values.set(SetSelection.STORAGE_KEY, value);
  return {
    getItem: key => values.get(key) ?? null,
    setItem(key, next) { values.set(key, next); },
    get value() { return values.get(SetSelection.STORAGE_KEY) ?? null; },
  };
}

test('registry lists both sets and marks Set 19 as default', () => {
  assert.equal(SetSelection.REGISTRY.default, '19');
  assert.deepEqual(SetSelection.REGISTRY.sets, [
    { id: '18', name: 'Set 18 · Enchanted Wilds' },
    { id: '19', name: 'Set 19 · Prismatic Tour', default: true },
  ]);
});

test('Set 19 is the default when no URL or remembered set exists', () => {
  assert.equal(SetSelection.resolve('', null, storage()), '19');
});

test('explicit URL set overrides the remembered set', () => {
  const store = storage('18');
  assert.equal(SetSelection.resolve('?set=19', null, store), '19');
  assert.equal(SetSelection.resolve('?set=18', null, store), '18');
});

test('remembered set is used when URL has no set', () => {
  assert.equal(SetSelection.resolve('', null, storage('18')), '18');
});

test('share set restores absent an explicit URL parameter', () => {
  assert.equal(SetSelection.resolve('', { set: '18' }, storage('19')), '18');
  assert.equal(SetSelection.resolve('?set=19', { set: '18' }, storage('18')), '19');
});

test('legacy share payloads without a set are Set 18', () => {
  assert.equal(SetSelection.payloadSet({ v: 2 }), '18');
  assert.equal(SetSelection.payloadSet({ v: 2, set: '19' }), '19');
});

test('invalid set values fall back instead of selecting unknown data', () => {
  assert.equal(SetSelection.resolve('?set=77', null, storage()), '19');
  assert.equal(SetSelection.payloadSet({ set: '77' }), '18');
});

test('share and saved-search tokens round-trip their selected set', async () => {
  const savedStorage = storage();
  const state = {
    v: 2, set: '19', collab: 'DA_Collab19_Taric_Camille_Ezreal_Senna_Tibbers_DrMundo_122335',
    r: ['DA_19_Ahri'],
  };
  const token = await ShareState.encode(state);
  assert.deepEqual(await ShareState.decode(token), state);
  SavedSearches.upsert(savedStorage, { name: 'Set 19 board', token }, 1);
  const restored = await ShareState.decode(SavedSearches.load(savedStorage)[0].token);
  assert.equal(restored.set, '19');
  assert.equal(restored.collab, state.collab);
  assert.equal(SetSelection.payloadSet(restored), '19');
});
