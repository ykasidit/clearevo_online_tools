// Bluetooth GNSS live viewer by ClearEvo.com - the real page in headless Chrome against a fake relay (tests)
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
// Self-contained: serves public/ and the room protocol subset of the BatRay relay (room.rs: a viewer socket, the
// retained slots with their age, a publisher's "d" fanned out, status, pong) on one port, starts its own Chrome and
// drives the page over CDP. The phones are this script: they seal with live-logic.js (as the app's engine does,
// cross-checked in test/btgnss_share_vectors.test.js) and one retained message is the engine's own sealed bytes
// (rust/engine/fixtures/share/rust_sealed.json). Run: node test/browser/btgnss_viewer.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { importKey, encrypt } from '../../public/batray/live-logic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const VEC = JSON.parse(fs.readFileSync(path.resolve(ROOT, '../rust/engine/fixtures/share/rust_sealed.json'), 'utf8'));
const CDP = 9471;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const A = 'aAaAaAaAaAaAaAaAaAaAa1', B = 'bBbBbBbBbBbBbBbBbBbBb2', C = 'cCcCcCcCcCcCcCcCcCcCc3', D = 'dDdDdDdDdDdDdDdDdDdDd4';
const KA = 'q83vEjRWeJCrze8SNFZ4kA', KB = 'AAAAAAAAAAAAAAAAAAAAAA', KC = VEC[4].key;   // VEC[4]: the engine's sealed "stopped"
const b64 = (u) => Buffer.from(u).toString('base64');
const view = (lat, lon, n) => ({ view_v: 1, position_live: true, send: { state: 'sending', live: true, values_live: true, fix_word_live: true },
  mock_line: { kind: 'sent', ago_s: 0.4 }, pos: { marker: [lat, lon] }, trip: { distance_m: 120 },
  sats: { list: [{ sys: 'GP', prn: 5, el: 40, az: 120, cn0: 42, used: true, sigs: [] }, { sys: 'GA', prn: 11, el: 10, az: 300, cn0: 25, used: false, sigs: [] }], stale: false },
  x: { link: 'connected', source: 'bt', name: 'Bad Receiver <b>', reconnect_secs: 15, alarms: [], mock: { mock_send: true }, look: { app_theme: 'light', len_unit: 'metric', speed_unit: 'kmh', coord_format: 'dd' } },
  track: { n: 0, last: null }, params: { lat, lon, n_sats: n, ANY_fix_quality: 4, mock_location_set_accuracy: 0.02, speed_kmh: 12.3, ANY_alt: 5.2, hdop: 0.9 } });
const seal = async (key, k, v, name = 'x', age = 0) => b64(await encrypt(await importKey(key), { k, p: { id: k === 'hello' ? '*' : 'gnss', name }, v, t: Date.now() - age }));

// ---- the fake relay ----
const rooms = new Map();   // room -> { retained: [{slot, b, at}], viewers: Set<sock>, opens: n }
const room = (id) => { if (!rooms.has(id)) rooms.set(id, { retained: [], viewers: new Set(), opens: 0 }); return rooms.get(id); };
function frame(text) {
  const p = Buffer.from(text); const n = p.length;
  const h = n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]);
  return Buffer.concat([h, p]);
}
function retain(id, slot, b, ageMs = 0) {
  const r = room(id); const at = Date.now() - ageMs; const old = r.retained.find((x) => x.slot === slot);
  if (old) { old.b = b; old.at = at; } else r.retained.push({ slot, b, at });
}
function publish(id, slot, b) { retain(id, slot, b); for (const s of room(id).viewers) s.write(frame(JSON.stringify({ type: 'd', b }))); }
const srv = http.createServer((q, res) => {
  const u = new URL(q.url, 'http://x');
  let f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type }); res.end(fs.readFileSync(f));
});
srv.on('upgrade', (q, sock) => {
  const m = /^\/batray\/api\/room\/([A-Za-z0-9_-]{22})\/ws\?role=view$/.exec(q.url);
  if (!m) { sock.end('HTTP/1.1 400 Bad\r\n\r\n'); return; }
  const accept = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const r = room(m[1]); r.opens++; r.viewers.add(sock);
  for (const x of r.retained) sock.write(frame(JSON.stringify({ type: 'd', b: x.b, slot: x.slot, ago: Date.now() - x.at })));
  sock.write(frame(JSON.stringify({ type: 'status', viewers: r.viewers.size, live: true })));
  let buf = Buffer.alloc(0);
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 6) {
      const n = buf[1] & 0x7f; if (n >= 126) { buf = Buffer.alloc(0); return; }   // the viewer only sends pings
      if (buf.length < 6 + n) return;
      const mask = buf.subarray(2, 6), p = Buffer.from(buf.subarray(6, 6 + n).map((b, i) => b ^ mask[i & 3]));
      const op = buf[0] & 15; buf = buf.subarray(6 + n);
      if (op === 8) { sock.end(); return; }
      if (p.toString() === '{"type":"ping"}') sock.write(frame('{"type":"pong"}'));
    }
  });
  sock.on('close', () => r.viewers.delete(sock)); sock.on('error', () => r.viewers.delete(sock));
});
await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
const BASE = `http://127.0.0.1:${srv.address().port}`;

