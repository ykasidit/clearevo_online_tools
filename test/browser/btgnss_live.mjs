// Bluetooth GNSS live viewer by ClearEvo.com - the sharing phone's screen beside the viewer's, over a real drive (tests)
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
// The phone is the app's own code on this machine: bluetooth_gnss test_share_live_drive (JUnit) feeds receiver bytes
// through the real service, Rust parser and view state, and the real share_sender sends to a relay; it also writes what
// the phone's own screen gets. This script shows that screen (the app's page over a fake Java shell) and the viewer
// page (public/btgnss/) in Chromium and compares what stands on them, step by step: fixes, a tunnel, an offset, a lost
// link, its return, sending off, a silent receiver, Stop. Also how often and how late the viewer is updated.
//   node test/browser/btgnss_live.mjs [--app=../bluetooth_gnss] [--secs=20] [--ja] [--phone] [--live] [--shots=dir]
// --live: the deployed page and relay (www.clearevo.com) instead of public/ and the relay in this file.
// Needs the app's checkout (its rust/ built: cargo build --release) and Playwright.
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const arg = (k, d) => { const a = process.argv.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a === undefined ? d : a.includes('=') ? a.slice(k.length + 3) : true; };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUB = path.join(ROOT, 'public');
const APP = path.resolve(ROOT, String(arg('app', '../bluetooth_gnss')));
const LIVE = arg('live', false) === true, SITE = 'https://www.clearevo.com';
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
let fails = 0;
const fail = (m) => { console.log(`FAIL: ${m}`); fails++; };

// ---- the relay: the room protocol's subset (batray relay room.rs), and the pages
const rooms = new Map(); // id -> { pub, retained: Map(slot -> {b, at}), viewers: Set(sock), live }
const id22 = () => crypto.randomBytes(16).toString('base64url');
function frame(text) {
  const p = Buffer.from(text), n = p.length;
  const h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : null;
  if (!h) throw new Error('over the relay\'s size');
  return Buffer.concat([h, p]);
}
const say = (s, o) => s.write(frame(JSON.stringify(o)));
const status = (r) => { for (const s of [...r.viewers, ...(r.sock ? [r.sock] : [])]) say(s, { type: 'status', viewers: r.viewers.size, live: !!r.sock }); };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, res) => {
  const u = new URL(q.url, 'http://x');
  const done = (code, body, type) => { res.writeHead(code, { 'content-type': type || 'application/json' }); res.end(body); };
  if (u.pathname === '/batray/api/room' && q.method === 'POST') {
    const room = id22(), pub = id22(); rooms.set(room, { pub, retained: new Map(), viewers: new Set(), sock: null });
    done(200, JSON.stringify({ room, pub })); return;
  }
  const m = /^\/batray\/api\/room\/([\w-]{22})$/.exec(u.pathname);
  if (m) { done(rooms.has(m[1]) ? 200 : 404, '{}'); return; }
  let f = path.join(PUB, decodeURIComponent(u.pathname));
  if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { done(404, ''); return; }
  done(200, fs.readFileSync(f), TYPES[path.extname(f)] || 'application/octet-stream');
});
const sizes = [], seats = new Map(); // seats: socket -> its id in the room
srv.on('upgrade', (q, sock) => {
  const m = /^\/batray\/api\/room\/([\w-]{22})\/ws\?role=(view|pub)(?:&token=([\w-]{22}))?$/.exec(q.url), r = m && rooms.get(m[1]);
  if (!r || (m[2] === 'pub' && m[3] !== r.pub)) { sock.end('HTTP/1.1 404 X\r\n\r\n'); return; }
  const accept = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const isPub = m[2] === 'pub';
  if (isPub) r.sock = sock;
  else { r.viewers.add(sock); for (const [slot, x] of r.retained) say(sock, { type: 'd', b: x.b, slot, ago: Date.now() - x.at }); }
  const me = crypto.randomBytes(8).toString('hex'); seats.set(sock, me);
  status(r);
  let buf = Buffer.alloc(0);
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let n = buf[1] & 127, o = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); o = 10; }
      if (buf.length < o + 4 + n) return;
      const mask = buf.subarray(o, o + 4), p = Buffer.from(buf.subarray(o + 4, o + 4 + n)), op = buf[0] & 15;
      for (let i = 0; i < n; i++) p[i] ^= mask[i & 3];
      buf = buf.subarray(o + 4 + n);
      if (op === 8) { sock.end(); return; }
      const t = p.toString();
      if (t === '{"type":"ping"}') { sock.write(frame('{"type":"pong"}')); continue; }
      const msg = JSON.parse(t);
      if (!isPub && msg.type === 'log-req' && /^[A-Za-z0-9]{1,32}$/.test(msg.nonce || '')) { if (r.sock) say(r.sock, { type: 'log-req', from: me, nonce: msg.nonce }); continue; }
      if (!isPub || msg.type !== 'd') continue;
      if (t.length > 64 * 1024) { fail(`a message of ${t.length} bytes: the relay drops it`); continue; }
      sizes.push([msg.slot || '-', t.length]);
      if (msg.slot) r.retained.set(msg.slot, { b: msg.b, at: Date.now() });
      for (const v of r.viewers) if (!msg.to || seats.get(v) === msg.to) say(v, { type: 'd', b: msg.b });
    }
  });
  const gone = () => { if (isPub) { if (r.sock === sock) r.sock = null; } else r.viewers.delete(sock); status(r); };
  sock.on('close', gone); sock.on('error', () => {});
});
await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
const PORT = srv.address().port;

