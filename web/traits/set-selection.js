(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SetSelection = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  const REGISTRY = Object.freeze({
    default: '19',
    sets: Object.freeze([
      Object.freeze({ id: '18', name: 'Set 18 · Enchanted Wilds' }),
      Object.freeze({ id: '19', name: 'Set 19 · Prismatic Tour', default: true }),
    ]),
  });
  const DEFAULT_SET = REGISTRY.default;
  const STORAGE_KEY = 'tftkit:last-set';
  const AVAILABLE = new Set(REGISTRY.sets.map(set => set.id));

  function valid(value) {
    return typeof value === 'string' && AVAILABLE.has(value) ? value : null;
  }

  function payloadSet(payload) {
    // Existing share and saved-search tokens were all created for Set 18.
    // Tokens created after coexistence carry `set`; missing values stay legacy 18.
    return valid(payload?.set) || '18';
  }

  function resolve(search, payload, storage) {
    const params = new URLSearchParams(search || '');
    const explicit = valid(params.get('set'));
    if (explicit) return explicit;
    if (payload) return payloadSet(payload);
    let remembered = null;
    try { remembered = valid(storage?.getItem(STORAGE_KEY)); } catch { /* storage may be blocked */ }
    return remembered || DEFAULT_SET;
  }

  function remember(storage, set) {
    const value = valid(set);
    if (!value) return false;
    try { storage?.setItem(STORAGE_KEY, value); } catch { return false; }
    return true;
  }

  return { DEFAULT_SET, REGISTRY, STORAGE_KEY, payloadSet, remember, resolve };
});