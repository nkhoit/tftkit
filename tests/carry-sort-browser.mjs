import assert from 'node:assert/strict';
import test from 'node:test';

import { launchBrowser, waitFor } from './browser-harness.mjs';

const SETUP = `(() => {
  const size = document.getElementById('size');
  size.value = '2';
  size.dispatchEvent(new Event('input', { bubbles: true }));
  setUnitState('DA_Jinx19', 1);
  setTraitReq('Hitmaker', 2);
  return true;
})()`;

const MARK_CARRY = `(() => {
  setUnitState('DA_Jinx19', 3);
  return document.getElementById('sort2').value;
})()`;

const PROBE = `(() => {
  const rows = [...document.querySelectorAll('#list .comp')];
  const units = rows.map(row => [...row.querySelectorAll('[data-key]')]
    .map(unit => unit.dataset.key));
  return {
    rows: rows.length,
    sort2: document.getElementById('sort2').value,
    status: document.getElementById('status').textContent,
    rank1: units[0] || [],
    hasMissFortune: units.some(board => board.includes('DA_MissFortune19')),
  };
})()`;

test('declaring a Set 19 carry selects stronger bodies as the tiebreak', async () => {
  const session = await launchBrowser();
  try {
    await session.cdp.call('Page.navigate', { url: `http://127.0.0.1:${session.appPort}/traits/` });
    await waitFor(async () =>
      (await session.cdp.evaluate(`document.querySelectorAll('.u[data-key]').length`)) > 0, 120000);

    await session.cdp.evaluate(SETUP);
    await waitFor(async () => {
      const state = await session.cdp.evaluate(PROBE);
      return state.rows > 0 && /optimal/.test(state.status);
    }, 120000);
    const before = await session.cdp.evaluate(PROBE);
    assert.equal(before.sort2, 'cost');

    const sort2 = await session.cdp.evaluate(MARK_CARRY);
    assert.equal(sort2, 'rich', 'declaring a carry selects strongest bodies');
    await waitFor(async () => {
      const state = await session.cdp.evaluate(PROBE);
      return state.rows > 0 && state.sort2 === 'rich'
        && /optimal/.test(state.status) && state.status !== before.status;
    }, 120000);

    const seen = await session.cdp.evaluate(PROBE);
    assert.ok(seen.hasMissFortune || seen.rank1.includes('DA_MissFortune19'),
      'the stronger 5-cost Hitmaker should appear in the rich-ranked results');
  } finally {
    await session.cleanup();
  }
});

test('a tiebreak the user picked is never overwritten', async () => {
  const session = await launchBrowser();
  try {
    await session.cdp.call('Page.navigate', { url: `http://127.0.0.1:${session.appPort}/traits/` });
    await waitFor(async () =>
      (await session.cdp.evaluate(`document.querySelectorAll('.u[data-key]').length`)) > 0, 120000);

    // The user deliberately asks for cheapest boards, then marks a carry.
    const chosen = await session.cdp.evaluate(`(() => {
      const el = document.getElementById('sort2');
      el.value = 'waste';
      el.dispatchEvent(new Event('change', { bubbles: true }));
      setUnitState('DA_Jinx19', 3);
      return el.value;
    })()`);
    assert.equal(chosen, 'waste', 'an explicit tiebreak survives declaring a carry');
  } finally {
    await session.cleanup();
  }
});
