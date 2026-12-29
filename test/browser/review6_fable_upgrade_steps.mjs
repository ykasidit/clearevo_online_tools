// BatRay by ClearEvo.com - tests: review round 6 (Fable), the steps of review6_fable_upgrade.mjs
// Copyright (C) 2026 Kasidit Yusuf
//
// This program is free software; you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation; either version 2 of the License, or (at your option)
// any later version.
//
// This program is distributed in the hope that it will be useful, but WITHOUT
// ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
// FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
// more details: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
// Source: https://github.com/ykasidit/clearevo_online_tools

const BAD = /ERROR|UNHANDLED|malformed|could not be decrypted|unknown kind|failed/, HARNESS = /mem: measure failed|tv preview/;   // a plain http origin measures no memory; the pretend relay has no picture to play
const stat = (p) => p.evaluate(() => document.getElementById('stat').textContent);
const set = (p, sel, v) => p.evaluate(([s, x]) => { const el = document.querySelector(s); el.value = x; el.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
const val = (p, sel) => p.evaluate((s) => { const el = document.querySelector(s); return el ? el.value : null; }, sel);
async function share(p) { await p.evaluate(() => { document.getElementById('share').click(); }); await p.waitForTimeout(400); const reuse = await p.evaluate(() => { const c = document.getElementById('shareReuse'); return !!c && c.checked && !c.disabled; }); await p.evaluate(() => { document.getElementById('shareGo').click(); }); await p.waitForTimeout(2500); return reuse; }

/** A viewer taps Show on TV and Start: [its card's phase, whether the READER makes a stream now]. */
async function tvAsk(v, r) {
  await v.evaluate(() => { document.getElementById('tv').click(); }); await v.waitForTimeout(500);
  await v.evaluate(() => { const b = document.getElementById('tvStart'); if (b && !b.hidden) b.click(); }); await v.waitForTimeout(6000);
  return [(await v.evaluate(() => window.__batrayTest.tvUiState())).phase, !!(await r.evaluate(() => window.__batrayTest.tvNow()))];
}

export async function run(h) {
  const { check, sites, phone, Tst, logs, version, connect, read, today, yday, days, todayIds, lsOf, NEW } = h;
  const bad = async (p) => (await logs(p, BAD)).filter((l) => !HARNESS.test(l));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const R = await phone('reader', sites[0]), V1 = await phone('viewerA', sites[1]), V2 = await phone('viewerB', sites[2]);

  // ---- 0. everything on the deployed build: a reader with two days of history, its settings, an open share; two viewers ----
  let r = await R.open(`${R.base}?test`);
  const oldVer = await version(r);
  await connect(r);
  await r.evaluate(([y]) => {
    const now = Date.now(), rows = [], y0 = Date.parse(`${y}T00:00:00Z`);
    for (let i = 0; i < 1440; i += 2) rows.push({ t: y0 + i * 60000, p: 'n11', soc: 70, v: 53, i: 5, w: 260, ah: 200, tm: 30, t1: 25, t2: 26, ch: 1, ds: 1, bal: 0, err: 0, c: null });
    for (let i = 300; i >= 10; i--) rows.push({ t: now - i * 3000, p: 'n11', soc: 50 + (i % 10), v: 52.1, i: -18, w: -930, ah: 150, tm: 30, t1: 25, t2: 26, ch: 1, ds: 1, bal: 0, err: 0, c: null });
    return window.__batrayTest.histSeed(rows);
  }, [yday]);
  await set(r, '#cutoff', '23'); await set(r, '[data-val="socLow"]', '33');
  await read(r, 2);
  await share(r);
  const link = await Tst(r, 'pubLink'), u = new URL(link), view = (V) => `${V.base}${u.search}&test${u.hash}`;
  const v1 = await V1.open(view(V1)), v2 = await V2.open(view(V2));
  await read(r, 2); await v1.waitForTimeout(2500);
  const d0 = await days(r), ids0 = await todayIds(r), ls0 = await lsOf(r);
  check(/^0\.9\.\d+/.test(oldVer) && d0.startsWith(`${yday}:720:720 ${today}:`) && ids0.at(-1) === ids0.length && ls0.batray_cutoff_pct === '23' && JSON.parse(ls0.batray_alerts).rules.socLow.value === 33,
    'premise: the deployed build reads, keeps two days, its settings and shares', { oldVer, d0, ls0 });
  check(await days(v1) === d0 && await days(v2) === d0 && /viewing n11 live/.test(await stat(v1)) && /viewing n11 live/.test(await stat(v2)), 'premise: both viewers on the deployed build are live and hold the reader\'s days', [await days(v1), await days(v2), await stat(v1)]);

  // ---- 1. one viewer gets the new page: new viewer <-> old reader ----
  sites[1].root = NEW;
  await v1.reload(); await v1.waitForTimeout(3500);
  const newVer = await version(v1);
  await read(r, 2); await v1.waitForTimeout(1500);
  const d1 = await days(r);
  check(newVer !== oldVer && v1.errors.length === 0, 'the viewer runs the new page without an error', { newVer, e: v1.errors });
  check(/viewing n11 live/.test(await stat(v1)), 'new viewer, old reader: live', await stat(v1));
  check(await days(v1) === d1 && same(await todayIds(v1), await todayIds(r)), 'new viewer, old reader: the copy it held is kept and goes on, row for row', [await days(v1), d1]);
  check((await logs(v1, /receiving .* after id 0 /)).length === 0, 'new viewer, old reader: no day is fetched again from its first row', await logs(v1, /history: (receiving|got|asked)/));
  check((await bad(v1)).length === 0, 'new viewer, old reader: nothing refused or failed in the viewer\'s log', await bad(v1));
  await v1.evaluate(() => { document.querySelector('[data-go^=trendCard],[data-tab-btn=history]').click(); }); await v1.waitForTimeout(2500);
  check(await v1.evaluate(() => !document.getElementById('trendCard').hidden && !!document.querySelector('#trend canvas')), 'new viewer: the History chart is drawn from the copy it held', await v1.evaluate(() => document.getElementById('trendWaitTxt').textContent));

  check(same(await tvAsk(v1, r), ['on', true]), 'new viewer, old reader: Show on TV is made by the reader when the viewer asks', [await Tst(v1, 'tvUiState'), (await logs(v1, /tv:/)).slice(-5), (await logs(r, /tv:/)).slice(-5)]);
  await v1.evaluate(() => { document.getElementById('tvStop').click(); }); await v1.waitForTimeout(2500);
  check(!(await Tst(r, 'tvNow')), 'new viewer, old reader: its Stop ends the stream it started', (await logs(r, /tv:/)).slice(-5));

  // ---- 2. the reader gets the new page: its history, settings and link; then old viewer and new viewer ----
  sites[0].root = NEW;
  await r.reload(); await r.waitForTimeout(3500);
  check(await version(r) === newVer && r.errors.length === 0, 'the reader runs the new page without an error', { v: await version(r), e: r.errors });
  check(await days(r) === d1, 'the reader\'s stored days are all there after the update', [await days(r), d1]);
  const ls1 = await lsOf(r);
  check(ls1.batray_cutoff_pct === '23' && await val(r, '#cutoff') === '23' && await val(r, '[data-val="socLow"]') === '33', 'the reader\'s settings are as they were (cut-off 23 %, low alert at 33 %)', [ls1.batray_cutoff_pct, await val(r, '#cutoff'), await val(r, '[data-val="socLow"]'), ls1.batray_alerts]);
  await connect(r);
  const reuse = await share(r);
  check(reuse && await Tst(r, 'pubLink') === link, 'the reader shares on the link it had (the viewers keep theirs)', [reuse, await Tst(r, 'pubLink'), link]);
  const idsBefore = await todayIds(r);
  await read(r, 3); await r.waitForTimeout(13000);                           // a viewer asks for a hole 5 s after it sees one
  const ids2 = await todayIds(r);
  check(ids2.length >= idsBefore.length + 3 && ids2.slice(0, idsBefore.length).join() === idsBefore.join() && new Set(ids2).size === ids2.length && ids2.at(-1) > idsBefore.at(-1), 'the updated reader numbers today\'s rows on from where the old page stopped', { before: idsBefore.slice(-3), after: ids2.slice(-6) });
  check((await bad(r)).length === 0, 'nothing refused or failed in the updated reader\'s log', await bad(r));
  for (const [name, v] of [['old viewer', v2], ['new viewer', v1]]) {
    check(/viewing n11 live/.test(await stat(v)) && v.errors.length === 0, `${name}, new reader: live, no error`, [await stat(v), v.errors]);
    check(same(await todayIds(v), ids2), `${name}, new reader: today's copy is the reader's, row for row`, { viewer: (await todayIds(v)).slice(-6), reader: ids2.slice(-6), log: (await logs(v, /history:/)).slice(-6) });
    check((await bad(v)).length === 0, `${name}, new reader: nothing refused or failed in its log`, await bad(v));
  }

  check(same(await tvAsk(v2, r), ['on', true]), 'old viewer, new reader: Show on TV is made by the reader when the viewer asks', [await Tst(v2, 'tvUiState'), (await logs(v2, /tv:/)).slice(-5), (await logs(r, /tv:/)).slice(-5)]);
  await v2.evaluate(() => { document.getElementById('tvStop').click(); }); await v2.waitForTimeout(2500);
  check(!(await Tst(r, 'tvNow')), 'old viewer, new reader: its Stop ends the stream it started', (await logs(r, /tv:/)).slice(-5));

  // ---- 3. the reader's tab closed and BatRay opened again (a new tab takes the store over) ----
  await Tst(r, 'flushHistory'); const d2 = await days(r);
  await r.close();
  r = await R.open(`${R.base}?test`);
  check(await days(r) === d2 && r.errors.length === 0, 'opened again in a new tab: the stored days are there', [await days(r), d2, await Tst(r, 'tab')]);
  await connect(r); await read(r, 1);
  const ids3 = await todayIds(r);
  check(ids3.at(-1) > ids2.at(-1) && new Set(ids3).size === ids3.length, 'opened again: the numbering goes on', ids3.slice(-4));
}
