// BatRay by ClearEvo.com - review test (Fable, round 4 of 0.9.110): a stream a viewer asked for starts the stream player on the unattended reader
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
// H3. Round 2's F11: "a viewer that tapped nothing downloads no video" - the reader's stream on a viewer shows the
// picture drawn on that phone until the person asks for the player there. The reader itself is not held to it: a
// stream started by a viewer's request (nobody is at the reader - that is the point of 0.9.110) runs startTv()'s
// own-stream path, which opens the TV card and starts the preview <video> on the stream's HLS playlist wherever
// the browser plays HLS (Chrome on Android = every reader). The old phone that already draws, encodes and uploads
// the picture now also downloads every segment back from the relay and decodes it, for as long as a TV is on the
// stream (hours or days for a TV dashboard) - on the uplink / Wi-Fi it shares with the live readings, with nobody
// looking. A stream the reader's own person starts is another matter (the person is there): this test asks from a
// viewer only.
import { connect, FAKE_RELAY, openReader, sleep, BASE } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : cpt.call(this, t); };   // as Chrome on Android`);
await openReader(c, '&n=r4readerpreview');
await c.evalJs(`window.__req('start', 'r4preview01')`);
let st = null;
for (let i = 0; i < 40; i++) { await sleep(500); st = await c.evalJs(`window.__batrayTest.tvState()`); if (st && st.live && st.segs >= 5) break; }
c.check('setup: the reader makes the stream the viewer asked for (5 segments up)', !!(st && st.live && st.segs >= 5), st);
const by = await c.evalJs(`window.__batrayTest.tvReq().by`);
c.check('setup: it is the viewer\'s stream (nobody tapped on the reader)', by === 'viewer', by);
await sleep(1500);
const playlist = `${BASE}/batray/api/tv/${st ? st.id : '?'}/index.m3u8`;
const pulls = c.events.filter((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url.startsWith(playlist)).length;
const src = await c.evalJs(`document.getElementById('tvVideo').getAttribute('src')`);
c.check('the unattended reader does not start downloading and decoding its own stream', !src && pulls === 0, { previewSrc: src, playlistRequests: pulls });
await c.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(1500);
c.done('fable r110r4 reader-preview test');
