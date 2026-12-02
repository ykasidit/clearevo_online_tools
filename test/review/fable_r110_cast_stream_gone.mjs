// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): the reader's stream ends while the TV list is open: Cast fails with a raw TypeError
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
// F10. castToTv checks `tvNow()` at the tap only. The picker has no time limit (budget: false), and since 0.9.110
// the stream under a viewer's Cast is the READER's: it can end at any moment the viewer does not control (the
// reader stops it, its 3 min idle stop - likely exactly now, nobody is on the stream while the person picks a TV -
// or a `tv` "off"). When the person then picks the TV, castFlow builds `new MediaInfo(tvNow().mp4Url, ...)` with
// tvNow() === null: a TypeError, shown to the person as "cast failed: Cannot read properties of null (reading
// 'mp4Url')" in the hint and a 9 s toast, with a cast session left open on the TV showing nothing.
// The cast library is the fake of test/browser/batray_tv.mjs (its picker can hang until released).
import { readFileSync } from 'node:fs';
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const src = readFileSync(new URL('../browser/batray_tv.mjs', import.meta.url), 'utf8');
const m = /const CAST_STUB = `([\s\S]*?)\n {2}1`;/.exec(src);
if (!m) throw new Error('the cast stub of batray_tv.mjs was not found');
const CAST_STUB = new Function(`return \`${m[1]}\n  1\`;`)();

const c = await connect();
const gesture = async (expr) => { const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result.value; };
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=castgone');
const MSG = (on) => `{ on: ${on}, id: ${on ? `'readerTvId000000000000'` : 'null'}, by: ${on ? `'viewer'` : 'null'}, segs: ${on ? 40 : 0}, queue: 0, dropped: 0, episodes: 0, error: '' }`;
await c.evalJs(`window.__tvMsg(${MSG(true)})`); await sleep(500);
await c.evalJs(CAST_STUB);
await c.evalJs(`window.__castHang = true; 1`);
await gesture(`document.getElementById('tvCast').click(); 1`);
let flow = null;
for (let i = 0; i < 30; i++) { await sleep(300); flow = await c.evalJs(`({ ...window.__batrayTest.castFlow(), req: window.__castReq })`); if (flow.phase === 'picking') break; }
c.check('setup: the TV list is open for the reader\'s stream', flow.phase === 'picking' && flow.req === 1, flow);
await c.evalJs(`window.__tvMsg(${MSG(false)})`); await sleep(500);                  // the reader's stream ended meanwhile
const gone = await c.evalJs(`window.__batrayTest.tvNow()`);
await c.evalJs(`window.__castRelease(); 1`); await sleep(1500);                     // the person picks the TV
const r = await c.evalJs(`({ toast: document.getElementById('toast').textContent, hint: document.getElementById('tvCastHint') ? document.getElementById('tvCastHint').textContent : '', loads: window.__castLoads.length })`);
const raw = await c.logs('/Cannot read properties of null/');
c.check('setup: the stream was gone when the TV was picked', gone === null, gone);
c.check('the person is told the stream ended - not a raw TypeError', !/Cannot read properties/.test(r.toast + r.hint) && raw.length === 0, { ...r, logLines: raw });
c.done('fable r110 cast-stream-gone test');
