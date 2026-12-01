import assert from 'node:assert/strict';
import test from 'node:test';

import { launchBrowser, waitFor } from './browser-harness.mjs';

test('legacy Coven route shows the Set 18 retirement notice',
  { timeout: 120000 }, async () => {
    const session = await launchBrowser();
    try {
      await session.cdp.call('Page.navigate', {
        url: `http://127.0.0.1:${session.appPort}/coven/`,
      });
      await waitFor(() => session.cdp.evaluate(
        `document.body.innerText.includes('Coven calculator retired')`));
      const page = await session.cdp.evaluate(`({
        text: document.body.innerText,
        hasLegacyCalculator: Boolean(window.CovenSim || document.querySelector('#rows')),
        home: Boolean(document.querySelector('a[href="/"]')),
      })`);
      assert.match(page.text, /This tool was for Set 18 \(Enchanted Wilds\) and has been retired/);
      assert.equal(page.hasLegacyCalculator, false);
      assert.equal(page.home, true);
    } finally {
      await session.cleanup();
    }
  });
