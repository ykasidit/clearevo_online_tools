// BatRay by ClearEvo.com - review test (Fable, round 5 of 0.9.110): the reader's socket reopens while it starts a viewer's stream - the asker never becomes its owner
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
// K1. Round 4 made ownership the reader's word: the answer to the request that started a stream says `started`, and
// only then does the asking tab keep { id, of } and may stop the stream. That answer is ONE message, sent when the
// start has finished (codec probes + POST /tv: seconds on a phone's uplink). Publisher.publish() drops a message
// while the share socket is down, and the reader's socket does reopen (a Wi-Fi blink, a half-open socket closed by
// the 30 s ping rule, a resume): the answer is lost, and what the reader says when the socket is back is the plain
// announcement ("on", no nonce, no `started`). The viewer's ask is settled by that announcement - the card opens,
// "the reader phone makes the TV stream" - but the tab is not the owner: its Close (or the sunk toolbar button)
// says "another viewer tab or phone asked for this TV stream" and sends nothing. The person who started the stream
// cannot stop it; it runs until the TV is switched off (+3 min) or someone walks to the reader.
// The reader itself still knows (tvReqS.startNonce) and would stop for this request's nonce.
// Both sides are the real page here (fable_r110r5_lib.mjs): the test passes with any fix that lets the asker stop
// the stream it started - the reader saying whose stream it is in every "on" (or again on socket-up), or the viewer
// naming its own start in the stop and leaving the verdict to the reader.
import { openReaderTab, openViewerTab, bridge, checker, sleep } from './fable_r110r5_lib.mjs';

const { check, done } = checker();
const r = await openReaderTab('&n=r5answerlost');
const a = await openViewerTab(r.link, 'A');
const br = bridge(r, [a]);
await br.join(a); await sleep(1500);
const tvOf = (c) => c.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, id: n ? n.id : null, by: n ? n.by : null, live: !!(n && n.live) }; })()`);
await r.evalJs(`window.__tvPostMs = 3000; 1`);                              // the relay takes 3 s to make the stream (a slow uplink)
await a.click('tv'); await sleep(300); await a.click('tvStart'); await sleep(700);
const asked = await r.logs('/a viewer asked to start the TV stream -> start/');
check('setup: the reader starts the stream this viewer asked for', asked.length === 1, asked);
const BLIP = process.env.BLIP !== '0';                                      // control: BLIP=0 (no socket drop) passes on 078d982
if (BLIP) await r.evalJs(`window.__sockOf(/role=pub/).close(1006, 'wifi blink'); 1`);   // the reader's share socket drops; its loop reopens it in 4 s
await sleep(9000);
const r1 = await tvOf(r), a1 = await tvOf(a);
check('setup: the reader made the stream for the viewer and is back in the room', r1.live && r1.by === 'viewer' && (await r.logs('/socket open \\(pub\\)/')).length >= (BLIP ? 2 : 1), r1);
check('setup: the viewer that asked shows it ("the reader phone makes the TV stream")', a1.ui === 'on' && a1.id === r1.id, a1);
await a.click('tvClose'); await sleep(3000);                               // the person who started it stops it
const r2 = await tvOf(r), aLog = await a.logs('/tv: (close|another viewer|asked the reader to stop|the reader stopped)/');
check('Close on the viewer that started the stream stops it on the reader', !r2.live && r2.ui === 'off', { reader: r2, viewerLog: aLog.map((l) => l.slice(14)) });
const toast = await a.evalJs(`document.getElementById('toast').textContent`);
check('the person who started it is not told that another viewer did', !/another viewer/.test(toast), toast);
await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.close(); await a.close();
done('fable r110r5 answer-lost test');
