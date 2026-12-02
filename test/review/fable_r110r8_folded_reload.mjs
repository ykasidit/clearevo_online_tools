// BatRay by ClearEvo.com - review test (Fable, round 8 of 0.9.110): a folded TV card loads the stream player again by itself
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
// Q3. "Collapsing pauses and unloads the preview (the phone stops decoding, the TV stream goes on), expanding loads
// it again at the live edge" (tv-logic.js tvPreviewToggle, README 0.9.43). The toggle handler does unload it - and the
// next renderTv() loads it again into the folded card: renderTv() asks tvPreviewWanted(s, canHls, hasSrc), which
// knows nothing of the card being folded. renderTv() runs on every state of this page's own stream (about once a
// second: each upload, each status poll) and, on a viewer, on every `tv` message of the reader (a change, or the
// 30 s repeat). So the fold stops the download for under a second on the phone that makes the stream, and for at
// most 30 s on a viewer; after that the phone downloads and decodes the stream again with nothing on the screen.
// On a viewer the fold is the only way to stop the player short of Close (which, for the tab that asked, stops the
// TV stream). test/browser/batray_tv.mjs looks 200 ms after the fold, before the next state.
// Part 1: a viewer that tapped the picture of the reader's stream (the player loads), folds the card, the reader's repeat
// arrives. Part 2: a reader with its own stream, folds the card, 3 s pass. Control FOLD=0 (no fold: the player stays,
// as it should) is not a pass/fail control here; NOMSG=1 is: without a further message / state nothing reloads.
import { connect, FAKE_RELAY, openViewer, openReader, sleep } from './fable_r110_lib.mjs';

const NOMSG = process.env.NOMSG === '1';
const c = await connect();
// this Chrome may or may not play HLS itself: the test is about a phone that does (Chrome on Android)
await c.onNewDocument(FAKE_RELAY + `const cpt = HTMLMediaElement.prototype.canPlayType; HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : cpt.call(this, t); };`);
const st = () => c.evalJs(`(() => { const v = document.getElementById('tvVideo'), T = window.__batrayTest; return { phase: T.tvUiState().phase, open: document.getElementById('tvPanel').open, src: v.getAttribute('src') }; })()`);
const MSG = `{ on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '', pack: 'n11' }`;

// ---- part 1: a viewer
await openViewer(c, `&n=r8fold&run=${Date.now()}`);
await c.evalJs(`window.__tvMsg(${MSG})`); await sleep(600);
await c.evalJs(`document.getElementById('tvLocal').click(); 1`); await sleep(600);      // "tap it to play the stream itself": the player loads on this phone
const v0 = await st();
c.check('viewer, setup: a tap on the picture loaded the stream player', v0.phase === 'on' && v0.open && /index\.m3u8\?preview=1$/.test(v0.src || ''), v0);
await c.evalJs(`document.querySelector('#tvPanel summary').click(); 1`); await sleep(500);   // fold the card
const v1 = await st();
c.check('viewer, setup: folding the card unloaded the player', !v1.open && !v1.src, v1);
if (!NOMSG) { await c.evalJs(`window.__tvMsg(${MSG})`); await sleep(800); }             // the reader's 30 s repeat
const v2 = await st();
c.check('viewer: the card is still folded and the player stays unloaded after the reader\'s next message', !v2.open && !v2.src, v2);

// ---- part 2: the phone that makes the stream
await openReader(c, `&n=r8foldR&run=${Date.now()}`);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`);
let r0 = null;
for (let i = 0; i < 40; i++) { await sleep(500); r0 = await st(); if (r0.src) break; }
c.check('reader, setup: its own stream is on and the player loaded', r0.phase === 'on' && r0.open && /index\.m3u8\?preview=1$/.test(r0.src || ''), r0);
const before = (await c.logs('/tv: card collapsed/')).length;
await c.evalJs(`document.querySelector('#tvPanel summary').click(); 1`); await sleep(150);
const r1 = await st();
c.check('reader, setup: folding the card unloaded the player', !r1.open && !r1.src && (await c.logs('/tv: card collapsed -> unload/')).length === before + 1, r1);
if (!NOMSG) await sleep(3000); else await c.evalJs(`window.__batrayTest.stopTv('test')`);
const r2 = await st();
if (!NOMSG) c.check('reader: 3 s later the card is still folded and the player is still unloaded', !r2.open && !r2.src, r2);
await c.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
c.done('fable r110r8 folded-reload test');
