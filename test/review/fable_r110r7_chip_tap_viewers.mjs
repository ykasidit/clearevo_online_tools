// BatRay by ClearEvo.com - review test (Fable, round 7 of 0.9.110): a chip tap on the reader moves the TV to another pack, the viewers go on drawing the old one for up to 30 s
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
// P2 in the browser (the unit test is fable_r110r7_pack_change_silent.test.js). The reader starts its own TV stream:
// it follows the chip pressed there, and its `tv` message names that pack so every viewer's drawn picture ("drawn on
// this phone from the same readings") is of the pack the TV shows (round 6, M1). tvInfoDue does not compare the pack,
// so after a chip tap on the reader nothing is sent until the 30 s repeat: the TV shows the new pack, the viewers the
// old one.
// Both sides are the real page. The reader: "n11" (fake Web Bluetooth) and DEMO, DEMO selected, stream started there.
// The viewer (a browser without HLS: its TV picture is the drawn one) follows it. Then n11 is tapped on the reader.
// Control: NOTAP=1 (no chip tap: both pictures stay DEMO) passes.
import { bridge, checker, sleep, tab } from './fable_r110r5_lib.mjs';
import { FAKE_RELAY, BASE } from './fable_r110_lib.mjs';
import { fakeBle } from './fable_cdp.mjs';
import { OWNER_32S_CELL, AIO_32S_DEV } from '../batray_frames.js';

const TAKE = `
  window.__taken = 0;
  window.__take = () => { const out = window.__wsSent.slice(window.__taken); window.__taken = window.__wsSent.length; return out; };
  window.__sockOf = (re) => [...window.__wsAll].reverse().find((x) => re.test(x.url) && x.readyState === 1);
  window.__push = (re, m) => { const s = window.__sockOf(re); if (s) { s.push(m); return 1; } return 0; };`;
const TEXTS = `
  window.__tvTexts = { stream: [], phone: [] };
  const ft = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...a) {
    const c = this.canvas;
    if (c && !c.isConnected && c.width >= 1280 && c.height >= 720) window.__tvTexts.stream.push(String(t));
    else if (c && c.id === 'tvLocal') window.__tvTexts.phone.push(String(t));
    return ft.call(this, t, ...a);
  };`;
const { check, done } = checker();
const NOTAP = process.env.NOTAP === '1';
const RUN = Date.now().toString(36);

const r = await tab();
await r.send('Page.addScriptToEvaluateOnNewDocument', { source: (await fakeBle()) + FAKE_RELAY + TAKE + TEXTS });
await r.send('Page.navigate', { url: `${BASE}/batray/?test&n=r7chip&run=${RUN}` }); await sleep(2500);
await r.click('connectBig'); await sleep(2500);
await r.evalJs(`window.__notify([${[...AIO_32S_DEV].join(',')}]); window.__cell = [${[...OWNER_32S_CELL].join(',')}]; window.__notify(window.__cell); setInterval(() => window.__notify(window.__cell), 1000); 1`);
await sleep(1500);
await r.click('demoBtn'); await sleep(2500);                              // DEMO is the chip pressed on the reader
await r.evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); document.getElementById('share').click(); 1`); await sleep(300);
await r.click('shareGo'); await sleep(2000);
r.link = await r.evalJs(`window.__batrayTest.pubLink()`);
await r.click('tv'); await sleep(300); await r.click('tvStart'); await sleep(5000);   // the reader's own stream

const a = await tab(); a.name = 'A';
await a.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_RELAY + TAKE + TEXTS + `HTMLMediaElement.prototype.canPlayType = function () { return ''; };` });
const u = new URL(r.link);
await a.send('Page.navigate', { url: `${u.origin}${u.pathname}${u.search}&test&n=r7chipA&run=${RUN}${u.hash}` }); await sleep(2500);
const br = bridge(r, [a]);
await br.join(a); await sleep(3500);
const says = async () => {
  await r.evalJs(`window.__tvTexts.stream.length = 0; 1`); await a.evalJs(`window.__tvTexts.phone.length = 0; 1`); await sleep(3000);
  const f = (l) => [...new Set(l.filter((t) => t === 'n11' || t === 'DEMO'))];
  return { tv: f(await r.evalJs(`window.__tvTexts.stream`)), phone: f(await a.evalJs(`window.__tvTexts.phone`)) };
};
const s0 = await says();
const a0 = await a.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, by: n ? n.by : null, remote: n ? n.remote : null }; })()`);
check('setup: the reader\'s own stream shows DEMO, and the viewer\'s card draws DEMO too', a0.ui === 'on' && a0.remote === true && a0.by === 'reader' && s0.tv.join() === 'DEMO' && s0.phone.join() === 'DEMO', { a0, s0 });

if (!NOTAP) { await r.evalJs(`[...document.querySelectorAll('#packBar .pchip[data-pack]')].find((x) => x.title === 'n11').click(); 1`); await sleep(2500); }
const want = NOTAP ? 'DEMO' : 'n11';
const s1 = await says();                                                   // 2.5 .. 5.5 s after the tap
check(`${NOTAP ? 'no tap' : 'n11 tapped on the reader'}: the TV stream shows ${want}`, s1.tv.join() === want, s1);
check(`within 6 s the viewer's picture of the TV shows ${want} as well`, s1.phone.join() === want, { tvShows: s1.tv, viewerDraws: s1.phone });

await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.close(); await a.close();
done('fable r110r7 chip tap on the reader test');
