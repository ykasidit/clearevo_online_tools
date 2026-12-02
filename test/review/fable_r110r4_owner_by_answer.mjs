// BatRay by ClearEvo.com - review test (Fable, round 4 of 0.9.110): a viewer that joins another viewer's running stream becomes its owner and its Close stops it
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
// H1. Round 3's G2 fix: "only the tab that asked for a stream may stop it" (tvAskedId, set when this tab's start is
// answered "on"). But the reader answers a start for a stream that is ALREADY running with the same "on" (act
// 'answer'), so a viewer that only joins somebody else's stream is recorded as its owner. The page normally avoids
// asking ("already running: nothing to ask") - but stopTvViaReader() sets tvRemote = null also when it only closes
// the card here, and until the reader's next repeat (up to 30 s) the viewer has forgotten the stream: a Start in
// that window asks the reader, gets viewer A's stream back, and setAsked(id) makes it "ours". The next Close (or the
// sunk toolbar button) sends the reader a stop and viewer A's TV goes dark - G2 again, by Close -> Start -> Close.
// The same hole: a Start while this phone's socket reopens, or right at page open, before the retained message.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=r4ownbyanswer');
await c.evalJs(`sessionStorage.removeItem('batray_tv_asked'); 1`);
const ID = 'startedByViewerA000000';
const on = (x = '') => `{ on: true, id: '${ID}', by: 'viewer', segs: 40, queue: 0, dropped: 0, episodes: 0, error: ''${x} }`;
// viewer A started the stream; this viewer (B) only hears the reader's broadcast
await c.evalJs(`window.__tvMsg(${on()})`); await sleep(500);
await c.evalJs(`document.getElementById('tvClose').click(); 1`); await sleep(500);
const s1 = await c.evalJs(`(async () => ({ ui: window.__batrayTest.tvUiState().phase, reqs: await window.__reqs(), other: window.__batrayTest.logLines().some((l) => /another viewer asked for this stream/.test(l)) }))()`);
c.check('setup: Close on another viewer\'s stream only closes the card here (G2 fix)', s1.ui === 'off' && s1.reqs.length === 0 && s1.other, s1);
// B changes its mind a few seconds later (before the reader's next 30 s repeat): Show on TV, Start
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(600);
const reqs = await c.evalJs(`window.__reqs()`);
const start = reqs.find((r) => r.act === 'start');
if (start) {                                                                // the reader: the stream is running -> 'answer' with the stream as it is
  await c.evalJs(`window.__tvMsg(${on(`, nonce: '${start.nonce}', why: ''`)})`); await sleep(700);
}
const s2 = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, now: window.__batrayTest.tvNow() && window.__batrayTest.tvNow().id })`);
c.check('setup: B sees the running stream again (the same id - nothing new was started for B)', s2.ui === 'on' && s2.now === ID, { s2, asked: !!start });
await c.evalJs(`document.getElementById('tvClose').click(); 1`); await sleep(700);
const after = await c.evalJs(`window.__reqs()`);
c.check('Close on B after joining viewer A\'s running stream does not tell the reader to stop it', !after.some((r) => r.act === 'stop'), after);
await c.evalJs(`sessionStorage.removeItem('batray_tv_asked'); 1`);
c.done('fable r110r4 owner-by-answer test');
