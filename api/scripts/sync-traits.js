const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const source = path.join(root, 'web', 'traits');
const target = path.join(root, 'api', 'generated');
const files = ['search-utils.js', 'trait-count.js', 'board-score.js', 'collab.js'];

fs.mkdirSync(target, { recursive: true });
for (const file of files) {
  fs.copyFileSync(path.join(source, file), path.join(target, file));
}
for (const setId of ['18', '19']) {
  const setTarget = path.join(target, 'sets', setId);
  fs.mkdirSync(setTarget, { recursive: true });
  fs.copyFileSync(
    path.join(source, 'sets', setId, 'data.json'),
    path.join(setTarget, 'data.json'));
}
// Keep the pre-coexistence generated path as the Set 19 default for older
// consumers and tests; preview-state selects generated/sets/{id}/data.json.
fs.copyFileSync(
  path.join(source, 'sets', '19', 'data.json'),
  path.join(target, 'data.json'));
