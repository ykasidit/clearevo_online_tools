// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): every viewer starts downloading the reader's video the moment the reader's stream is on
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
// F11. A viewer that never touched Show on TV: the reader's `tv` message "on" (live, or retained at page open)
// runs tvStarted(tvS) in tvInfoSeen - the card opens, the toolbar button sinks - and renderTv() starts the preview
// <video> on the reader's HLS playlist wherever the browser plays HLS (Chrome on Android = most viewers). From
// then on the phone downloads and decodes the 1080p stream (about 50 KB a second, ~180 MB an hour, mobile data
// included) for as long as the reader streams - also for a stream the reader's owner started for his own TV. The
// owner's reason for 0.9.110 was the viewer's phone getting warm and using 5G for the TV; and each such preview
// is one more "TV" in the relay's lastPull (F1). No tap asked for it and nothing says it is happening.
import { connect, FAKE_RELAY, openViewer, sleep, BASE } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : cpt.call(this, t); };   // as Chrome on Android`);
await openViewer(c, '&n=autoprev');
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' }, { ago: 4000 })`);   // retained: the stream was on when this viewer opened
await sleep(1500);
const playlist = `${BASE}/batray/api/tv/readerTvId000000000000/index.m3u8`;
const pulls = c.events.filter((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url.startsWith(playlist)).length;
const v = await c.evalJs(`({ remote: !!(window.__batrayTest.tvNow() && window.__batrayTest.tvNow().remote), src: document.getElementById('tvVideo').getAttribute('src'), reqs: window.__wsSent.filter((m) => m.type === 'req').length })`);
c.check('setup: the viewer knows of the reader\'s stream and asked for nothing', v.remote && v.reqs === 0, v);
c.check('a viewer that tapped nothing does not start downloading the reader\'s video', !v.src && pulls === 0, { previewSrc: v.src, playlistRequests: pulls });
c.done('fable r110 viewer-autopreview test');
