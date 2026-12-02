import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { launchBrowser, waitFor } from './browser-harness.mjs';

const screenshotDir = process.env.TMPDIR || '/tmp';

async function screenshot(session, filename) {
  const result = await session.cdp.call('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: false,
  });
  const target = path.join(screenshotDir, filename);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(result.data, 'base64'));
  return target;
}

async function navigateTraits(session, query = '') {
  await session.cdp.call('Page.navigate', {
    url: `http://127.0.0.1:${session.appPort}/traits/${query}`,
  });
  await waitFor(() => session.cdp.evaluate(
    `Boolean(document.getElementById('meta')?.textContent.match(/\\d+ units/))`), 60000);
}

async function unitCount(session) {
  return session.cdp.evaluate(
    `Number(document.getElementById('meta').textContent.match(/\\d+ units/)[0].split(' ')[0])`);
}

async function waitVisiblePortraits(session) {
  await waitFor(() => session.cdp.evaluate(`(() => {
    const images = [...document.querySelectorAll('.u:not(.hide) img')]
      .filter(image => image.getBoundingClientRect().top < innerHeight);
    return images.length > 0 && images.every(image => image.complete && image.naturalWidth > 0);
  })()`), 30000);
}

test('Set selector defaults, persists, honors URLs, and drops other-set selections',
  { timeout: 180000 }, async () => {
    const session = await launchBrowser();
    try {
      await session.cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      });
      await session.cdp.call('Page.navigate', {
        url: `http://127.0.0.1:${session.appPort}/`,
      });
      await waitFor(() => session.cdp.evaluate(
        `document.querySelector('a.card.featured')?.textContent.includes('Set 19 default')`));
      await session.cdp.call('Runtime.evaluate', {
        expression: `localStorage.removeItem('tftkit:last-set')`,
      });
      const landing = await screenshot(session, 'tft-coexist-landing.png');

      await navigateTraits(session);
      assert.equal(await unitCount(session), 94);
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('setSelector').value`), '19');
      assert.equal(await session.cdp.evaluate(
        `localStorage.getItem('tftkit:last-set')`), '19');
      assert.equal(await session.cdp.evaluate(
        `new URLSearchParams(location.search).has('set')`), false);
      await waitVisiblePortraits(session);
      const set19Shot = await screenshot(session, 'tft-coexist-traits-19.png');

      // Explicit ?set=18 wins over the remembered 19 choice.
      await navigateTraits(session, '?set=18');
      assert.equal(await unitCount(session), 73);
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('setSelector').value`), '18');
      assert.equal(await session.cdp.evaluate(
        `new URLSearchParams(location.search).get('set')`), '18');
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('meta').textContent.includes('SOURCES · SET 18')`), true);
      await waitVisiblePortraits(session);
      const set18Shot = await screenshot(session, 'tft-coexist-traits-18.png');

      const legacyState = Buffer.from(JSON.stringify({ v: 2, l: 2, r: ['Akali'] }))
        .toString('base64url');
      await navigateTraits(session, `?set=19&s=r${legacyState}`);
      assert.equal(await unitCount(session), 94, '?set must override a legacy Set 18 token');
      await navigateTraits(session, `?s=r${legacyState}`);
      assert.equal(await unitCount(session), 73, 'a legacy share token without set is Set 18');
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('pickN').textContent.includes('1 required')`), true);

      // Conversely, explicit 19 overrides a remembered 18.
      await session.cdp.call('Runtime.evaluate', {
        expression: `localStorage.setItem('tftkit:last-set', '18')`,
      });
      await navigateTraits(session, '?set=19');
      assert.equal(await unitCount(session), 94);
      assert.equal(await session.cdp.evaluate(
        `document.getElementById('setSelector').value`), '19');

      // Without a URL parameter, the last selected set is restored.
      await session.cdp.call('Runtime.evaluate', {
        expression: `localStorage.setItem('tftkit:last-set', '18')`,
      });
      await navigateTraits(session);
      assert.equal(await unitCount(session), 73);
      await waitFor(() => session.cdp.evaluate(
        `new URLSearchParams(location.search).get('set') === '18'`));

      // A set switch carries the query state, then drops champions absent from
      // the destination roster instead of leaving stale selections behind.
      await session.cdp.call('Emulation.clearDeviceMetricsOverride');
      await session.cdp.evaluate(`document.querySelector('#pool .u[data-key]').click()`);
      await waitFor(() => session.cdp.evaluate(
        `document.getElementById('pickN').textContent.includes('1 required')`));
      await session.cdp.evaluate(`(() => {
        const selector = document.getElementById('setSelector');
        selector.value = '19';
        selector.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await waitFor(() => session.cdp.evaluate(
        `location.search.includes('s=') && document.getElementById('meta')?.textContent.includes('94 units')`), 60000);
      await waitFor(() => session.cdp.evaluate(
        `document.getElementById('pickN')?.textContent.includes('0 required')`), 60000);

      assert.match(landing, /tft-coexist-landing\.png$/);
      assert.match(set19Shot, /tft-coexist-traits-19\.png$/);
      assert.match(set18Shot, /tft-coexist-traits-18\.png$/);
    } finally {
      await session.cleanup();
    }
  });
