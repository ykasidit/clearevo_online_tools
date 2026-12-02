// BatRay by ClearEvo.com - review test (Fable, round 7 of 0.9.110): the TV of a pack that is not the one selected on the reader never learns the voltage cut-off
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
//
// P1. Round 6's fix (M1) lets the reader's TV stream draw the pack the asking viewer looks at, whatever chip is pressed
// on the reader: tvModel(p) for a pack that is not `active`. The learned voltage cut-off (0.9.99) is read from the
// stored history only for the pack that is shown on the page: learnDue(p) runs from renderEta(active, ...) alone. A
// pack that is not selected on the reader has no learned value for the voltage in use (or the one from the last
// time it was selected, never read again), so cutFor(p).pct is null: the TV says "learning the 46.5 V cut-off" for
// good and draws no cut-off line, while the same reader with that pack selected - and the asking viewer's own
// screen - say "≈ N h to 46.5 V cut-off" with the line. Nothing is learning it: nobody reads that pack's history.
// Both sides are the real page (fable_r110r5_lib.mjs). The reader has a JK BMS "n11" (the fake Web Bluetooth device,
// discharging at 12 A) with two stored days and one cut at 46.3 V / 33 %, and the DEMO pack, which is the chip
// pressed there; the cut-off voltage 46.5 V is set on the reader. The viewer looks at n11 and starts the TV stream.
// Every text drawn on the stream's canvas is recorded.
// Control: SAME=1 (n11 is the pack selected on the reader: its page has learned 33 %) passes on 790f384.
import { bridge, checker, sleep, tab } from './fable_r110r5_lib.mjs';
import { FAKE_RELAY, BASE } from './fable_r110_lib.mjs';
import { fakeBle } from './fable_cdp.mjs';
import { OWNER_32S_CELL, AIO_32S_DEV } from '../batray_frames.js';

const TAKE = `
  window.__taken = 0;
  window.__take = () => { const out = window.__wsSent.slice(window.__taken); window.__taken = window.__wsSent.length; return out; };
  window.__sockOf = (re) => [...window.__wsAll].reverse().find((x) => re.test(x.url) && x.readyState === 1);
  window.__push = (re, m) => { const s = window.__sockOf(re); if (s) { s.push(m); return 1; } return 0; };`;
// the texts of the stream's own canvas (never in the page), and whether a dashed line was drawn on it (the cut-off)
const TEXTS = `
  window.__tvTexts = []; window.__tvDashes = 0;
  const big = (c) => c && !c.isConnected && c.width >= 1280 && c.height >= 720;
  const ft = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { if (big(this.canvas)) window.__tvTexts.push(String(t)); return ft.call(this, t, ...a); };
  const sd = CanvasRenderingContext2D.prototype.setLineDash;
  CanvasRenderingContext2D.prototype.setLineDash = function (d) { if (big(this.canvas) && d && d.length === 2 && d[0] === d[1]) window.__tvDashes++; return sd.call(this, d); };`;
const { check, done } = checker();
const SAME = process.env.SAME === '1';
const RUN = Date.now().toString(36);

