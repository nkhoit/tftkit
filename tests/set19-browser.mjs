import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { launchBrowser, waitFor } from './browser-harness.mjs';

const screenshotDir = process.env.TMPDIR || '/tmp';

async function saveScreenshot(session, filename) {
  const result = await session.cdp.call('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  const target = path.join(screenshotDir, filename);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(result.data, 'base64'));
  console.log(`Saved ${target}`);
  return target;
}

test('Set 19 cost-seven filter works and mobile pages render',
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
        `document.querySelector('.setname')?.textContent.includes('Set 19')`));
      await session.cdp.call('Runtime.evaluate', {
        expression: `localStorage.removeItem('tftkit:last-set')`,
      });
      const home = await session.cdp.evaluate(`({
        set: document.querySelector('.setname').textContent,
        set18Tools: [...document.querySelectorAll('a.card.secondary')]
          .filter(card => /Set 18 tool/i.test(card.innerText)).length,
      })`);
      assert.match(home.set, /Set 19 · Prismatic Tour/);
      assert.equal(home.set18Tools, 2);
      const landingScreenshot = await saveScreenshot(session, 'tft19-landing-mobile.png');

      await session.cdp.call('Page.navigate', {
        url: `http://127.0.0.1:${session.appPort}/traits/`,
      });
      await waitFor(() => session.cdp.evaluate(
        `document.getElementById('meta')?.textContent.includes('94 units')`), 60000);
      const before = await session.cdp.evaluate(`({
        costs: [...document.querySelectorAll('#costs [data-cost]')]
          .map(button => Number(button.dataset.cost)),
        sevenCostUnits: document.querySelectorAll('.u[data-cost="7"]').length,
        unlockBadges: document.querySelectorAll('.u .unlockbadge').length,
      })`);
      assert.deepEqual(before.costs, [1, 2, 3, 4, 5, 7]);
      assert.equal(before.sevenCostUnits, 4);
      assert.ok(before.unlockBadges > 0);
      const after = await session.cdp.evaluate(`(() => {
        for (const button of document.querySelectorAll('#costs [data-cost]')) {
          if (button.dataset.cost !== '7' && button.classList.contains('on')) button.click();
        }
        return [...document.querySelectorAll('.u[data-key]:not(.hide)')]
          .map(unit => Number(unit.dataset.cost));
      })()`);
      assert.deepEqual(after, [7, 7, 7, 7]);
      await waitFor(() => session.cdp.evaluate(`(() => {
        const images = [...document.querySelectorAll('.u:not(.hide) img')]
          .filter(image => image.getBoundingClientRect().top < innerHeight);
        return images.length > 0 && images.every(image => image.complete);
      })()`), 30000);
      const traitScreenshot = await saveScreenshot(session, 'tft19-traits-mobile.png');
      assert.match(landingScreenshot, /tft19-landing-mobile\.png$/);
      assert.match(traitScreenshot, /tft19-traits-mobile\.png$/);
    } finally {
      await session.cleanup();
    }
  });
