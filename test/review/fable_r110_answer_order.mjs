// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): the reader's answer arrives after its broadcast, and the viewer then takes its own start for cancelled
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
// F7. On the reader a viewer's start runs: TvStream.begin() emits "live" -> tvStateSeen -> publishTv() (on, NO
// nonce), then startTv's own publishTv() (on, no nonce), and only then tvRequest's publishTv({ nonce }). On the
// viewer the first message goes through tvInfoSeen's "a new stream" branch (tvStarted: phase 'on'); when the
// nonce answer wakes startTvViaReader it finds `tvS.phase !== 'starting'` and returns as "cancelled meanwhile".
// So in the real order the success branch never runs: no "the reader phone makes the TV stream (step 1 of 2) -
// now tap Cast to TV" toast (T.tvStartingReader), no "tv: the reader makes the TV stream" log line - the person
// who pressed Start is told nothing. batray_tv_reader.mjs passes because it pushes the nonce answer first.
import { connect, FAKE_RELAY, openReader, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openReader(c, '&n=order');
await c.evalJs(`window.__req('start', 'o1')`); await sleep(3500);
const ans = (await c.evalJs(`window.__tvAnswers()`)).filter((a) => a.on);
const firstNonce = ans.findIndex((a) => a.nonce === 'o1');
c.check('setup (the reader\'s real order): "on" is broadcast without the nonce before the answer that carries it', ans.length >= 2 && firstNonce >= 1 && !ans[0].nonce, ans.map((a) => ({ on: a.on, nonce: a.nonce })));
await c.evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);

await openViewer(c, '&n=order2&tvanswerms=6000');
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(200);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(500);
const nonce = (await c.evalJs(`window.__reqs()`))[0].nonce;
const MSG = (n) => `{ on: true, id: 'readerTvId000000000000', by: 'viewer', segs: 0, queue: 0, dropped: 0, episodes: 0, error: '', nonce: '${n}', why: '' }`;
await c.evalJs(`(async () => { await window.__tvMsg(${MSG('')}); await window.__tvMsg(${MSG('')}); await window.__tvMsg(${MSG(nonce)}); return 1; })()`);   // the reader's order
await sleep(800);
const v = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, now: window.__batrayTest.tvNow(), toast: document.getElementById('toast').textContent })`);
const said = await c.logs('/the reader makes the TV stream/');
c.check('setup: the card shows the reader\'s stream', v.ui === 'on' && !!v.now && v.now.remote, v);
c.check('the person who pressed Start is told the reader makes the stream and what to do next (toast + log line)', /reader phone makes the TV stream/.test(v.toast) && said.length === 1, { toast: v.toast, logLines: said.length });
c.done('fable r110 answer-order test');