/** --live: plain TCP from the JVM test here -> TLS to the site, through this machine's proxy when it has one. */
async function bridge() {
  const s = net.createServer((c) => {
    const px = process.env.HTTPS_PROXY ? new URL(process.env.HTTPS_PROXY) : null;
    const host = new URL(SITE).host;
    const wire = (raw) => {
      const t = tls.connect({ socket: raw, servername: host, ca: process.env.NODE_EXTRA_CA_CERTS ? undefined : undefined }, () => {
        let head = Buffer.alloc(0), sent = false;
        c.on('data', (d) => {
          if (sent) { t.write(d); return; }
          head = Buffer.concat([head, d]);
          const i = head.indexOf('\r\n\r\n');
          if (i < 0) return;
          sent = true;
          t.write(head.subarray(0, i).toString('latin1').replace(/\r\nHost: [^\r]*/i, `\r\nHost: ${host}`)); t.write(head.subarray(i));
        });
        t.on('data', (d) => c.write(d));
      });
      for (const [a, b] of [[t, c], [c, t]]) { a.on('end', () => b.end()); a.on('close', () => b.destroy()); a.on('error', () => b.destroy()); }
    };
    if (!px) { const raw = net.connect(443, host, () => wire(raw)); raw.on('error', () => c.destroy()); return; }
    http.request({ host: px.hostname, port: px.port, method: 'CONNECT', path: `${host}:443` }).on('connect', (_r, raw) => wire(raw)).on('error', () => c.destroy()).end();
  });
  await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); });
  return s;
}
const br = LIVE ? await bridge() : null;

// ---- the phone: the app's code under JUnit
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'btgnss-live-'));
const OUT = path.join(tmp, 'phone.ndjson');
fs.writeFileSync(OUT, '');
const secs = Number(arg('secs', 20));
const junit = spawn('./gradlew', ['--offline', ':app:testBtgnssDebugUnitTest', '--tests', '*test_share_live_drive.a_drive_shared_live', '--rerun', '-q'],
  { cwd: path.join(APP, 'android'), env: { ...process.env, SHARE_DRIVE_PORT: String(br ? br.address().port : PORT), SHARE_DRIVE_OUT: OUT, SHARE_DRIVE_SECS: String(secs) }, stdio: ['ignore', 'pipe', 'pipe'] });
let jout = ''; let jcode = null;
for (const s of [junit.stdout, junit.stderr]) s.on('data', (d) => { jout += d; });
junit.on('exit', (c) => { jcode = c; });
let readAt = 0, rest = '';
const lines = [];
function tail() {
  const fd = fs.openSync(OUT, 'r');
  try {
    const n = fs.fstatSync(fd).size - readAt;
    if (n <= 0) return;
    const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, readAt); readAt += n;
    const parts = (rest + b.toString('utf8')).split('\n'); rest = parts.pop();
    for (const p of parts) if (p) lines.push(JSON.parse(p));
  } finally { fs.closeSync(fd); }
}
const last = () => lines[lines.length - 1];