// ---- Chrome over CDP ----
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'btgnss-viewer-'));
const chromeBin = ['google-chrome', 'chromium', 'chromium-browser'].find((b) => { try { return !!fs.statSync(`/usr/bin/${b}`); } catch { return false; } });
const chrome = spawn(`/usr/bin/${chromeBin}`, ['--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
let fails = 0;
const fail = (m) => { console.log(`FAIL: ${m}`); fails++; };
try {
  let targets = null;
  for (let i = 0; i < 100 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json(); } catch { await sleep(100); } }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); if (d.error) err(new Error(JSON.stringify(d.error))); else ok(d.result); }
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
  await new Promise((ok) => { ws.onopen = ok; });
  await send('Runtime.enable'); await send('Page.enable');
  const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(expr)) return true; await sleep(100); } return false; };
  const F = `document.getElementById('screen').contentDocument`;   // the app's own page in the frame
  const ftext = (sel) => js(`(${F}.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
  const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);

  // phone A shares live (hello + a fresh view state), phone B shared a minute ago (retained, 60 s old by the relay)
  retain(A, 'hello', await seal(KA, 'hello', { channel: 'Field van' }), 2000);
  retain(A, 'data0', await seal(KA, 'gnss', view(13.75, 100.5, 9), 'Field van', 1000), 1000);
  retain(B, 'data0', await seal(KB, 'gnss', view(13.80, 100.6, 7), 'Truck', 60000), 60000);
  retain(C, 'data0', VEC[4].b, 3000);                          // the engine's own bytes: a share that was stopped
  retain(D, 'data0', await seal(KB, 'gnss', view(1, 1, 1), 'Other', 1000), 1000);   // sealed under another key

  for (const vp of [{ width: 1280, height: 900, mobile: false }, { width: 500, height: 900, mobile: true }]) {
    retain(A, 'data0', await seal(KA, 'gnss', view(13.75, 100.5, 9), 'Field van', 1000), 1000);
    retain(B, 'data0', await seal(KB, 'gnss', view(13.80, 100.6, 7), 'Truck', 60000), 60000);   // again for this pass: the last one published a new one
    await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile });
    await send('Page.navigate', { url: `${BASE}/btgnss/?view=${A}&w=${vp.width}#k=${KA}&d=${B}.${KB}` });   // a new query: a hash-only change would not load the page again
    if (!(await until(`document.querySelectorAll('#tabs .tab').length === 3 && document.querySelector('#tabs .tab').textContent === 'Field van'`))) fail(`two phones and the map of all, the first named by its hello: ${await text('#tabs')}`);
    if (!(await until(`document.getElementById('pstatus').textContent === 'Live'`))) fail(`phone A live: ${await text('#pstatus')}`);
    if (!(await until(`${F} && /RTK fixed/.test((${F}.getElementById('glance') || {}).textContent)`, 15000))) fail(`the app's screen from the view state: ${await ftext('#glance')}`);
    const glance = await ftext('#glance');
    if (!glance.includes('12.3') || !glance.includes('km/h')) fail(`glance tiles from the view state: ${glance}`);
    if (!(await ftext('#position')).includes('13.7500000')) fail(`latitude: ${await ftext('#position')}`);
    if ((await js(`${F}.querySelectorAll('#satg > g').length`)) !== 2) fail('two satellites drawn in the sky view');
    if (!(await ftext('#connto')).includes('Bad Receiver <b>')) fail('the receiver\'s name is text, never markup');
    if ((await js(`document.documentElement.dataset.theme`)) !== 'light' || (await js(`${F}.documentElement.dataset.theme`)) !== 'light') fail('the phone\'s own look, in the strip and the screen');
    // nothing here acts on the phone
    const acts = await js(`[...${F}.querySelectorAll('#menubtn, #disconnect, #sdisconnect, #schange, #ccancel, #tripreset, #silence, #posshare, #offline')].filter((e) => e.getClientRects().length).map((e) => e.id).join()`);
    if (acts) fail(`the phone's own buttons are shown: ${acts}`);
    if ((await js(`${F}.documentElement.scrollWidth <= document.getElementById('screen').clientWidth`)) !== true) fail(`the screen scrolls sideways at ${vp.width} px`);
    // B: retained a minute ago -> old, never "Live"
    await js(`document.querySelectorAll('#tabs .tab')[1].click()`);
    if (!(await until(`document.getElementById('pstatus').textContent.startsWith('Last seen')`))) fail(`phone B old: ${await text('#pstatus')}`);
    if ((await js(`document.querySelectorAll('#tabs .tab')[1].classList.contains('live')`)) || !(await until(`document.getElementById('screen').classList.contains('old')`))) fail('the old phone is drawn as old');
    if (!(await until(`/Waiting for data/.test((${F}.getElementById('status') || {}).textContent)`))) fail(`an old state never says it is being sent: ${await ftext('#status')}`);
    if (!(await until(`${F}.getElementById('position').textContent.includes('13.8000000')`))) fail(`phone B's last position on its own screen: ${await ftext('#position')} ${await ftext('#status')}`);
    // B sends now -> live
    publish(B, 'data0', await seal(KB, 'gnss', view(13.81, 100.61, 8), 'Truck'));
    if (!(await until(`document.getElementById('pstatus').textContent === 'Live'`))) fail(`phone B live after a new message: ${await text('#pstatus')}`);
    if (!(await until(`${F}.getElementById('position').textContent.includes('13.8100000')`))) fail('the new position on the screen');
    // add C (the engine-sealed "stopped") and D (wrong key) by pasting their links
    await js(`document.getElementById('morebtn').click()`);
    await js(`document.getElementById('addlink').value = ${JSON.stringify(`https://www.clearevo.com/btgnss/?view=${C}#k=${KC}`)}; document.getElementById('add').click()`);
    if (!(await until(`document.querySelectorAll('#tabs .tab').length === 4`))) fail('a third phone after Add');
    if (!(await until(`document.getElementById('pstatus').textContent === 'Sharing stopped'`))) fail(`the engine's sealed stop reads as stopped: ${await text('#pstatus')}`);
    if (!(await js(`document.getElementById('screen').hidden`)) || !(await text('#panel')).startsWith('The phone stopped')) fail(`after a stop no old screen: ${await text('#panel')}`);
    await js(`document.getElementById('addlink').value = ${JSON.stringify(`https://www.clearevo.com/btgnss/?view=${D}#k=${KA}`)}; document.getElementById('add').click()`);
    if (!(await until(`document.getElementById('pstatus').textContent.startsWith('Cannot read')`))) fail(`a wrong key says so: ${await text('#pstatus')}`);
    await js(`document.getElementById('addlink').value = 'not a link'; document.getElementById('add').click()`);
    if (!(await text('#addnote')).includes('not a share link')) fail(`a bad link is refused: ${await text('#addnote')}`);
    const href = await js('location.href');
    if (!href.includes(`#k=${KA}&d=${B}.${KB}~${C}.${KC}~${D}.${KA}`) || !href.includes(`?view=${A}#`)) fail(`the address keeps every phone in its # part: ${href}`);
    // Remove D
    await js(`document.getElementById('remove').click()`);
    if ((await js(`document.querySelectorAll('#tabs .tab').length`)) !== 4) fail('Remove takes the selected phone away');
    // a socket the relay drops is opened again
    const before = room(A).opens;
    for (const s of room(A).viewers) s.destroy();
    if (!(await until(`true`, 100)) || !(await (async () => { const end = Date.now() + 9000; while (Date.now() < end) { if (room(A).opens > before) return true; await sleep(100); } return false; })())) fail('phone A\'s socket is not opened again after a drop');
    const wide = await js('document.documentElement.scrollWidth <= window.innerWidth');
    if (!wide) fail(`horizontal scroll at ${vp.width} px`);
    // the map of all phones: pins with names, or a plain note where this Chrome has no WebGL
    await js(`[...document.querySelectorAll('#tabs .tab')].at(-1).click()`);
    await until(`document.querySelectorAll('.pin span').length > 0 || !document.getElementById('mapnote').hidden`, 10000);
    const pins = await js(`[...document.querySelectorAll('.pin span')].map((e) => e.textContent).join(',')`);
    const note = await text('#mapnote');
    if (!pins.includes('Field van') && !note) fail(`neither pins nor a map note: ${pins} / ${note}`);
    console.log(`  ${vp.width} px: pins [${pins}] ${note}`);
  }
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
  ws.close();
} finally {
  const gone = new Promise((ok) => { chrome.once('exit', ok); });
  chrome.kill();
  await Promise.race([gone, sleep(5000)]);
  srv.close();
  for (let i = 0; i < 20 && fs.existsSync(profile); i++) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { await sleep(250); } }   // Chrome's children write a little longer
}
if (!fails) console.log('ok: viewer - several phones, retained ages, live, stopped (engine bytes), wrong key, Add / Remove, reconnect, phone and desktop');
process.exit(fails ? 1 : 0);
