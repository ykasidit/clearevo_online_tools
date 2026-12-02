// BatRay by ClearEvo.com - review test (Fable, round 4 of 0.9.110): the reader's stream changes under an open card - the QR and the player stay on the dead one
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
// H4. The relay keeps only the newest `tv` message. A viewer that was away (a locked phone: Chrome freezes the page
// and it leaves the room) while the stream it showed ended and another began - the 3 min rule and a new Start from
// another device, a reader that reloaded and resumed - never sees the "off" in between: on the join the retained
// message names a NEW stream id. tvInfoSeen() swaps tvRemote and repaints the text link, but the card was built for
// the old stream: the QR code on show still encodes the old link (a TV browser that scans it opens a stream that is
// gone), and the stream player keeps its src on the old playlist (renderTv reloads it only for a new `episodes`
// count), fails, retries the same dead URL five times and stays dark. The same happens on a live id change whose
// "off" was dropped (the reader's socket down at the stop).
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : cpt.call(this, t); };   // as Chrome on Android`);
await openViewer(c, '&n=r4idchange');
const X = 'streamXstreamX00000001', Y = 'streamYstreamY00000002';
const on = (id) => `{ on: true, id: '${id}', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' }`;
await c.evalJs(`window.__tvMsg(${on(X)})`); await sleep(500);
await c.evalJs(`document.getElementById('tvLocal').click(); 1`); await sleep(400);             // the person asks for the stream player here
await c.evalJs(`document.getElementById('tvQrBtn').click(); 1`); await sleep(400);              // and shows the QR for the TV
const qr = `(() => { const q = document.getElementById('tvQr'); return q.hidden ? null : q.toDataURL(); })()`;
const a = await c.evalJs(`({ link: document.getElementById('tvLink').textContent, src: document.getElementById('tvVideo').getAttribute('src'), qr: ${qr} })`);
c.check('setup: the card shows stream X (link, player, QR)', a.link.includes(X) && !!a.src && a.src.includes(X) && !!a.qr, { link: a.link, src: a.src, qr: !!a.qr });
// away; X ends and Y begins meanwhile; back: the retained message is Y's
await c.evalJs(`window.__tvMsg(${on(Y)}, { ago: 5000 })`); await sleep(900);
const b = await c.evalJs(`({ link: document.getElementById('tvLink').textContent, src: document.getElementById('tvVideo').getAttribute('src'), qr: ${qr}, now: window.__batrayTest.tvNow().id })`);
c.check('setup: the card now names stream Y', b.now === Y && b.link.includes(Y), { now: b.now, link: b.link });
c.check('the stream player does not stay on the stream that is gone', !b.src || b.src.includes(Y), b.src);
c.check('the QR on show does not keep the old stream\'s link (hidden, or drawn again for Y)', b.qr === null || b.qr !== a.qr, { sameAsOld: b.qr === a.qr });
c.done('fable r110r4 id-change test');
