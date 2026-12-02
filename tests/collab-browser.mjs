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
    await session.cdp.evaluate(`document.querySelector('.collab-champ[data-key="${key}"]').click()`);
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
  assert.ok(await session.cdp.evaluate(
    `document.querySelectorAll('#list .comp .uc .collab-badge').length >= 3`));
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
      assert.equal(await session.cdp.evaluate(
        `document.querySelectorAll('#collabGroups .collab-group-row').length`), 40);
      assert.equal(await session.cdp.evaluate(
        `document.querySelectorAll('#collabMatches .collab-group-row').length`), 1);
      const mobileSheet = await screenshot(session, 'tft-collab-mobile-sheet.png');
      await session.cdp.evaluate(`document.getElementById('collabUseMatch').click()`);
      await waitFor(() => session.cdp.evaluate(
        `new URLSearchParams(location.search).get('collab') === ${JSON.stringify(uniqueGroup.id)}`));
      assert.ok(await session.cdp.evaluate(`document.querySelectorAll('.collab-badge').length >= 5`));
      await selectCollabBoard(session);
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
