// BatRay by ClearEvo.com - review test (Fable, round 9 of 0.9.110): with a Chromecast playing, the card says "nothing has fetched the stream yet"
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
// R1. Cast loads the stream as one growing MP4 (stream.mp4, since 0.9.47): the relay counts that TV in `subs`, and
// only a GET of index.m3u8 (a TV browser, VLC) moves `pullAgeS`. tvIdleDecision knows both ("watched = subs > 0 or a
// fresh pull"). The card's status line knows only pullAgeS: renderTv() says T.tvNotPulled whenever it is null. Until
// round 2 the phone's own preview pulled the plain playlist, so an Android phone always showed "TV fetched the stream
// N s ago" (the phone itself); since the preview asks ?preview=1, a phone whose stream is playing on a Chromecast -
// the one supported TV - says "nothing has fetched the stream yet" for as long as the cast lasts. The person who
// looks at the card to see whether the TV is on the stream is told it is not.
// Here: a reader with its own stream, the relay's status says one TV is on stream.mp4 (subs 1, pullAgeS null).
// Control SUBS=0 (no TV at all: "nothing has fetched the stream yet" is true) passes.
import { connect, FAKE_RELAY, openReader, sleep } from './fable_r110_lib.mjs';

const SUBS = process.env.SUBS === undefined ? 1 : +process.env.SUBS;
const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  { const f2 = window.fetch; window.fetch = async (u, i = {}) => {
      if (/\\/batray\\/api\\/tv\\/[^/]+\\/status/.test(String(u))) return new Response(JSON.stringify({ ok: true, head: 9, segs: 9, hits: 0, pullAgeS: null, subs: ${SUBS} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return f2(u, i); }; }`);
await openReader(c, `&n=r9subs&run=${Date.now()}`);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`);
let st = null;
for (let i = 0; i < 40; i++) { await sleep(500); st = await c.evalJs(`window.__batrayTest.tvState()`); if (st && st.live && st.segs >= 3) break; }
await sleep(6500);                                                         // one status poll (every 5 s)
st = await c.evalJs(`window.__batrayTest.tvState()`);
c.check(`setup: the stream is on and the relay's status was read (subs ${SUBS}, no playlist pull)`, !!st && st.live && st.subs === SUBS && st.pullAgeS === null, st);
const stat = await c.evalJs(`document.getElementById('tvStat').textContent`);
if (SUBS > 0) c.check('with a TV on the stream (Cast: stream.mp4), the card does not say that nothing has fetched it', !/nothing has fetched the stream yet/.test(stat), stat);
else c.check('control: with no TV on the stream the card says so', /nothing has fetched the stream yet/.test(stat), stat);
await c.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
c.done('fable r110r9 cast-not-seen test');
