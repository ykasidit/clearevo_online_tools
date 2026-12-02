// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): an old, unanswered ask wakes inside a newer one and starts a local stream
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
// F13. startTvViaReader waits up to TV_ANSWER_MS for ITS nonce, then checks only `tvS.phase !== 'starting'` - the
// phase, not whether this ask is still the one (`tvAsk === w`; house rule 0.9.52: after an await the first line
// re-checks ownership). An ask that never gets its nonce (the reader ignored it as "too soon" because another
// viewer asked within 2 s; the stream still shows up by the broadcast) keeps its 20 s timer. Stop, then Start
// again inside those 20 s: when the OLD wait ends it finds phase 'starting' - the new ask's - and runs the
// fallback: "the reader phone cannot make the TV stream (no answer in 20 s) - this phone makes it instead", a
// local stream, while the new request is 5 s old and the reader is about to answer it.
// Here the answer wait is 6 s (tvanswerms): ask 1 at 0 s, the broadcast at 0.5 s, Stop at 1 s, ask 2 at 4 s;
// at 7 s ask 2 is 3 s old and nothing may have been decided for it.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=staleask&tvanswerms=6000');
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(200);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(500);          // ask 1 (never answered under its nonce)
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000000', by: 'viewer', segs: 2, queue: 0, dropped: 0, episodes: 0, error: '' })`); await sleep(500);
const s1 = await c.evalJs(`window.__batrayTest.tvUiState().phase`);
await c.evalJs(`document.getElementById('tvStop').click(); 1`); await sleep(300);
await c.evalJs(`window.__tvMsg({ on: false, id: null })`); await sleep(2700);                 // the reader stopped it
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(3000);           // ask 2 at ~4 s; now ~7 s: ask 1's wait has ended
const r = await c.evalJs(`(async () => ({ reqs: (await window.__reqs()).map((x) => x.act), ui: window.__batrayTest.tvUiState().phase, local: window.__batrayTest.tvState(), posts: window.__tvPosts, toast: document.getElementById('toast').textContent }))()`);
const fell = await c.logs('/cannot make the TV stream \\(timeout\\)/');
// round 4 (H1): ask 1 got no answer under its nonce, so this tab never learned that it started the stream: its Stop only
// closes the card (no stop request) - the reader stops a stream only for the request that started it.
c.check('setup: ask 1, the stream by broadcast, Stop, ask 2', s1 === 'on' && /^start,(stop,)?start$/.test(r.reqs.join()), { s1, reqs: r.reqs });
c.check('3 s into the second ask nothing has timed out: no local stream, no "no answer in 20 s"', r.local === null && r.posts === 0 && fell.length === 0 && r.ui === 'starting', { ui: r.ui, localStream: !!r.local, relayStreamsMade: r.posts, toast: r.toast, log: fell });
await c.evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);
c.done('fable r110 stale-ask test');
