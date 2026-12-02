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

async function requireUnit(session, key, starLevel = null) {
  await session.cdp.evaluate(`document.querySelector('.u[data-key="${key}"]').click()`);
  await waitFor(() => session.cdp.evaluate('!!document.querySelector(".sheetwrap.show")'));
  await session.cdp.evaluate('document.querySelector(".sheetfoot [data-act=req]").click()');
  await waitFor(() => session.cdp.evaluate(
    '!!document.querySelector(".sheetbody .starcontrols")'));
  if (starLevel !== null) {
    await session.cdp.evaluate(`document.querySelector(
      '.sheetbody [data-star-unit="${key}"][data-stars="${starLevel}"]').click()`);
  }
}

async function closeSheet(session) {
  await session.cdp.evaluate('document.querySelector(".sheetx").click()');
  await waitFor(() => session.cdp.evaluate('!document.querySelector(".sheetwrap.show")'));
}

test('Set 19 K/DA stars flow from the mobile unit sheet into results and desktop trait card',
  { timeout: 180000 }, async () => {
    const session = await launchBrowser();
    try {
      await session.cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      });
      await session.cdp.call('Emulation.setTouchEmulationEnabled', {
        enabled: true, maxTouchPoints: 1,
      });
      await session.cdp.call('Page.navigate', {
        url: `http://127.0.0.1:${session.appPort}/traits/?set=19`,
      });
      await waitFor(() => session.cdp.evaluate(
        'document.getElementById("meta")?.textContent.includes("94 units")'), 60000);
      assert.equal(await session.cdp.evaluate(
        'matchMedia("(pointer: coarse)").matches'), true);

      await requireUnit(session, 'DA_19_Ahri', 3);
      await session.cdp.evaluate(`(() => {
        const body = document.querySelector('.sheetbody');
        body.scrollTop = body.scrollHeight;
      })()`);
      await waitFor(() => session.cdp.evaluate(`
        document.querySelector('.sheetbody [data-star-unit="DA_19_Ahri"][data-stars="3"]')
          ?.getAttribute('aria-pressed') === 'true'`));
      const selectorScreenshot = await saveScreenshot(session, 'tft-kda-sheet-390.png');
      const sheetLayout = await session.cdp.evaluate(`(() => ({
        visualHeight: visualViewport.height,
        starSelectorBottom: document.querySelector('.sheetbody .starcontrols').getBoundingClientRect().bottom,
        actionBottom: document.querySelector('.sheetfoot .sheetbtn').getBoundingClientRect().bottom,
      }))()`);
      assert.ok(sheetLayout.starSelectorBottom <= sheetLayout.visualHeight);
      assert.ok(sheetLayout.actionBottom <= sheetLayout.visualHeight);
      await closeSheet(session);

      await requireUnit(session, 'DA_Evelynn19');
      await closeSheet(session);
      await session.cdp.evaluate(`(() => {
        const size = document.getElementById('size');
        size.value = '2';
        size.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await waitFor(() => session.cdp.evaluate(`(() => {
        const pill = document.querySelector('#list .comp .tb[data-tk="KDA"]');
        return pill && pill.textContent.includes('5★');
      })()`), 60000);
      const board = await session.cdp.evaluate(`(() => {
        const comp = document.querySelector('#list .comp');
        const pill = comp?.querySelector('.tb[data-tk="KDA"]');
        const portrait = comp?.querySelector('.uc[data-key="DA_19_Ahri"] .starlevel');
        return {
          pill: pill?.textContent.trim(),
          portrait: portrait?.textContent,
          unitCount: comp?.querySelectorAll('.comprow.primary .uc').length,
        };
      })()`);
      assert.ok(board.pill.includes('5★ K/DA'), board.pill);
      assert.equal(board.portrait, '★★★');
      assert.equal(board.unitCount, 2);
      await session.cdp.evaluate(`document.querySelector('#list .comp').scrollIntoView({ block: 'start' })`);
      const mobileBoardScreenshot = await saveScreenshot(session, 'tft-kda-result-390.png');

      await session.cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
      });
      await session.cdp.call('Emulation.setTouchEmulationEnabled', { enabled: false });
      await session.cdp.evaluate(`showUnitCard('DA_19_Ahri', { clientX: 700, clientY: 100 })`);
      assert.equal(await session.cdp.evaluate('getComputedStyle(cardEl).pointerEvents'), 'auto');
      await session.cdp.evaluate(`document.querySelector('#card [data-stars="2"]').click()`);
      await waitFor(() => session.cdp.evaluate(`
        document.querySelector('#list .comp .tb[data-tk="KDA"]')?.textContent.includes('4★')`));
      await session.cdp.evaluate(`document.querySelector('#card [data-stars="3"]').click()`);
      await waitFor(() => session.cdp.evaluate(`
        document.querySelector('#list .comp .tb[data-tk="KDA"]')?.textContent.includes('5★')`));
      await session.cdp.evaluate('hideCard()');
      await waitFor(() => session.cdp.evaluate(`(() => {
        const card = document.getElementById('card');
        return !card || getComputedStyle(card).opacity === '0';
      })()`));
      const desktopBoardScreenshot = await saveScreenshot(session, 'tft-kda-result-1280.png');
      await session.cdp.evaluate(`showCard(traitCard('KDA'), { clientX: 700, clientY: 100 })`);
      await waitFor(() => session.cdp.evaluate(`(() => {
        const card = document.getElementById('card');
        return card?.classList.contains('show')
          && card.textContent.includes('Counts total star level of K/DA champions')
          && card.textContent.includes('3★');
      })()`));
      const desktopCardScreenshot = await saveScreenshot(session, 'tft-kda-trait-1280.png');
      assert.ok(selectorScreenshot.endsWith('tft-kda-sheet-390.png'));
      assert.ok(mobileBoardScreenshot.endsWith('tft-kda-result-390.png'));
      assert.ok(desktopBoardScreenshot.endsWith('tft-kda-result-1280.png'));
      assert.ok(desktopCardScreenshot.endsWith('tft-kda-trait-1280.png'));
    } finally {
      await session.cleanup();
    }
  });
