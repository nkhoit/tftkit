import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { launchBrowser, waitFor } from './browser-harness.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUTPUT = process.env.TMPDIR || '/tmp';
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/traits/sets/19/data.json')));
const uniqueGroup = data.collabGroups.find(group => {
  const pair = new Set(group.champions.slice(0, 2));
  return data.collabGroups.filter(candidate => [...pair].every(key => candidate.champions.includes(key))).length === 1;
});
assert.ok(uniqueGroup, 'fixture should include a pair unique to one Collab group');

async function screenshot(session, filename) {
  const result = await session.cdp.call('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: false,
  });
  const target = path.join(OUTPUT, filename);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(result.data, 'base64'));
  return target;
}

async function openTraits(session, query = '') {
  await session.cdp.call('Page.navigate', {
    url: `http://127.0.0.1:${session.appPort}/traits/${query}`,
  });
  await waitFor(() => session.cdp.evaluate(
    `document.getElementById('meta')?.textContent.includes('94 units')`), 60000);
  await waitFor(() => session.cdp.evaluate(
    `!document.getElementById('collabControl').hidden`), 30000);
}

async function showNarrowedSheet(session) {
  await session.cdp.evaluate(`document.getElementById('collabOpen').click()`);
  await waitFor(() => session.cdp.evaluate(
    `!document.getElementById('collabDialog').hidden`));
  for (const key of uniqueGroup.champions.slice(0, 2)) {
    await session.cdp.evaluate(`document.querySelector('.collab-champ[data-collab-key="${key}"]').click()`);
  }
  await waitFor(() => session.cdp.evaluate(
    `document.getElementById('collabMatchCount').textContent.startsWith('1 matching')`));
}

async function selectCollabBoard(session) {
  await session.cdp.evaluate(`(() => {
    const size = document.getElementById('size');
    size.value = '3';
    size.dispatchEvent(new Event('input', { bubbles: true }));
    for (const key of ${JSON.stringify(uniqueGroup.champions.slice(0, 3))}) {
      setUnitState(key, 1);
    }
  })()`);
  await waitFor(() => session.cdp.evaluate(`(() => {
    const card = document.querySelector('#list .comp');
    return card && [...card.querySelectorAll('.tb')].some(pill => /3\\s*Collab/.test(pill.textContent));
  })()`), 60000);
  // Result boards show Collab through the trait pill only, not as a portrait badge.
  assert.equal(await session.cdp.evaluate(
    `document.querySelectorAll('#list .comp .uc .collab-badge').length`), 0);
  await session.cdp.evaluate(`document.querySelector('#list .comp').scrollIntoView()`);
}

