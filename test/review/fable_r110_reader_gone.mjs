// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): a connected viewer keeps the reader's TV stream 'on' for good after the reader went away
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
// F2. app.js says of the reader's repeated `tv` message: "repeated while it runs: a viewer takes a silent one for
// gone" (TV_INFO_EVERY_MS 30 s, TV_INFO_STALE_MS 75 s). But the age is judged only when a message ARRIVES
// (tvInfoSeen: env.ageS of a retained message at join). A viewer that is connected when the reader stops talking -
// its tab closed or frozen, its phone died, its share stopped (publishTv returns without a publisher, so "off" is
// never sent) - never looks again: the card stays "made by the reader phone", the toolbar button stays sunk, Cast
// stays offered and would load a stream.mp4 nobody feeds. Nothing on the viewer has a clock on tvRemote.
// The test: the reader's stream is on; the relay then reports the reader's socket gone; 80 s pass (over
// TV_INFO_STALE_MS) with no `tv` message. The viewer's socket stays up (the fake relay answers its pings).
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';
import { TV_INFO_STALE_MS } from '../../public/batray/tv-logic.js';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=gone');
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' })`);
await sleep(500);
const on = await c.evalJs(`({ now: window.__batrayTest.tvNow(), ui: window.__batrayTest.tvUiState().phase })`);
c.check('setup: the viewer shows the reader\'s stream', !!on.now && on.now.remote && on.ui === 'on', on);
await c.evalJs(`window.__sock(/role=view/).push({ type: 'status', viewers: 1, live: false, gone: { ago: 1000, code: 1001, reason: '' } }); 1`);   // the reader's tab closed
const waitMs = TV_INFO_STALE_MS + 5000;
console.log(`      (waiting ${waitMs / 1000} s with no word from the reader)`);
await sleep(waitMs);
const after = await c.evalJs(`({ now: window.__batrayTest.tvNow(), ui: window.__batrayTest.tvUiState().phase, socks: window.__wsAll.filter((x) => /role=view/.test(x.url)).length, sunk: document.getElementById('tv').classList.contains('on'), stat: document.getElementById('tvStat').textContent, castShown: !document.getElementById('tvLive').hidden })`);
c.check('setup: the viewer\'s socket was never reopened (no retained message could have told it)', after.socks === 1, after.socks);
c.check(`${waitMs / 1000} s after the reader went away without a word, the viewer no longer shows its TV stream as on`, after.now === null && after.ui !== 'on' && !after.sunk, after);
c.done('fable r110 reader-gone test');
