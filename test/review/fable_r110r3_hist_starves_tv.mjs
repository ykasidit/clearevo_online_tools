// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): while the reader sends history to a viewer, every TV segment is held 3 s and dropped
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
// G3. On the reader a TV segment goes out only while the share socket has at most TV_YIELD_BYTES = 32 KB queued
// (tvYieldDecision; else it waits 3 s and is dropped). The history transfer on the same socket (histSend) sends the
// next chunk whenever the socket has at most XFER_BACKLOG = 128 KB queued - on any uplink slower than it can produce
// chunks (about 16 KB every 20 ms) it keeps the backlog near 128 KB for as long as it runs. 128 > 32: for the whole
// transfer no TV segment is sent at all. A transfer starts whenever a viewer joins (a new device asks for up to
// 200,000 rows: minutes on a 1 Mbps uplink) and again every 10 min; the relay forgets a stream after 2 min without
// an upload and ends the Chromecast's stream.mp4, which Cast does not load again. The rule was written for the live
// readings ("the live readings go first"); a bulk transfer that parks the socket at its own threshold is not them.
// The uplink is modelled on the fake socket: bufferedAmount grows by what is sent and drains at UPLINK bytes/s.
// Needs a browser with a WebCodecs encoder (VP9 in headless Chrome is enough).
import { connect, FAKE_RELAY, openReader, sleep } from './fable_r110_lib.mjs';

const UPLINK = +(process.env.UPLINK || 125000);                             // bytes/s: a 1 Mbps uplink
const MODEL = `
  { const S = window.WebSocket, send0 = S.prototype.send;
    S.prototype.send = function (s) { this.bufferedAmount += s.length; if (s.length > 2000) { window.__bulk = (window.__bulk || 0) + s.length; return undefined; } return send0.call(this, s); };   // bulk chunks are counted, not kept
    setInterval(() => { for (const x of window.__wsAll) x.bufferedAmount = Math.max(0, x.bufferedAmount - ${UPLINK} / 20); }, 50);
    const f0 = window.fetch; window.__segPuts = 0;
    window.fetch = (u, i = {}) => { if ((i.method || '') === 'PUT' && /\\/seg\\//.test(String(u))) window.__segPuts++; return f0(u, i); }; }`;
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await c.onNewDocument(MODEL);
await openReader(c, '&n=histtv');
const T = 'window.__batrayTest';
const backend = await c.evalJs(`${T}.histState().backend`);
// three past days of one pack, values that vary like real ones (so the files do not gzip to nothing)
const seeded = await c.evalJs(`(async () => { const t = ${T}, day = t.histState().day, rows = [];
  for (let d = 1; d <= 3; d++) { const from = Date.parse(day + 'T00:00:00Z') - d * 86400000; for (let i = 0; i < 9000; i++) {
    const cells = []; for (let k = 0; k < 14; k++) cells.push(3300 + Math.floor(Math.random() * 400));
    rows.push({ p: 'n11', t: from + i * 9000, soc: Math.floor(Math.random() * 100), v: 44 + Math.random() * 13, i: Math.random() * 40 - 20, w: Math.random() * 2000 - 1000, ah: Math.random() * 200, tm: 25 + Math.random() * 10, t1: 25 + Math.random() * 10, t2: 25 + Math.random() * 10, ch: 1, ds: 1, bal: 0, err: 0, c: cells }); } }
  return t.histSeed(rows); })()`);
c.check('setup: history is stored on this reader (SQLite) and three past days are in it', backend === 'opfs' && seeded >= 0, { backend, seeded });
await c.evalJs(`${T}.startTv({ res: '1280x720' }).catch((e) => { window.__tvErr = e.message; }); 1`);
for (let i = 0; i < 40 && !(await c.evalJs(`!!(${T}.tvState() && ${T}.tvState().segs >= 3)`)); i++) await sleep(500);
const p0 = await c.evalJs(`window.__segPuts`); await sleep(6000);
const p1 = await c.evalJs(`window.__segPuts`), base = p1 - p0;
c.check('setup: with the share socket clear the reader sends about one TV segment a second', base >= 4, { base, err: await c.evalJs(`window.__tvErr || null`), tv: await c.evalJs(`${T}.tvState()`) });
// a viewer joins and asks for all of it
await c.evalJs(`(() => { const s = window.__sock(/role=pub/); s.push({ type: 'status', viewers: 1, live: true }); s.push({ type: 'hist-req', from: 'viewerH', have: [] }); return 1; })()`);
for (let i = 0; i < 40 && !(await c.logs('/history: sending/')).length; i++) await sleep(250);
await sleep(1500);                                                           // the socket has filled up to the transfer's own threshold
const q0 = await c.evalJs(`({ puts: window.__segPuts, dropped: ${T}.tvState().dropped, bulk: window.__bulk || 0 })`);
const backlogs = [];
for (let i = 0; i < 12; i++) { await sleep(1000); backlogs.push(await c.evalJs(`Math.round(window.__sock(/role=pub/).bufferedAmount / 1024)`)); }
const q1 = await c.evalJs(`({ puts: window.__segPuts, dropped: ${T}.tvState().dropped, bulk: window.__bulk || 0, running: !!(${T}.histState().xfer), lines: ${T}.logLines().filter((l) => /using the uplink|history: sending/.test(l)).slice(-3) })`);
console.log(`uplink ${UPLINK} B/s; 12 s of transfer: ${Math.round((q1.bulk - q0.bulk) / 1024)} KB of history sent, socket backlog (KB) ${backlogs.join(' ')}; TV segments sent ${q1.puts - q0.puts} (${base} in 6 s before), dropped ${q1.dropped - q0.dropped}`);
c.check('setup: the transfer ran through the whole 12 s window', q1.running && q1.bulk - q0.bulk > 6 * UPLINK, q1);
c.check('during a history transfer the TV still gets segments (at least one every 3 s)', q1.puts - q0.puts >= 4, { sent: q1.puts - q0.puts, dropped: q1.dropped - q0.dropped, backlogKB: backlogs });
await c.evalJs(`${T}.stopTv('test'); 1`); await sleep(500);
c.done('fable r110r3 hist-starves-tv test');
