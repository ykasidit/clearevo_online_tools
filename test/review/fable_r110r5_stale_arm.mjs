// BatRay by ClearEvo.com - review test (Fable, round 5 of 0.9.110): a viewer that once expanded the empty TV card gets the reader's video without a tap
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
// K2. Round 2's F11: "a viewer that tapped nothing downloads no video" - the reader's stream shows on a viewer as the
// picture drawn there, and the stream player loads only after the person asks for it on that phone (Start, a tap
// on the picture, opening the card). "Opening the card" is the summary's click handler: it arms the player
// (tvPreviewArmed = true) whenever the card is expanded by its header - also when NO stream is on. Nothing takes
// that back: remoteTvOff() and the id-change rule (round 4) reset it only for a stream that was known, and the first
// "on" of a stream leaves it as it is. So a viewer whose person once looked at the empty Show on TV card (toolbar,
// header to fold it, header to unfold it, Close - no Start) is armed for the life of the tab: hours later the
// reader's stream comes on (the reader's person, or another viewer, started it), the card opens by itself and the
// <video> pulls the stream - about the stream's bitrate again on that phone's link (5G in the owner's case), for as
// long as the card is open, with no tap for THIS stream and without the "no video is downloaded - tap it to play"
// line. Control: SKIP_LOOK=1 (the person never unfolded the card) passes on 078d982.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : cpt.call(this, t); };   // as Chrome on Android`);
await openViewer(c, `&n=r5stalearm${process.env.SKIP_LOOK === '1' ? 'ctl' : ''}&r=${Date.now()}`);   // a new query each run: the same URL would not reload
const click = (sel) => c.evalJs(`document.querySelector('${sel}').click(); 1`);
if (process.env.SKIP_LOOK !== '1') {
  // the person looks at the card while nothing is streaming: toolbar, fold, unfold, Close
  await click('#tv'); await sleep(300);
  await click('#tvPanel summary'); await sleep(300);
  await click('#tvPanel summary'); await sleep(300);
  await click('#tvClose'); await sleep(300);
}
const before = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, panelHidden: document.getElementById('tvPanel').hidden, now: window.__batrayTest.tvNow() })`);
c.check('setup: no stream, the card is closed, Start was never pressed', before.ui === 'off' && before.panelHidden && before.now === null && !(await c.logs('/tv: start ->/')).length, before);
// later the reader's stream comes on (started on the reader)
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerStreamLater00001', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' })`); await sleep(1500);
const s = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, src: document.getElementById('tvVideo').getAttribute('src'), note: document.getElementById('tvNoPreview').hidden ? '' : document.getElementById('tvNoPreview').textContent })`);
c.check('setup: the card shows the reader\'s stream', s.ui === 'on', s);
const pulls = c.events.filter((e) => e.method === 'Network.requestWillBeSent' && /readerStreamLater00001\/index\.m3u8/.test(e.params.request.url)).length;
c.check('a viewer that did nothing for this stream does not download its video', !s.src && pulls === 0, { previewSrc: s.src, playlistRequests: pulls });
c.check('... and is told that the picture is drawn here (tap to play)', /tap it to play/.test(s.note), s.note);
c.done('fable r110r5 stale-arm test');
