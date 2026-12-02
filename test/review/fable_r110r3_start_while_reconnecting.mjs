// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): Start while the viewer's own socket is reopening makes the stream on the viewer and says the reader is offline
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
// G5. startTvViaReader: "if (!viewer || !viewer.state.live) -> this phone makes the TV stream (fallback 'offline')".
// viewer.state.live is also false for the seconds in which THIS phone's socket is reopening: after every return to
// the tab (0.45 s at best, 5 s with the countdown), after a network change, on mobile data that blinks. A Start in
// that window never asks the reader: the viewer phone draws, encodes and uploads 1080p itself (the very thing
// 0.9.110 was made to end: "the viewer's phone got warm ... over 5G") and the toast says "the reader phone cannot
// make the TV stream (it is offline)" about a reader that is online. From then on the reader's stream is ignored on
// this phone (tvInfoSeen: "if (tv) return").
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const READING = `{ soc: 57, packV: 50.3, current: -4.4, power: -221, cells: [{ v: 3.6 }], cellSum: 3.6, plausible: true, variant: 'JK02_32S' }`;
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=reconn');
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
const n0 = await c.evalJs(`window.__wsAll.length`);
// this phone's network blinks: the socket ends, the page starts its reopen countdown; the person taps Start now
await c.evalJs(`window.__sock(/role=view/).close(1006, ''); 1`); await sleep(200);
await c.evalJs(`document.getElementById('tvStart').click(); 1`);
// the socket is back a few seconds later, the reader is in the room and its readings flow
for (let i = 0; i < 100 && (await c.evalJs(`window.__wsAll.length`)) === n0; i++) await sleep(100);
await sleep(150);
await c.evalJs(`(async () => { const s = window.__sock(/role=view/); s.push({ type: 'status', viewers: 1, live: true });
  s.push({ type: 'd', b: await window.__enc({ k: 'data', p: { id: 'bt-n11', name: 'n11' }, t: Date.now(), v: ${READING} }) }); return 1; })()`);
await sleep(1500);
const st = await c.evalJs(`(async () => ({ posts: window.__tvPosts, local: !!window.__batrayTest.tvState(), reqs: await window.__reqs(), toast: document.getElementById('toast').textContent,
  lines: window.__batrayTest.logLines().filter((l) => /tv: /.test(l)).slice(-4) }))()`);
c.check('setup: the socket came back within seconds and the reader is there', (await c.evalJs(`window.__wsAll.length`)) > n0, st);
c.check('a Start during this phone\'s own reconnect does not make the video on this phone', st.posts === 0 && !st.local, st);
c.check('...and the person is not told the reader is offline', !/it is offline/.test(st.toast), st.toast);
c.check('...the reader is asked once the link is back', st.reqs.some((r) => r.act === 'start'), st.reqs);
await c.evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);
c.done('fable r110r3 start-while-reconnecting test');
