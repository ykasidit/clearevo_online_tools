// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): the idle stop of a viewer-started stream is defeated by the reader's own preview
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
// F1. A stream a viewer started must stop "after 3 min with no TV on it" (README 0.9.110; tvIdleDecision: a TV is
// `subs > 0` or `pullAgeS <= 120`). The relay sets lastPull on EVERY GET of index.m3u8 (relay src/lib.rs, the
// index.m3u8 arm: `st.put("lastPull", Date::now())`), whoever asks. On the reader (Chrome on Android plays HLS)
// the TV card opens by itself when a viewer starts the stream and its preview <video> loads that very playlist and
// keeps reloading it, as every live HLS player does. So pullAgeS stays at a few seconds for as long as the reader
// page runs, and the reader draws, encodes and uploads 1080p for good after ONE viewer tap - even when that viewer
// left and no TV was ever connected. (The asking viewer's own preview pulls the playlist the same way.)
// The test: Chrome's HLS support is switched on for the page (as on Android), a viewer's request starts the
// stream, and the reader page itself must not make a request the relay counts as a TV: a GET of the plain
// playlist URL. Then the decision is replayed with what the relay would report.
import { connect, FAKE_RELAY, openReader, sleep, BASE } from './fable_r110_lib.mjs';
import { tvReqState, tvIdleDecision, TV_IDLE_MS } from '../../public/batray/tv-logic.js';

const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : cpt.call(this, t); };   // as Chrome on Android`);
await openReader(c, '&n=idle');
await c.evalJs(`window.__req('start', 'idle1')`);
let st = null;
for (let i = 0; i < 40; i++) { await sleep(500); st = await c.evalJs(`window.__batrayTest.tvState()`); if (st && st.segs >= 5) break; }
const req = await c.evalJs(`window.__batrayTest.tvReq()`);
c.check('setup: a viewer\'s request started the reader\'s stream and segments are going up', !!st && st.live && st.segs >= 5 && req.by === 'viewer', { st, req });
await sleep(1500);
const playlist = `${BASE}/batray/api/tv/${st ? st.id : '?'}/index.m3u8`;
const pulls = c.events.filter((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url === playlist && e.params.request.method === 'GET').length;
const src = await c.evalJs(`document.getElementById('tvVideo').getAttribute('src')`);
c.check('the reader page does not pull its own viewer-started stream the way a TV does (a GET of the plain playlist sets the relay\'s lastPull)', pulls === 0 && src !== playlist, { pulls, previewSrc: src });

// the consequence, with the relay's own rule: a playlist pulled every few seconds reports pullAgeS of a few seconds
const rs = tvReqState(); rs.by = 'viewer'; rs.startedAt = 0;
let stopped = false;
for (let t = 0; t <= 24 * 3600e3 && !stopped; t += 5000) stopped = tvIdleDecision(rs, { running: true, subs: 0, pullAgeS: pulls > 0 ? 3 : null, now: t }) === 'stop';
c.check(`a viewer-started stream with no TV on it stops (within ${TV_IDLE_MS / 60000} min; replayed for a day with the pulls this page makes)`, stopped, { stoppedWithinADay: stopped, readerPreviewPulls: pulls });
await c.evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);
c.done('fable r110 idle/preview test');
