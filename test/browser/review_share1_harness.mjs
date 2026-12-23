// Bluetooth GNSS live viewer - review_share1: the page in headless Chromium against a fake relay (shared by the review_share1_* tests)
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
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { importKey, encrypt } from '../../public/batray/live-logic.js';
const { chromium } = createRequire(import.meta.url)('playwright');

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
export const A = 'aAaAaAaAaAaAaAaAaAaAa1', B = 'bBbBbBbBbBbBbBbBbBbBb2', KEY = 'q83vEjRWeJCrze8SNFZ4kA';
export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** A state as share_logic.view_for_share sends it. */
export const view = (lat, lon, o = {}) => ({ view_v: 1, position_live: true, held_kmh: 0, send: { state: 'sending', age_s: 0.2, live: true, values_live: true, fix_word_live: true, pvt_off: '' },
  mock_line: { kind: 'sent', ago_s: 0.2 }, pos: { marker: [lat, lon], by_sys: {} }, trip: { distance_m: 120 }, sats: { list: [], stale: false }, track: { n: 0, segments: 0, last: null },
  params: { lat, lon, n_sats: 9, ANY_fix_quality: 1, mock_location_set_accuracy: 1.2, speed_kmh: 12.3, hdop: 0.9 }, ...o,
  x: { link: 'connected', source: 'bt', name: 'Garmin GLO 2', reconnect_secs: 15, recording: false, silenced: false, alarms: [], mock: { mock_send: true }, look: { app_theme: 'navy', len_unit: 'metric' }, ...(o.x || {}) } });

function frame(text) {
  const p = Buffer.from(text), n = p.length;
  return Buffer.concat([n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]), p]);
}
/** { base, publish(room, kind, v, t), page(url), end() } */
export async function start() {
  const viewers = new Map(), kept = new Map();
  const srv = http.createServer((q, res) => {
    let f = path.join(PUB, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(PUB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  });
  srv.on('upgrade', (q, sock) => {
    const room = /room\/([\w-]{22})\/ws/.exec(q.url)[1];
    const accept = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    if (!viewers.has(room)) viewers.set(room, new Set());
    viewers.get(room).add(sock);
    const k = kept.get(room);
    if (k) sock.write(frame(JSON.stringify({ type: 'd', b: k.b, slot: 'data0', ago: Date.now() - k.at })));
    sock.write(frame(JSON.stringify({ type: 'status', viewers: 1, live: true })));
    sock.on('data', () => sock.write(frame('{"type":"pong"}')));   // the viewer sends pings only
    const gone = () => viewers.get(room).delete(sock);
    sock.on('close', gone); sock.on('error', gone);
  });
  await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, locale: 'en-US' });
  await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
  return {
    base, ctx,
    async publish(room, k, v, t = Date.now()) {
      const b = Buffer.from(await encrypt(await importKey(KEY), { k, p: { id: 'gnss', name: 'Van' }, v, t })).toString('base64');
      if (k === 'gnss') kept.set(room, { b, at: Date.now() });
      for (const s of viewers.get(room) || []) s.write(frame(JSON.stringify({ type: 'd', b })));
    },
    async page(rest = []) {
      const p = await ctx.newPage();
      p.errors = []; p.on('pageerror', (e) => p.errors.push(String(e && e.stack || e)));
      await p.goto(`${base}/btgnss/?view=${A}#k=${KEY}${rest.length ? `&d=${rest.map((r) => `${r}.${KEY}`).join('~')}` : ''}`);
      return p;
    },
    async end() { await browser.close(); srv.closeAllConnections(); srv.close(); },
  };
}
/** The app's own page inside the viewer. */
export const inner = (p) => p.frames().find((f) => /\/btgnss\/app\//.test(f.url()));
export async function until(fn, ms = 8000) { const end = Date.now() + ms; for (;;) { try { if (await fn()) return true; } catch { /* a frame being loaded */ } if (Date.now() > end) return false; await sleep(100); } }
