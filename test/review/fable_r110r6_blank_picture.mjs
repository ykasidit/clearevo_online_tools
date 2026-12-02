// BatRay by ClearEvo.com - review test (Fable, round 6 of 0.9.110): the viewer's TV picture is blank (or frozen) while the stream player is not playing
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
// M2. House rule since 0.9.50 (owner: "the local view must not just go blank"): the box shows the stream player only
// while it really plays, else the picture drawn on this phone (renderPreview / previewSource). For a stream this
// page makes, the encoder's onFrame paints that canvas every second. For the READER's stream on a viewer the canvas
// is painted by drawRemoteFrame - but only while the player is not wanted (`s.remote && !previewHls()`, in renderTv
// and in the 1 s tick). Once the player is wanted (the person started the stream here: tvPreviewArmed = true at
// once; or tapped the picture), nothing paints the canvas any more, while renderPreview goes on showing it for as
// long as the player is not playing: before the first three segments are known and buffered (every Start on Chrome
// for Android, several seconds), while it rebuffers past the grace, and for good after its five retries.
// So on a phone that plays HLS: Start TV stream on a viewer -> the card opens with an EMPTY box (the canvas was
// never drawn); tap-to-play on a joined viewer -> the picture freezes with its clock stopped.
// Here: Chrome on Android's answer to canPlayType; the fake relay has no playlist, so the player never plays (the
// state of the first seconds, and of a stream the relay dropped). Control: NOHLS=1 (a browser without HLS: the
// drawn picture is the only one) passes on 93ace80.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const NOHLS = process.env.NOHLS === '1';
const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? ${NOHLS ? "''" : "'maybe'"} : cpt.call(this, t); };
  window.__drawn = 0;                                                      // texts painted on the phone's TV picture
  const ft = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { if (this.canvas && this.canvas.id === 'tvLocal') window.__drawn++; return ft.call(this, t, ...a); };`);
const box = () => c.evalJs(`(() => { const l = document.getElementById('tvLocal'), v = document.getElementById('tvVideo');
  const d = l.getContext('2d').getImageData(0, 0, l.width, l.height).data; let lit = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 0) lit++;
  return { canvasShown: !l.hidden && l.getClientRects().length > 0, videoShown: !v.hidden, videoSrc: v.getAttribute('src'), drawn: window.__drawn, litPixels: lit, armed: document.getElementById('tvNoPreview').hidden }; })()`);

// ---- 1. the person starts the TV stream on the viewer; the reader makes it ----
await openViewer(c, `&n=r6blank${NOHLS ? 'n' : 'h'}&run=${Date.now()}`);   // a new URL every run: navigating to the same URL + fragment does not reload
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(500);
const nonce = (await c.evalJs(`window.__reqs()`)).filter((v) => v.act === 'start').map((v) => v.nonce).pop();
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000000', by: 'viewer', segs: 4, queue: 0, dropped: 0, episodes: 0, error: '', nonce: ${JSON.stringify(nonce)}, why: '', started: true })`);
await sleep(2500);
const b1 = await box();
await sleep(2500);
const b2 = await box();
const ui = await c.evalJs(`window.__batrayTest.tvUiState().phase`);
c.check('setup: the card shows the reader\'s stream; the stream player is not playing, so the drawn picture is what the box shows', ui === 'on' && b1.canvasShown && !b1.videoShown, { ui, b1 });
c.check('after Start on a viewer the box is not empty: the picture is drawn while the player has not started', b1.drawn > 0 && b1.litPixels > 0, b1);
c.check('... and it keeps being drawn (its clock moves) for as long as the player is not playing', b2.drawn > b1.drawn, { at2s: b1.drawn, at5s: b2.drawn });

// ---- 2. a viewer that joined a running stream sees the drawn picture, then taps it to play the stream ----
await c.evalJs(`window.__tvMsg({ on: false, id: null, by: null, segs: 0, queue: 0, dropped: 0, episodes: 0, error: '', nonce: '', why: 'reader', started: false })`); await sleep(500);
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000001', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '', nonce: '', why: '', started: false })`); await sleep(2500);
const j1 = await box();
c.check('setup: a joined viewer shows the drawn picture and it moves', j1.canvasShown && j1.drawn > b2.drawn, { before: b2.drawn, j1 });
await c.evalJs(`document.getElementById('tvLocal').click(); 1`); await sleep(1500);
const j2 = await box();
await sleep(3000);
const j3 = await box();
if (!NOHLS) c.check('setup: the tap asked for the stream player, and it is not playing', !!j2.videoSrc && j2.canvasShown && !j2.videoShown, j2);
c.check('after the tap the picture does not freeze while the player is not playing', j3.drawn > j2.drawn, { afterTap: j2.drawn, threeSecondsLater: j3.drawn, canvasStillShown: j3.canvasShown });
c.done('fable r110r6 blank-picture test');
