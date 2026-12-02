(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TraitCount = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  function normalizeStars(value) {
    return Number.isInteger(value) && value >= 1 && value <= 3 ? value : null;
  }

  function unitContribution(trait, champion, stars) {
    if (trait?.countBy === 'stars') {
      return normalizeStars(stars?.[champion.key]) || 2;
    }
    return (champion?.traitPoints || {})[trait?.key] || 1;
  }

  function unitTraitPoints(champion, traits, stars) {
    const result = new Map();
    for (const key of champion.traits || []) {
      const trait = traits[key];
      if (trait) result.set(key, unitContribution(trait, champion, stars));
    }
    return result;
  }

  function emblemContribution() {
    // TODO: K/DA emblem star semantics are unverified; retain current +1 behavior.
    return 1;
  }

  return { emblemContribution, normalizeStars, unitContribution, unitTraitPoints };
});
