// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): viewers are told "stream starting, a few seconds" for up to 30 s, and their preview waits that long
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
// G6. The reader's `tv` message carries `segs`; a viewer shows "stream starting, a few seconds..." while segs < 3
// (renderTv, T.tvWarming) and starts its preview player only at segs >= 3 (tvPreviewWanted). The reader sends the
// message when the stream goes live (segs 0) and with the answer to the request (segs 0 or 1); after that tvInfoDue
// repeats it only when on / id / episodes / error / queue / dropped / by change, or after TV_INFO_EVERY_MS = 30 s -
// `segs` is not in the key. So the viewers learn that the stream has its first three segments (4 s after the start)
// up to 30 s late: the card says "starting, a few seconds" for half a minute, and the person who tapped the picture
// to play the stream (or pressed Start: the preview is armed) looks at the drawn picture until the next repeat.
import { connect, FAKE_RELAY, openReader, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openReader(c, '&n=warming');
await c.evalJs(`window.__req('start', 'warm1')`);
for (let i = 0; i < 40 && !(await c.evalJs(`!!(window.__batrayTest.tvState() && window.__batrayTest.tvState().segs >= 5)`)); i++) await sleep(500);
await sleep(1500);
const st = await c.evalJs(`(async () => { const a = await window.__tvAnswers(); return { readerSegs: window.__batrayTest.tvState().segs, n: a.length, last: a[a.length - 1] }; })()`);
c.check('setup: the reader\'s stream is up with more than three segments on the relay', st.readerSegs >= 5 && st.last && st.last.on, st);
c.check('the viewers have been told that the stream has its first three segments (their card stops saying "starting", their preview may start)', st.last && st.last.segs >= 3, st);
await c.evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);
c.done('fable r110r3 warming-30s test');
