import assert from 'node:assert/strict';
import test from 'node:test';

import { launchBrowser, waitFor } from './browser-harness.mjs';

async function openRetiredRolls(session) {
  await session.cdp.call('Page.navigate', {
    url: `http://127.0.0.1:${session.appPort}/rolls/`,
  });
  await waitFor(() => session.cdp.evaluate(
    `document.body.innerText.includes('Set 19 shop odds not yet confirmed')`));
}

test('roll odds page clearly withholds unconfirmed Set 19 numbers',
  { timeout: 120000 }, async () => {
    const session = await launchBrowser();
    try {
      await openRetiredRolls(session);
      const text = await session.cdp.evaluate('document.body.innerText');
      assert.match(text, /Set 19 shop odds not yet confirmed/);
      assert.match(text, /does not publish Set 19 shop odds or pool sizes/);
    } finally {
      await session.cleanup();
    }
  });

test('roll odds page does not load or expose the legacy Set 18 calculator',
  { timeout: 120000 }, async () => {
    const session = await launchBrowser();
    try {
      await openRetiredRolls(session);
      const state = await session.cdp.evaluate(`({
        calculator: Boolean(window.RollOdds),
        table: Boolean(document.querySelector('.oddstable')),
        chart: Boolean(document.querySelector('#chart')),
        scripts: [...document.scripts].map(script => script.src),
      })`);
      assert.equal(state.calculator, false);
      assert.equal(state.table, false);
      assert.equal(state.chart, false);
      assert.ok(state.scripts.every(src => !/odds\\.js|app\\.js/.test(src)));
    } finally {
      await session.cleanup();
    }
  });

test('retired odds page fits a phone viewport without horizontal overflow',
  { timeout: 120000 }, async () => {
    const session = await launchBrowser();
    try {
      await session.cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      });
      await openRetiredRolls(session);
      const overflow = await session.cdp.evaluate(
        `[...document.querySelectorAll('body *')]
          .filter(element => element.getBoundingClientRect().right > window.innerWidth + 1)
          .map(element => element.tagName + '.' + element.className)`);
      assert.deepEqual(overflow, []);
    } finally {
      await session.cleanup();
    }
  });

test('retired odds page links back to the current tools',
  { timeout: 120000 }, async () => {
    const session = await launchBrowser();
    try {
      await openRetiredRolls(session);
      assert.equal(await session.cdp.evaluate(
        `Boolean(document.querySelector('a[href="/"]'))`), true);
      assert.equal(await session.cdp.evaluate(
        `Boolean(document.querySelector('a[href="/traits/"]'))`), true);
    } finally {
      await session.cleanup();
    }
  });
