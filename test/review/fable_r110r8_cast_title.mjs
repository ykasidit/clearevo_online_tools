// BatRay by ClearEvo.com - review test (Fable, round 8 of 0.9.110): Cast on a viewer titles the stream with the viewer's own chip, not the pack the TV shows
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
// Q1. Round 7 fixed "Cast's media title on a viewer is `BatRay · <the viewer's own chip>`, not the stream's pack" with
// `now && now.remote && now.pack ? now.pack : active.label` in castFlow. `now` is tvNow(), and tvNow()'s object for the
// reader's stream has no `pack` field (id, url, mp4Url, segs, ... remote, by) - `now.pack` is always undefined, so the
// title is still the chip pressed on this phone. The reader's `tv` message names the pack (tvRemote.pack), the drawn
// picture on the card uses it; only the title the TV shows while it loads does not. The README says "Cast's title
// names the stream's pack".
// Here: a viewer with two packs (n11 on its screen, s-01 listed too); the reader's stream is of s-01; Cast with the
// fake library of test/browser/batray_tv.mjs. Control SAME=1: the stream is of n11 (title right by accident).
import { readFileSync } from 'node:fs';
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const src = readFileSync(new URL('../browser/batray_tv.mjs', import.meta.url), 'utf8');
const m = /const CAST_STUB = `([\s\S]*?)\n {2}1`;/.exec(src);
if (!m) throw new Error('the cast stub of batray_tv.mjs was not found');
const CAST_STUB = new Function(`return \`${m[1]}\n  1\`;`)();
const TV_PACK = process.env.SAME ? 'n11' : 's-01';

const c = await connect();
const gesture = async (expr) => { const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result.value; };
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, `&n=r8title&run=${Date.now()}`);
// a second pack of the same reader; the viewer stays on n11
await c.evalJs(`(async () => { const s = window.__sock(/role=view/);
  s.push({ type: 'd', b: await window.__enc({ k: 'data', p: { id: 'bt-s01', name: 's-01' }, t: Date.now(), v: { soc: 81, packV: 53.1, current: 2.0, power: 106, cells: [{ v: 3.3 }], cellSum: 3.3, plausible: true, variant: 'JK02_32S' } }) }); return 1; })()`);
await sleep(500);
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000000', by: 'viewer', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '', pack: '${TV_PACK}' })`); await sleep(500);
const before = await c.evalJs(`({ packs: [...document.querySelectorAll('.pchip[data-pack]')].map((b) => b.textContent.trim()), pressed: (document.querySelector('.pchip.on') || {}).textContent, now: window.__batrayTest.tvNow() })`);
c.check('setup: two packs, n11 on this screen, the reader\'s stream is on', before.packs.length === 2 && /n11/.test(before.pressed || '') && before.now && before.now.remote === true, before);
await c.evalJs(CAST_STUB);
await gesture(`document.getElementById('tvCast').click(); 1`);
let loads = [];
for (let i = 0; i < 40 && !loads.length; i++) { await sleep(300); loads = await c.evalJs(`window.__castLoads`); }
c.check('setup: the stream was sent to the TV', loads.length === 1 && /stream\.mp4$/.test(loads[0].url), loads);
c.check(`the title the TV gets names the pack the stream shows (${TV_PACK})`, loads.length === 1 && loads[0].title === `BatRay · ${TV_PACK}`, loads[0] && loads[0].title);
await c.evalJs(`(() => { const x = [...document.querySelectorAll('#sheet [data-act]')].find((b) => b.dataset.act === 'cancel' || b.dataset.act === 'ok'); if (x) x.click(); return 1; })()`);
c.done('fable r110r8 cast-title test');
