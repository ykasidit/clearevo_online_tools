// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): a request that arrives while the reader's stream is starting is answered 'not on'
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
// F5. tvRequest() gives tvReqDecision `running: !!tv`. `tv` is set before `await t.start()` (codec probes + the
// relay's POST /tv, up to 15 s on a slow link), so a second request in that window - another viewer, or the same
// one asking again, or any viewer while the reader's own Start is in flight - gets act 'answer' and
// publishTv({ nonce }) describes a stream that is not live yet: { on: false, why: '' }. The asking viewer reads
// that as `a.why || 'failed'`: "the reader phone cannot make the TV stream (it failed there) - this phone makes it
// instead", starts drawing / encoding / uploading its own stream and from then on ignores the reader's (tvInfoSeen
// returns while `tv` is set) - which comes up a moment later. Two streams, a false sentence, the warm phone again.
// The test: the relay answers POST /tv after 4 s; request a1, then a2 2.3 s later (past the 2 s request spacing).
import { connect, FAKE_RELAY, openReader, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openReader(c, '&n=race');
await c.evalJs(`window.__tvPostMs = 4000; window.__req('start', 'a1')`);
await sleep(2300);
const mid = await c.evalJs(`({ st: window.__batrayTest.tvState(), ui: window.__batrayTest.tvUiState().phase })`);
await c.evalJs(`window.__req('start', 'a2')`);
await sleep(700);
const early = (await c.evalJs(`window.__tvAnswers()`)).filter((a) => a.nonce === 'a2');
c.check('setup: the second request arrives while the reader\'s stream is still starting', mid.ui === 'starting' && mid.st && mid.st.live === false, mid);
c.check('the second request is not answered "not on" (which the viewer takes for "it failed there" and makes its own stream)', !early.some((a) => a.on === false), early);
await sleep(4000);
const late = await c.evalJs(`({ st: window.__batrayTest.tvState(), posts: window.__tvPosts })`);
const a2 = (await c.evalJs(`window.__tvAnswers()`)).filter((a) => a.nonce === 'a2');
c.check('setup: the reader\'s one stream did come up', !!late.st && late.st.live && late.posts === 1, late);
c.check('...and the second viewer learns of it under its own nonce (not only by the broadcast)', a2.some((a) => a.on === true), a2);
await c.evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);
c.done('fable r110 start-race test');
