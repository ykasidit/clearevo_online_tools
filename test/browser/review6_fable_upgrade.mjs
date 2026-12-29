// BatRay by ClearEvo.com - tests: review round 6 (Fable), the live page updated from the deployed version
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
// node test/browser/review6_fable_upgrade.mjs [steps file; default review6_fable_upgrade_steps.mjs]
//   OLD=<folder of the deployed build> (default ../ykasidit.github.io/_tools_dist/batray), NEW=<folder> (default
//   public/batray), PORT (default 9745; three ports from it).
// A reader and two viewers start on the DEPLOYED build with stored history, settings and an open share link, over a
// relay written here after the private relay's room.rs (retained slots with their age, status, a viewer's requests
// passed on). Then one viewer gets the new page (new viewer <-> old reader), then the reader (new reader <-> old viewer
// and new viewer). Nothing leaves this machine.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OWNER_32S_CELL, AIO_32S_DEV } from '../batray_frames.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const repo = path.resolve(import.meta.dirname, '../..');
const SITE = [path.join(repo, '..'), '/home/user'].map((d) => path.join(d, 'ykasidit.github.io/_tools_dist/batray')).find((d) => fs.existsSync(d));   // beside this checkout, or beside the main one (a review worktree)
const OLD = path.resolve(process.env.OLD || SITE || 'no-deployed-build'), NEW = path.resolve(process.env.NEW || path.join(repo, 'public/batray'));
const PORT = Number(process.env.PORT || 9745);
if (!fs.existsSync(path.join(OLD, 'index.html'))) throw new Error(`the deployed build is not at ${OLD}: set OLD`);
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
let fails = 0;
const T0 = Date.now();
const check = (ok, what, got) => { console.log(`${ok ? 'PASS' : 'FAIL'} [${Math.round((Date.now() - T0) / 1000)}s] ${what}${ok ? '' : ` - got ${JSON.stringify(got === undefined ? null : got).slice(0, 900)}`}`); if (!ok) fails++; };

// ---- three origins (a reader's phone, two viewers' phones); each serves the build it is told to ----
const TYPE = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webm': 'video/webm', '.mp4': 'video/mp4' };
let tvs = 0;
const rooms = new Map();                                                    // room -> { pub token, retained: [{slot, b, at}], socks: Set }
function site(n) {
  const s = { root: OLD, port: PORT + n, srv: null };
  s.srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/batray/api/room' && q.method === 'POST') { const room = `room${String(rooms.size).padStart(18, '0')}`; rooms.set(room, { pub: 'pubtoken0000000000000A', retained: [], socks: new Set() }); r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ room, pub: rooms.get(room).pub })); return; }
    const m = /^\/batray\/api\/room\/(\w+)$/.exec(u.pathname);
    if (m) { const ro = rooms.get(m[1]); r.writeHead(ro ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(ro ? status(ro) : { error: 'no such room' })); return; }
    if (u.pathname === '/batray/api/tv' && q.method === 'POST') { r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ tv: `tvstream${String(++tvs).padStart(14, '0')}`, token: 'tok' })); return; }
    if (u.pathname.startsWith('/batray/api/tv/')) { q.resume(); r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, head: 0, segs: 0, hits: 0, pullAgeS: null, subs: 0 })); return; }
    if (u.pathname.startsWith('/batray/api/')) { r.writeHead(404, { 'content-type': 'application/json' }).end('{}'); return; }
    const f = path.join(s.root, u.pathname === '/batray/' ? 'index.html' : path.basename(u.pathname));
    if (!u.pathname.startsWith('/batray/') || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
    const h = { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' };   // the site's headers (test/browser/serve.py)
    if (f.endsWith('index.html')) { h['Cross-Origin-Opener-Policy'] = 'same-origin'; h['Permissions-Policy'] = 'geolocation=()'; }
    if (f.endsWith('index.html') || f.endsWith('.js')) h['Cross-Origin-Embedder-Policy'] = 'credentialless';
    r.writeHead(200, h).end(fs.readFileSync(f));
  });
  return s;
}
const sites = [site(0), site(1), site(2)];
for (const s of sites) await new Promise((ok) => { s.srv.listen(s.port, '127.0.0.1', ok); });

