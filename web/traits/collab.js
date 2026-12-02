(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Collab = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  function validGroup(groups, id) {
    return typeof id === 'string' ? groups?.find(group => group.id === id) || null : null;
  }

  function applyCollabGroup(data, groupId) {
    const group = validGroup(data?.collabGroups, groupId);
    if (!group || data?.set !== 'set19') return data;
    const members = new Set(group.champions);
    return {
      ...data,
      champions: data.champions.map(champion => members.has(champion.key)
        && !champion.traits.includes('Collab')
        ? { ...champion, traits: [...champion.traits, 'Collab'] }
        : champion),
    };
  }

  function matchingGroups(groups, championKeys) {
    const selected = new Set(championKeys || []);
    return (groups || []).filter(group => [...selected].every(key => group.champions.includes(key)));
  }

  function fromSearch(search, data) {
    const params = new URLSearchParams(search || '');
    if (params.get('set') === '18' || data?.set !== 'set19') return null;
    return validGroup(data?.collabGroups, params.get('collab'))?.id || null;
  }

  return { applyCollabGroup, fromSearch, matchingGroups, validGroup };
});
