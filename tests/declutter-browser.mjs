import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { launchBrowser, waitFor } from './browser-harness.mjs';

const require = createRequire(import.meta.url);
const { encode } = require('../web/traits/share-state.js');
const legacyToken = await encode({
  v: 2,
  set: '19',
  l: 3,
  r: ['DA_Jinx19'],
  cy: ['DA_Jinx19'],
});

async function openTraits(session, query = '') {
  await session.cdp.call('Page.navigate', {
    url: `http://127.0.0.1:${session.appPort}/traits/${query}`,
  });
  await waitFor(() => session.cdp.evaluate(
    `document.getElementById('meta')?.textContent.includes('94 units')`), 60000);
}

test('Trait Explorer removes carries and experimental search while restoring legacy carries as required',
  { timeout: 180000 }, async () => {
    const session = await launchBrowser();
    try {
      await openTraits(session);
      await waitFor(() => session.cdp.evaluate(
        `document.querySelector('#list .comp') !== null`), 60000);
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('newExperience')`), null);
      assert.equal(await session.cdp.evaluate(
        `document.querySelector('#list .comp .teamprofile') !== null`), true);
      assert.doesNotMatch(await session.cdp.evaluate(
        `document.querySelector('#list').innerText`), /no carry declared|no itemized carry/i);

      // A desktop tile tap now has only two states: none and required.
      const tapState = await session.cdp.evaluate(`(() => {
        const tile = document.querySelector('#pool .u[data-key="DA_Jinx19"]');
        tile.click();
        const required = tile.classList.contains('req');
        const hasCarryStyle = tile.classList.contains('carry');
        tile.click();
        const cleared = !tile.classList.contains('req');
        tile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        const excluded = tile.classList.contains('exc');
        tile.click();
        return {
          required,
          hasCarryStyle,
          cleared,
          excluded,
          exclusionCleared: !tile.classList.contains('exc') && !tile.classList.contains('req'),
        };
      })()`);
      assert.deepEqual(tapState, {
        required: true,
        hasCarryStyle: false,
        cleared: true,
        excluded: true,
        exclusionCleared: true,
      });

      // On touch, the detail sheet still offers Require and Exclude, but no Carry.
      await session.cdp.call('Emulation.setTouchEmulationEnabled', { enabled: true });
      await session.cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      });
      await session.cdp.evaluate(`document.querySelector('#pool .u[data-key="DA_Jinx19"]').click()`);
      await waitFor(() => session.cdp.evaluate(
        `document.querySelector('.sheetwrap.show .sheetfoot button') !== null`));
      const sheetActions = await session.cdp.evaluate(`
        [...document.querySelectorAll('.sheetwrap.show .sheetfoot button')]
          .map(button => button.textContent.trim())`);
      assert.ok(sheetActions.some(text => /^Require/.test(text)), sheetActions.join(', '));
      assert.ok(sheetActions.some(text => /^Exclude/.test(text)), sheetActions.join(', '));
      assert.ok(!sheetActions.some(text => /Carry/i.test(text)), sheetActions.join(', '));

      // Existing URL tokens that mark a carry must restore it as an ordinary
      // required unit and remain valid.
      await session.cdp.call('Emulation.clearDeviceMetricsOverride');
      await openTraits(session, `?s=${legacyToken}`);
      const legacyUrl = await session.cdp.evaluate(`(() => {
        const tile = document.querySelector('#pool .u[data-key="DA_Jinx19"]');
        return {
          required: tile.classList.contains('req'),
          carry: tile.classList.contains('carry'),
          count: document.getElementById('pickN').textContent,
        };
      })()`);
      assert.equal(legacyUrl.required, true);
      assert.equal(legacyUrl.carry, false);
      assert.match(legacyUrl.count, /1 required/);
      const rewritten = await session.cdp.evaluate(`sharedSearchState()`);
      assert.deepEqual(rewritten.r, ['DA_Jinx19']);
      assert.equal(Object.hasOwn(rewritten, 'cy'), false);

      // Saved searches use the same old share payload format.
      await session.cdp.evaluate(`localStorage.setItem('tft-saved-searches-v1', ${JSON.stringify(JSON.stringify([{
        id: 'legacy-carry', name: 'Legacy carry', token: legacyToken, updatedAt: 1,
      }]))})`);
      await openTraits(session);
      await waitFor(() => session.cdp.evaluate(
        `document.querySelector('.savedload[data-id="legacy-carry"]') !== null`));
      await session.cdp.evaluate(
        `document.querySelector('.savedload[data-id="legacy-carry"]').click()`);
      await waitFor(() => session.cdp.evaluate(
        `document.getElementById('pickN')?.textContent.includes('1 required')`));
      const legacySaved = await session.cdp.evaluate(`(() => {
        const tile = document.querySelector('#pool .u[data-key="DA_Jinx19"]');
        return { required: tile.classList.contains('req'), carry: tile.classList.contains('carry') };
      })()`);
      assert.deepEqual(legacySaved, { required: true, carry: false });
    } finally {
      await session.cleanup();
    }
  });