// ---- the relay's room (ykasidit.github.io batray/relay/src/room.rs), the sockets bridged out of the pages ----
const status = (ro) => ({ type: 'status', viewers: [...ro.socks].filter((x) => x.role === 'view').length, live: [...ro.socks].some((x) => x.role === 'pub') });
let vn = 0;
function push(sock, msg) { if (sock.take) { sock.take(msg); return; } sock.chain = sock.chain.then(() => sock.page.evaluate(([id, t]) => window.__relayIn(id, t), [sock.id, JSON.stringify(msg)])).catch(() => {}); }
function tellAll(ro) { for (const x of ro.socks) push(x, status(ro)); }
const socks = new Map();
function relay(page, op, id, arg) {
  const key = `${page.tag}:${id}`;
  if (op === 'open') {
    const u = new URL(arg), ro = rooms.get(/room\/(\w+)\/ws/.exec(u.pathname)[1]);
    if (!ro) return;
    const sock = { page, id, role: u.searchParams.get('role'), ro, name: `v${++vn}`, chain: Promise.resolve() };
    for (const x of [...ro.socks]) if (sock.role === 'pub' && x.role === 'pub') ro.socks.delete(x);   // a new reader socket replaces the old one
    socks.set(key, sock); ro.socks.add(sock);
    sock.chain = sock.chain.then(() => page.evaluate((i) => window.__relayOpened(i), id)).catch(() => {});
    if (sock.role === 'view') for (const k of ro.retained) push(sock, { type: 'd', b: k.b, slot: k.slot, ago: Math.max(0, Date.now() - k.at) });
    tellAll(ro);
    return;
  }
  const sock = socks.get(key); if (!sock) return;
  if (op === 'close') { socks.delete(key); sock.ro.socks.delete(sock); tellAll(sock.ro); return; }
  const m = JSON.parse(arg), ro = sock.ro;
  if (m.type === 'ping') { push(sock, { type: 'pong' }); return; }
  if (sock.role === 'pub' && m.type === 'd' && typeof m.b === 'string') { fromPub(ro, m); return; }
  if (sock.role !== 'view') return;
  const pub = [...ro.socks].find((x) => x.role === 'pub'); if (!pub) return;
  if (m.type === 'hist-req') push(pub, { type: 'hist-req', from: sock.name, have: m.have });
  else if (m.type === 'log-req') push(pub, { type: 'log-req', from: sock.name, nonce: m.nonce });
  else if (m.type === 'req') push(pub, { type: 'req', from: sock.name, b: m.b });
}

function fromPub(ro, m) {
  if (m.slot && !m.to) { const k = ro.retained.find((x) => x.slot === m.slot); if (k) { k.b = m.b; k.at = Date.now(); } else ro.retained.push({ slot: m.slot, b: m.b, at: Date.now() }); }
  for (const x of ro.socks) if (x.role === 'view' && (!m.to || m.to === x.name)) push(x, { type: 'd', b: m.b });
}
/** A reader that is not a page (the Android app's service, played by the test): a room, its key, send(envelope, slot). */
async function nodeReader() {
  const L = await import(path.join(repo, 'public/batray/live-logic.js'));
  const room = `room${String(rooms.size).padStart(18, '0')}`, keyB64 = L.makeKeyB64(), key = await L.importKey(keyB64), asks = [];
  const ro = { pub: 'pubtoken0000000000000A', retained: [], socks: new Set() }; rooms.set(room, ro);
  ro.socks.add({ role: 'pub', ro, name: 'pub', take: (m) => { asks.push(m); } });
  const send = async (env, slot = '') => { fromPub(ro, { b: Buffer.from(await L.encrypt(key, env)).toString('base64'), slot }); };
  return { room, keyB64, asks, send };
}