// ---- the reader: a JK BMS ("n11", discharging) and the DEMO pack; DEMO is the chip pressed there ----
const r = await tab();
await r.send('Page.addScriptToEvaluateOnNewDocument', { source: (await fakeBle()) + FAKE_RELAY + TAKE + TEXTS });
await r.send('Page.navigate', { url: `${BASE}/batray/?test&n=r7cut&run=${RUN}` }); await sleep(2500);
await r.evalJs(`localStorage.setItem('batray_cutoff_mode', 'pct'); localStorage.removeItem('batray_cutoff_v'); 1`);
await r.click('connectBig'); await sleep(2500);
// the owner's frame with the current made a 12 A discharge (bytes 158..161, mA, signed LE) and the checksum redone
const cell = [...OWNER_32S_CELL];
{ const dv = new DataView(Uint8Array.from(cell).buffer); dv.setInt32(158, -12000, true); const b = new Uint8Array(dv.buffer); let s = 0; for (let i = 0; i < 299; i++) s = (s + b[i]) & 0xff; b[299] = s; cell.splice(0, cell.length, ...b); }
await r.evalJs(`window.__notify([${[...AIO_32S_DEV].join(',')}]); window.__cell = [${cell.join(',')}]; window.__notify(window.__cell); setInterval(() => window.__notify(window.__cell), 1000); 1`);
await sleep(1500);
const d0 = await r.evalJs(`(() => { const d = window.__batrayTest.packData(); return d ? { i: d.current, soc: d.soc, remainAh: d.remainAh, nominalAh: d.nominalAh } : null; })()`);
check('setup: n11 is read and discharges', !!d0 && d0.i < -1 && d0.soc > 40, d0);
const seeded = await r.evalJs(`(async () => {
  const D = 86400000, today = Math.floor(Date.now() / D) * D, rows = [];
  for (const d of [2, 1]) for (let m = 0; m < 330; m++) rows.push({ t: today - d * D + 3600000 + m * 240000, p: 'n11', soc: 60, v: 50, i: -8 });
  const t0 = today - D + 3600000 + 330 * 240000;
  rows.push({ t: t0, p: 'n11', soc: 33, v: 46.6, i: -12 }, { t: t0 + 3000, p: 'n11', soc: 33, v: 46.3, i: -12 }, { t: t0 + 6000, p: 'n11', soc: 33, v: 47.6, i: 0 });
  return window.__batrayTest.histSeed(rows);
})()`);
await r.click('demoBtn'); await sleep(2500);                              // the second pack; it is the one selected on the reader now
const chips = (c) => c.evalJs(`[...document.querySelectorAll('#packBar .pchip[data-pack]')].map((b) => ({ id: b.dataset.pack, label: b.title, on: b.classList.contains('on') }))`);
if (SAME) { await r.evalJs(`[...document.querySelectorAll('#packBar .pchip[data-pack]')].find((x) => x.title === 'n11').click(); 1`); await sleep(500); }
// the person sets the inverter's cut-off voltage on the reader (one setting for every pack)
await r.evalJs(`{ const c = document.getElementById('cutoffV'); c.value = '46.5'; c.dispatchEvent(new Event('change')); } 1`); await sleep(2500);
const rChips = await chips(r);
check(`setup: the reader has n11 and DEMO, ${SAME ? 'n11' : 'DEMO'} selected, the cut-off is 46.5 V (${seeded} rows of n11 stored)`, rChips.length === 2 && rChips.find((x) => x.on).label === (SAME ? 'n11' : 'DEMO') && (await r.evalJs(`localStorage.getItem('batray_cutoff_mode') + ' ' + localStorage.getItem('batray_cutoff_v')`)) === 'v 46.5', rChips);
await r.evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); localStorage.removeItem('batray_tv_viewers'); document.getElementById('share').click(); 1`); await sleep(300);
await r.click('shareGo'); await sleep(2000);
r.link = await r.evalJs(`window.__batrayTest.pubLink()`);

// ---- the viewer: looks at n11 and starts the TV stream ----
const a = await tab(); a.name = 'A';
await a.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_RELAY + TAKE + `HTMLMediaElement.prototype.canPlayType = function () { return ''; };` });
const u = new URL(r.link);
await a.send('Page.navigate', { url: `${u.origin}${u.pathname}${u.search}&test&n=r7cutA&run=${RUN}${u.hash}` }); await sleep(2500);
const br = bridge(r, [a]);
await br.join(a); await sleep(2500);
await a.evalJs(`(() => { const b = [...document.querySelectorAll('#packBar .pchip[data-pack]')].find((x) => x.title === 'n11'); if (b) b.click(); return !!b; })()`); await sleep(500);
await a.click('tv'); await sleep(300); await a.click('tvStart'); await sleep(6000);
const r1 = await r.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, by: n ? n.by : null }; })()`);
check('setup: the reader makes the stream the viewer asked for', r1.by === 'viewer' && r1.ui === 'on', r1);

await r.evalJs(`window.__tvTexts.length = 0; window.__tvDashes = 0; 1`); await sleep(4000);
const texts = [...new Set(await r.evalJs(`window.__tvTexts`))], dashes = await r.evalJs(`window.__tvDashes`);
check('setup: the TV stream shows n11', texts.includes('n11') && !texts.includes('DEMO'), texts);
const eta = texts.filter((t) => /46\.5 V/.test(t));
check('the TV gives n11\'s time to go to the learned 46.5 V cut-off (the reader has two stored days of n11 and a cut at 33 %), it does not say "learning"', eta.length === 1 && /^≈ .* to 46\.5 V cut-off$/.test(eta[0]), { tvSays: eta, selectedOnReader: rChips.find((x) => x.on).label });
check('the TV picture has the cut-off line on the battery', dashes > 0, { dashedLinesDrawn: dashes });

await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.evalJs(`document.getElementById('cutModePct').click(); 1`);
await r.close(); await a.close();
done('fable r110r7 cut-off of another pack test');
