// BatRay by ClearEvo.com - review test (Fable, round 8 of 0.9.110): a viewer that closed the reader's stream gets its video downloaded behind a card that shows no stream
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
// Q2. A viewer that tapped nothing downloads no video (0.9.110 review F11; K2: "only for a stream that is on"). The
// card's header arms the stream player when it is unfolded and `tvNow()` is truthy - but tvNow() is also truthy for a
// stream this viewer has CLOSED here: a stream started on the reader (or by another viewer) stays known after Close /
// the sunk toolbar button (`tvRemote = was`, so a Start re-opens it at once), while the card goes back to its
// "Start TV stream" state (tvS.phase 'off', #tvLive hidden). Folding and unfolding that card then sets
// tvPreviewArmed, the toggle handler calls renderTv(), and the hidden <video> gets the reader's playlist: the phone
// downloads and decodes the stream (about 90 KB a second at 1080p) with no picture, no Stop and no word on the
// screen, for as long as the reader's stream runs - one started on the reader runs until the reader stops it.
// Steps here: the reader's own stream is on (the card opens by itself) -> the sunk Show on TV button (the toast says
// "the card here is closed", the card stays in its Start state) -> tap the card's header (fold), tap it again (unfold).
// Control FOLD=0: without the two header taps nothing is loaded.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const FOLD = process.env.FOLD !== '0';
const c = await connect();
// this Chrome may or may not play HLS itself: the test is about a phone that does (Chrome on Android)
await c.onNewDocument(FAKE_RELAY + `const cpt = HTMLMediaElement.prototype.canPlayType; HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : cpt.call(this, t); };`);
await openViewer(c, `&n=r8hidden&run=${Date.now()}`);
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '', pack: 'n11' })`); await sleep(600);
const st = () => c.evalJs(`(() => { const v = document.getElementById('tvVideo'), T = window.__batrayTest; return { phase: T.tvUiState().phase, panelShown: !document.getElementById('tvPanel').hidden, open: document.getElementById('tvPanel').open, streamPartShown: !document.getElementById('tvLive').hidden, startShown: !document.getElementById('tvStart').hidden, src: v.getAttribute('src'), known: !!T.tvNow() }; })()`);
const s0 = await st();
c.check('setup: the reader\'s stream opened the card here, and no video is loaded (nothing was tapped)', s0.phase === 'on' && s0.streamPartShown && !s0.src, s0);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(500);        // the sunk toolbar button: "only the card here closes"
const s1 = await st();
c.check('setup: after the sunk button the card is back in its Start state - no stream on show - and no video is loaded', s1.phase === 'off' && !s1.streamPartShown && s1.startShown && !s1.src, s1);
if (FOLD) {
  await c.evalJs(`document.querySelector('#tvPanel summary').click(); 1`); await sleep(400);   // fold the card away
  await c.evalJs(`document.querySelector('#tvPanel summary').click(); 1`); await sleep(1200);  // ... and look at it again
}
const s2 = await st();
c.check('setup: the card still shows no stream (its Start state)', s2.phase === 'off' && !s2.streamPartShown, s2);
c.check('a card that shows no stream downloads none: the hidden stream player has no source', !s2.src, s2);
await c.evalJs(`window.__tvMsg({ on: false, id: null, by: null, segs: 0, queue: 0, dropped: 0, episodes: 0, error: '' })`); await sleep(300);
c.done('fable r110r8 hidden-player test');