test('Collab group picker narrows by portraits on mobile and desktop',
  { timeout: 180000 }, async () => {
    const session = await launchBrowser();
    try {
      await session.cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      });
      await openTraits(session);
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('collabOpen').textContent.trim()`), 'Collab: not set');
      assert.equal(await session.cdp.evaluate(
        `document.querySelectorAll('.collab-badge').length`), 0);
      const mobileNone = await screenshot(session, 'tft-collab-mobile-none.png');
      await showNarrowedSheet(session);
      assert.equal(await session.cdp.evaluate(
        `document.querySelectorAll('.collab-champ').length`), 55);
      // Collab picker follows the main picker's cost grouping and colours.
      const costLook = JSON.parse(await session.cdp.evaluate(`JSON.stringify((() => {
        const heads = [...document.querySelectorAll('#collabChampions .costhdr')].map(h => h.textContent.trim());
        const mismatches = [];
        for (const btn of document.querySelectorAll('#collabChampions .collab-champ:not(.picked)')) {
          const key = btn.dataset.collabKey;
          const main = document.querySelector('#grid .u[data-key="' + key + '"], .u[data-key="' + key + '"]');
          const want = main && getComputedStyle(main).borderTopColor;
          const got = getComputedStyle(btn).borderTopColor;
          if (want && want !== got) mismatches.push(key + ':' + got + '!=' + want);
        }
        return { heads, mismatches };
      })())`));
      assert.deepEqual(costLook.heads.map(h => h.replace(/\d+$/, '').trim()),
        ['1 cost', '2 cost', '3 cost', '4 cost', '5 cost']);
      assert.deepEqual(costLook.mismatches, []);
      // Picker tiles reuse the unit-picker icons: role badge on every tile, padlock where unlockable.
      const tileIcons = JSON.parse(await session.cdp.evaluate(`JSON.stringify((() => {
        const tiles = [...document.querySelectorAll('#collabChampions .collab-champ')];
        const unlockKeys = new Set(DB.champions.filter(c => c.unlock?.desc).map(c => c.key));
        return {
          roleBadgesMissing: tiles.filter(t => !t.querySelector('.rtype')
            && portraitRoleBadge(DB.champions.find(c => c.key === t.dataset.collabKey))).length,
          lockMismatch: tiles.filter(t => !!t.querySelector('.unlockbadge') !== unlockKeys.has(t.dataset.collabKey)).length,
          groupRowRoles: document.querySelectorAll('#collabGroups .collab-group-row .uc .rtype').length > 0,
          noDataKey: tiles.every(t => !t.hasAttribute('data-key')),
        };
      })())`));
      assert.deepEqual(tileIcons, { roleBadgesMissing: 0, lockMismatch: 0, groupRowRoles: true, noDataKey: true });
      assert.equal(await session.cdp.evaluate(
        `document.querySelectorAll('#collabGroups .collab-group-row').length`), 40);
      assert.equal(await session.cdp.evaluate(
        `document.querySelectorAll('#collabMatches .collab-group-row').length`), 1);
      const mobileSheet = await screenshot(session, 'tft-collab-mobile-sheet.png');
      await session.cdp.evaluate(`document.getElementById('collabUseMatch').click()`);
      await waitFor(() => session.cdp.evaluate(
        `new URLSearchParams(location.search).get('collab') === ${JSON.stringify(uniqueGroup.id)}`));
      assert.ok(await session.cdp.evaluate(`document.querySelectorAll('.collab-badge').length >= 5`));
      // Badges sit in the portrait's top-right corner; Collab stacks under Unlock (Sona has both).
      const corner = JSON.parse(await session.cdp.evaluate(`JSON.stringify((() => {
        const card = document.querySelector('.u[data-key="DA_Sona19"]');
        const r = card.getBoundingClientRect();
        const c = card.querySelector('.collab-badge').getBoundingClientRect();
        const u = card.querySelector('.unlockbadge').getBoundingClientRect();
        return { rightGap: r.right - c.right, cLeftOfMid: c.left < r.left + r.width / 2,
          stacked: c.top >= u.bottom, sameRight: Math.abs(c.right - u.right) < 1 };
      })())`));
      assert.ok(corner.rightGap >= 0 && corner.rightGap < 8, `collab badge right gap ${corner.rightGap}`);
      assert.equal(corner.cLeftOfMid, false);
      assert.equal(corner.stacked, true);
      assert.equal(corner.sameRight, true);
      await selectCollabBoard(session);
      // Picker badges are icons: Collab uses the trait icon, Unlock a padlock.
      const icons = JSON.parse(await session.cdp.evaluate(`JSON.stringify((() => {
        const sona = document.querySelector('.u[data-key="DA_Sona19"]');
        return {
          collabImg: !!sona.querySelector('.collab-badge img[src*="Collab"]'),
          padlock: !!sona.querySelector('.unlockbadge svg'),
          text: sona.querySelector('.cornerbadges').textContent.trim(),
        };
      })())`));
      assert.deepEqual(icons, { collabImg: true, padlock: true, text: '' });
      // Result-board portraits: padlock for unlockable units, never a Collab badge.
      const boardTile = JSON.parse(await session.cdp.evaluate(`JSON.stringify((() => {
        const sona = DB.champions.find(c => c.key === 'DA_Sona19');
        const plain = DB.champions.find(c => !c.unlock && c.traits.includes('Collab') && c.key !== 'DA_Sona19');
        const a = unitPortrait(sona), b = unitPortrait(plain);
        return { sonaLock: a.includes('unlockbadge'), sonaCollab: a.includes('collab-badge'),
          plainLock: b.includes('unlockbadge'), plainCollab: b.includes('collab-badge') };
      })())`));
      assert.deepEqual(boardTile, { sonaLock: true, sonaCollab: false, plainLock: false, plainCollab: false });
      const mobileActive = await screenshot(session, 'tft-collab-mobile-active.png');

      await session.cdp.call('Emulation.clearDeviceMetricsOverride');
      await openTraits(session);
      const desktopNone = await screenshot(session, 'tft-collab-desktop-none.png');
      await showNarrowedSheet(session);
      const desktopSheet = await screenshot(session, 'tft-collab-desktop-sheet.png');
      await session.cdp.evaluate(`document.getElementById('collabUseMatch').click()`);
      await waitFor(() => session.cdp.evaluate(
        `new URLSearchParams(location.search).has('collab')`));
      await selectCollabBoard(session);
      const desktopActive = await screenshot(session, 'tft-collab-desktop-active.png');
      await session.cdp.call('Page.navigate', {
        url: `http://127.0.0.1:${session.appPort}/traits/?set=18`,
      });
      await waitFor(() => session.cdp.evaluate(
        `document.getElementById('meta')?.textContent.includes('73 units')`), 60000);
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('collabControl').hidden`), true);

      for (const file of [mobileNone, mobileSheet, mobileActive,
        desktopNone, desktopSheet, desktopActive]) assert.ok(fs.statSync(file).size > 10000);
    } finally {
      await session.cleanup();
    }
  });
