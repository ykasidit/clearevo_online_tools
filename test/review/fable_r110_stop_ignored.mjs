// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): a viewer's Stop or Cancel soon after its Start does not stop the reader's stream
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
// F6. (a) The reader handles one request per TV_REQ_MIN_MS (2 s) and IGNORES the rest - also a stop that follows
// the start it belongs to. A viewer that taps Start, sees the stream within a second and taps Stop (or the sunk
// toolbar button) inside 2 s gets "TV stream stopped" and a closed card (stopTvViaReader says so without waiting
// for the answer), while the reader logs "-> ignore (too soon)" and goes on drawing, encoding and uploading - for
// 3 min by the idle rule, for good with F1 - and its next repeat re-opens the viewer's card (F3).
// (b) Cancel while "asking the reader phone..." (the busy toolbar button) ends the ask on the viewer only: no stop
// goes to the reader, which starts the stream for a viewer that said Cancel.
import { connect, FAKE_RELAY, openReader, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openReader(c, '&n=stop');
await c.evalJs(`window.__req('start', 's1')`);
let st = null;
for (let i = 0; i < 16; i++) { await sleep(100); st = await c.evalJs(`window.__batrayTest.tvState()`); if (st && st.live) break; }   // as soon as the viewer could see it
const t0 = Date.now();
await sleep(600);
await c.evalJs(`window.__req('stop', 's2', { of: 's1' })`);   // the asker's stop names its start (round 4, H1)
const sinceStart = Date.now() - t0;
await sleep(3500);
const after = await c.evalJs(`({ st: window.__batrayTest.tvState(), by: window.__batrayTest.tvReq().by })`);
const lines = await c.logs('/a viewer asked to stop/');
c.check('setup: the stream a viewer asked for was live when the stop came, well within 2 s of the start request', !!st && st.live && sinceStart < 1500, { st, sinceStart });
c.check('(a) the viewer\'s Stop stops the stream it started (the viewer was told "TV stream stopped")', after.st === null, { live: after.st ? after.st.live : null, by: after.by, lines });
await c.evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);

await openViewer(c, '&n=cancel&tvanswerms=6000');
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(200);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(500);
const asking = await c.evalJs(`(async () => ({ ui: window.__batrayTest.tvUiState().phase, reqs: await window.__reqs() }))()`);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(500);                 // the busy button: Cancel
const cancelled = await c.evalJs(`(async () => ({ ui: window.__batrayTest.tvUiState().phase, toast: document.getElementById('toast').textContent, reqs: await window.__reqs() }))()`);
c.check('setup: the viewer asked the reader, then Cancel ended the ask here', asking.ui === 'starting' && asking.reqs.length === 1 && asking.reqs[0].act === 'start' && cancelled.ui === 'off' && /Cancelled/.test(cancelled.toast), { asking, cancelled });
c.check('(b) Cancel also tells the reader (a stop request): the reader must not make a stream for a viewer that cancelled', cancelled.reqs.some((r) => r.act === 'stop'), cancelled.reqs);
c.done('fable r110 stop-ignored test');