// ---- the two screens
/** The fake Java shell of the phone's page: answers from the line it was last given. */
function phoneShell(prefs) {
  const w = /** @type {any} */ (window);
  w.__a = {};
  w.btgnss = {
    onmessage: null,
    postMessage: (s) => {
      const m = JSON.parse(s);
      if (m.k !== 'call') return;
      const has = Object.prototype.hasOwnProperty.call(w.__a, m.method);
      const r = m.method === 'prefs_all' ? { ok: true, value: prefs } : m.method === 'prefs_set' ? { ok: true, value: true }
        : m.method === 'share_status' ? { ok: true, value: { state: 'off' } } : has ? { ok: true, value: w.__a[m.method] } : { ok: false, code: 'not_implemented' };
      setTimeout(() => w.btgnss.onmessage({ data: JSON.stringify({ k: 'answer', id: m.id, ...r }) }), 1);
    },
  };
}
/** What stands on the app's screen: the texts and marks a person sees, the phone's own buttons left out. */
function standing() {
  const out = {};
  const dead = 'button, #autooffer, #follow, #corrections, #corrline, #ubloxcard, #offline, #reccard, .alarm .rs, #link';
  const seen = (e) => e.getClientRects().length > 0 && !e.closest('[hidden]');
  for (const d of document.querySelectorAll('details')) d.open = true;
  for (const id of ['alarms', 'banners', 'cname', 'clines', 'demobanner', 'headline', 'mockline', 'connto', 'sdetail', 'held', 'glance', 'position', 'skymsg', 'sigmsg', 'sumrow', 'bars', 'barnote',
    'sattab', 'usedprns', 'triprows', 'triprows2', 'mapwait', 'drows', 'srows', 'fixbadge']) {
    const e = document.getElementById(id);
    if (!e || !seen(e)) { out[id] = null; continue; }
    const t = [];
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const p = w.currentNode.parentElement; if (seen(p) && !p.closest(dead) && w.currentNode.nodeValue.trim()) t.push(w.currentNode.nodeValue.trim()); }
    out[id] = t.join(' | ');
  }
  for (const id of ['glance', 'position', 'sats', 'status', 'fixbadge']) { const e = document.getElementById(id); out[`${id} looks`] = e && seen(e) ? e.className.replace(/\b(conn|card)\b/g, '').trim() : null; }
  out['old tiles'] = [...document.querySelectorAll('#glance .tile')].map((e) => (e.classList.contains('old') ? 'o' : '-')).join('');
  out['old rows'] = [...document.querySelectorAll('#drows .old, #srows .old')].length;
  out.sky = seen(document.getElementById('sky')) ? [...document.querySelectorAll('#satg > g')].map((g) => `${g.getAttribute('data-sat')} ${g.getAttribute('class')} ${g.getAttribute('transform')}`).sort().join('; ') : null;
  out.look = getComputedStyle(document.body).backgroundColor;
  return out;
}
const PREFS = { source: 'usb', usb_product_name: 'Garmin GLO 2', usb_vendor_id: '1', len_unit: 'feet', speed_unit: 'mph', coord_format: 'dms', app_theme: 'navy' };
const canon = (x) => (Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));   // the two JSON writers order their keys differently
/** The recorded state the viewer shows: every shared part equal. */
function lineOf(v) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const f = lines[i].msg.view;
    if (same(f.send, v.send) && same(f.mock_line, v.mock_line) && same(f.trip.distance_m, v.trip.distance_m) && same(f.track.n, v.track.n) && lines[i].msg.link === v.x.link
      && Object.entries(v.params).every(([k, x]) => same(f.params[k], x))) return lines[i];
  }
  return null;
}
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...(LIVE && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1' } } : {}) });
const size = arg('phone', false) ? { width: 412, height: 860 } : { width: 1280, height: 860 };
const ctx = await browser.newContext({ viewport: size, locale: arg('ja', false) ? 'ja-JP' : 'en-US', timezoneId: 'Asia/Bangkok', deviceScaleFactor: 2, ignoreHTTPSErrors: false });
const errors = [];
const watch = (p, who) => { p.on('pageerror', (e) => errors.push(`${who}: ${e}`)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|tiles\.|AJAXError|WebGL/i.test(m.text())) errors.push(`${who}: ${m.text()}`); }); };
const shots = arg('shots', '');
try {
  const end = Date.now() + 240000;
  while (!(last() && last().share && last().share.link)) {
    if (jcode !== null || Date.now() > end) throw new Error(`the phone did not start: ${jout.split('\n').filter((l) => !/Picked up/.test(l)).slice(0, 25).join('\n')}`);
    await sleep(200); tail();
  }
  const link = last().share.link;
  const phone = await ctx.newPage(); watch(phone, 'phone');
  await phone.addInitScript(phoneShell, PREFS);
  await phone.goto(`http://127.0.0.1:${PORT}/btgnss/app/index.html`);
  const view = await ctx.newPage(); watch(view, 'viewer');
  await view.addInitScript(() => {
    /** @type {any} */ (window).__got = [];
    /** The path the screen would draw now, asked as the page asks for it. */
    /** @type {any} */ (window).__path = () => {
      const b = /** @type {any} */ (window).btgnss, was = b.onmessage;
      let rows = [];
      b.onmessage = (/** @type {any} */ m) => { rows = JSON.parse(m.data).value.rows; };
      b.postMessage(JSON.stringify({ k: 'call', id: -1, method: 'view_track', args: null }));
      b.onmessage = was;
      return rows;
    };
    window.addEventListener('message', (e) => { if (e.data && e.data.k === 'shared') { /** @type {any} */ (window).__v = e.data.v; /** @type {any} */ (window).__got.push(Date.now()); } if (e.data && e.data.k === 'shared_track') /** @type {any} */ (window).__track = e.data.rows.length; });
  });
  await view.goto(LIVE ? link : link.replace(SITE, `http://127.0.0.1:${PORT}`));
  await view.waitForFunction(() => { const f = document.querySelector('iframe'); return f && f.getClientRects().length > 0 && /** @type {any} */ (f.contentWindow).__v; }, null, { timeout: 30000 });
  const fr = () => view.frames().find((f) => /\/btgnss\/app\//.test(f.url()));
  const okBy = {}, badBy = {}, lag = [], paths = [], seen = { first: 0, old: [], all: [], whole: 0 };
  const steps = [];
  /** One look at both screens; true when they show the same. */
  async function compare(tries) {
    if (!fr()) { await sleep(300); return false; }                // stopped a moment ago
    const got = await fr().evaluate(`(() => ({ at: Date.now(), v: window.__v, s: (${standing})(), track: window.__path(), got: window.__got, whole: window.__track || 0 }))()`);
    tail();
    if (got.got[0] !== seen.first) { seen.first = got.got[0]; seen.old = seen.all; }   // a new frame: its own list starts again
    seen.all = seen.old.concat(got.got); seen.whole = Math.max(seen.whole, got.whole);
    const l = lineOf(got.v);
    if (!l) return false;
    const age = Math.min(...lines.filter((x) => x.t >= l.t && x !== l).map((x) => x.t), got.at);
    lag.push(got.at - age);
    await phone.evaluate((x) => { const w = /** @type {any} */ (window); w.__a = x.answers; w.btgnss.onmessage({ data: JSON.stringify(x.msg) }); }, { answers: { ...l.answers, get_bd_map: {} }, msg: l.msg });
    await phone.waitForTimeout(2300);                           // the page asks Java every 2 s
    const p = await phone.evaluate(`(${standing})()`);
    const path1 = (l.answers.view_track || {}).rows || [], path2 = got.track;
    // the same path: the viewer may lack the newest second (its state is a second old), never a stretch
    const end1 = path1.length ? path1[path1.length - 1][2] : 0;
    const miss = path1.filter((r) => r[2] < end1 - 2500 && !path2.some((q) => q[2] === r[2] && Math.abs(q[0] - r[0]) < 1e-5 && Math.abs(q[1] - r[1]) < 1e-5 && q[3] === r[3]));
    paths.push([l.step, path1.length, path2.length, miss.length]);
    const diff = Object.keys(p).filter((k) => p[k] !== got.s[k]);
    if (!diff.length) { okBy[l.step] = (okBy[l.step] || 0) + 1; return true; }
    badBy[l.step] = diff.map((k) => `\n    ${k}\n      phone : ${p[k]}\n      viewer: ${got.s[k]}`).join('');
    return tries < 0;
  }
  /** Another person with the link opens Live data: the card's newest lines, the page, one line and what it changed. */
  async function liveData() {
    const p = await ctx.newPage(); watch(p, 'live data');
    await p.goto(LIVE ? link : link.replace(SITE, `http://127.0.0.1:${PORT}`));
    await p.waitForFunction(() => { const f = document.querySelector('#screen'); return f && f.getClientRects().length > 0 && !f.classList.contains('wait'); }, null, { timeout: 30000 });
    const f = p.frames().find((x) => /\/btgnss\/app\//.test(x.url()));
    const t0 = Date.now();
    await f.locator('#live summary').click();
    await f.waitForFunction(() => document.querySelectorAll('#liverows .lcr').length >= 3, null, { timeout: 15000 });
    const first = Date.now() - t0;
    await f.locator('#liveopen button').click();
    await f.waitForSelector('#rx_list .lvr', { timeout: 15000 });
    await sleep(3000);
    const n1 = await f.evaluate(() => document.querySelector('.lvrows').clientHeight / 44);
    await sleep(3000);
    const n2 = await f.evaluate(() => document.querySelector('.lvrows').clientHeight / 44);
    await f.locator('#rx_list .lvr', { hasText: 'RMC' }).last().click();
    await f.waitForSelector('#lv_line:not([hidden])');
    const l = await f.locator('#lv_line').innerText();
    if (shots) await p.screenshot({ path: path.join(shots, 'viewer_live_data.png') });
    console.log(`  live data: first lines after ${first} ms, ${n1} lines, ${n2} three seconds later`);
    if (n2 <= n1) fail(`live data stands still: ${n1}, ${n2}`);
    if (!/\$G.RMC,/.test(l)) fail(`the opened line on the viewer: ${l.slice(0, 300)}`);
    if (await f.locator('#rx_send_open, #rx_clear, #log_bt_rx').count()) fail('the viewer offers to act on the phone');
    const gap = await f.evaluate(() => document.querySelectorAll('.lvr.ev').length);
    if (gap) console.log(`  live data: ${gap} notes of the link or missed lines on the screen`);
    await p.close();
  }
  let look = null;
  while (jcode === null && last().step !== 'stopped') {
    if (look === null && last().step === 'fix') look = liveData().catch((e) => fail(`live data on the viewer: ${e && e.message}`));
    await compare(0); tail();
    if (!steps.includes(last().step)) {
      steps.push(last().step);
      if (shots) { await view.screenshot({ path: path.join(shots, `viewer_${last().step}.png`) }); await phone.screenshot({ path: path.join(shots, `phone_${last().step}.png`) });
        for (const [who, p] of [['viewer', fr()], ['phone', phone]]) if (p) await p.locator('#map').screenshot({ path: path.join(shots, `${who}_${last().step}_map.png`), timeout: 4000 }).catch(() => undefined);
      }
    }
  }
  if (look === null) fail('live data was never looked at'); else await look;
  for (const s of ['fix', 'tunnel', 'offset', 'lost', 'back', 'off', 'silent']) {
    if (!okBy[s]) fail(`${s}: the viewer never showed what the phone's screen shows${badBy[s] || ' (no matching state seen)'}`);
    else console.log(`  ${s}: the same on both, ${okBy[s]} times`);
  }
  // live: about one update a second while fixes come, not late
  const got = seen.all;
  const inFix = got.filter((t) => { const a = lines.find((l) => l.step === 'fix'), b = lines.find((l) => l.step === 'tunnel'); return a && b && t > a.t && t < b.t; });
  const gaps = inFix.slice(1).map((t, i) => t - inFix[i]).sort((a, b) => a - b);
  const med = gaps[Math.floor(gaps.length / 2)];
  console.log(`  updates while driving: ${inFix.length}, median gap ${med} ms, longest ${gaps[gaps.length - 1]} ms; path points sent ${seen.whole}`);
  if (!(med <= 1600)) fail(`an update about every second expected, median gap ${med} ms`);
  if (!(seen.whole > 0)) fail('the path driven before the viewer opened did not arrive');
  console.log(`  path (step phone/viewer/missing): ${paths.map((x) => `${x[0]} ${x[1]}/${x[2]}/${x[3]}`).join(', ')}`);
  if (paths.length < 7 || paths.some((x) => x[3] > 0)) fail('points of the path are missing on the viewer');
  // Stop: the last state is gone
  await view.waitForFunction(() => document.querySelector('iframe').hidden && !document.getElementById('panel').hidden, null, { timeout: 8000 }).catch(() => fail('after Stop the viewer still shows the phone\'s screen'));
  console.log(`  after Stop: ${await view.locator('#pstatus').innerText()}`);
  if (sizes.length) { const d = sizes.filter((x) => x[0] === 'data0').map((x) => x[1]).sort((a, b) => a - b); console.log(`  message size: median ${d[Math.floor(d.length / 2)]} bytes, largest ${d[d.length - 1]}`); }
  for (let i = 0; i < 100 && jcode === null; i++) await sleep(200);
  if (jcode !== 0) fail(`the phone's test: ${jout.split('\n').filter((l) => !/Picked up/.test(l)).slice(0, 25).join('\n')}`);
  for (const e of errors) fail(`page error: ${e}`);
} catch (e) {
  fail(String(e && e.stack || e));
} finally {
  if (jcode === null) junit.kill();
  await browser.close();
  srv.closeAllConnections(); srv.close();
  if (br) br.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `${fails} failed` : `ok: the viewer shows the phone's screen, live${LIVE ? ' (the deployed page and relay)' : ''}`);
process.exit(fails ? 1 : 0);