/** In every page: the WebSocket goes to the relay above, and a JK BMS answers Web Bluetooth (as batray_history.mjs). */
function inPage() {
  const all = new Map(); let n = 0;
  window.WebSocket = class {
    constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; this.id = ++n; all.set(this.id, this); void window.__relay('open', this.id, url); }
    send(s) { void window.__relay('msg', this.id, s); }
    close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; void window.__relay('close', this.id, ''); if (this.onclose) this.onclose({ code, reason, wasClean: true }); }
  };
  window.__relayOpened = (id) => { const s = all.get(id); if (s && s.readyState === 0) { s.readyState = 1; if (s.onopen) s.onopen(); } };
  window.__relayIn = (id, t) => { const s = all.get(id); if (s && s.readyState === 1 && s.onmessage) s.onmessage({ data: t }); };
  const char = new EventTarget(); char.startNotifications = async () => char; char.writeValueWithoutResponse = async () => {};
  const gatt = { connected: false, connect: async () => { gatt.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async () => char }) }; }, disconnect: () => { if (!gatt.connected) return; gatt.connected = false; dev.dispatchEvent(new Event('gattserverdisconnected')); } };
  const dev = new EventTarget(); dev.id = 'fake-1'; dev.name = 'n11'; dev.gatt = gatt;
  navigator.bluetooth = { requestDevice: async () => dev, getAvailability: async () => true, getDevices: async () => [dev] };
  window.__notify = (bytes) => { char.value = new DataView(Uint8Array.from(bytes).buffer); char.dispatchEvent(new Event('characteristicvaluechanged')); };
}

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
async function phone(tag, s) {
  const c = await browser.newContext({ viewport: { width: 420, height: 900 } });
  await c.exposeBinding('__relay', ({ page }, op, id, arg) => { relay(page, op, id, arg); });
  await c.addInitScript(inPage);
  await c.route((u) => u.host !== `127.0.0.1:${s.port}`, (r) => r.abort());   // nothing leaves this machine
  const open = async (url) => {
    const p = await c.newPage(); p.tag = `${tag}${++vn}`; p.errors = [];
    p.on('pageerror', (e) => p.errors.push(e.stack || e.message));
    await p.goto(url); await p.waitForTimeout(3000);
    return p;
  };
  return { c, s, open, base: `http://127.0.0.1:${s.port}/batray/` };
}
const Tst = (p, f, ...a) => p.evaluate(([fn, args]) => window.__batrayTest[fn](...args), [f, a]);
const logs = (p, re) => p.evaluate((src) => window.__batrayTest.logLines().filter((l) => new RegExp(src).test(l)), re.source);
const version = (p) => p.evaluate(() => (window.__batrayTest.logLines().find((l) => /BatRay v/.test(l)) || '').replace(/^.*BatRay v(\S+).*$/, '$1'));
const notify = (p, frame) => p.evaluate((b) => { window.__notify(b); }, [...frame]);
async function connect(p) { await p.evaluate(() => { const k = document.getElementById('connectKnown'); (k && !k.hidden ? k : document.getElementById('connectBig')).click(); }); await p.waitForTimeout(1500); await notify(p, AIO_32S_DEV); await notify(p, OWNER_32S_CELL); await p.waitForTimeout(600); }
/** The reader reads for `n` stored rows (one per 3 s). */
async function read(p, n) { for (let i = 0; i < n; i++) { await p.waitForTimeout(3100); await notify(p, OWNER_32S_CELL); } await p.waitForTimeout(300); await Tst(p, 'flushHistory'); }
const today = new Date().toISOString().slice(0, 10), yday = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
const days = async (p) => { await Tst(p, 'flushHistory'); return (await Tst(p, 'histList')).map((d) => `${d.day}:${d.rows}:${d.maxId}`).join(' '); };   // a viewer writes what it got every 10 s
const todayIds = async (p) => { await Tst(p, 'flushHistory'); return (await Tst(p, 'histRows', today, 0, 100000)).map((r) => r.id); };
const lsOf = (p) => p.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => /^batray_|^ce_zoom$/.test(k)).map((k) => [k, localStorage.getItem(k)])));

const out = { nodeReader, repo, check, sleep, sites, phone, Tst, logs, version, notify, connect, read, today, yday, days, todayIds, lsOf, OLD, NEW };
try {
  await (await import(process.argv[2] ? path.resolve(process.argv[2]) : './review6_fable_upgrade_steps.mjs')).run(out);
} finally { await browser.close(); for (const s of sites) s.srv.close(); }
console.log(fails ? `${fails} FAILED` : 'review 6 (fable) upgrade ok');
process.exit(fails ? 1 : 0);
