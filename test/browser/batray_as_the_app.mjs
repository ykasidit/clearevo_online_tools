// BatRay by ClearEvo.com - tests (browser/batray_as_the_app.mjs): the reader status over the real page, the viewer's offline box, the boot trail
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
// The page as the app, through the real page (owner, 2026-12-30): a reader with a battery that speaks 5 times a second
// sends its viewers one reading a second, with every stored row; what a battery taught about the cut-off is in the
// hello; a viewer goes by it at once. A fake Bluetooth battery (as
// batray_freeze.mjs) and a fake relay (as batray_status.mjs).
import { OWNER_32S_CELL, AIO_32S_DEV } from '../batray_frames.js';
const PORT = +(process.env.PORT || 8077), CDP = +(process.env.CDP || 9333);
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); if (d.error) err(new Error(JSON.stringify(d.error))); else ok(d.result); } else if (d.method) events.push(d); };
const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((ok) => { ws.onopen = ok; });
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
let fails = 0;
const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got).slice(0, 700)}`}`); if (!cond) fails++; };
const logs = (re) => evalJs(`window.__batrayTest.logLines().filter((l) => ${re}.test(l))`);
// the battery: the page's own Bluetooth code runs over it; the test makes it speak
const FAKE = `
  window.__renders = 0;
  const char = new EventTarget();
  char.startNotifications = async () => char;
  char.writeValueWithoutResponse = async () => {};
  const gatt = {
    connected: false,
    connect: async () => { window.__connects = (window.__connects || 0) + 1; if (window.__failConnects > 0) { window.__failConnects--; throw new Error('Connection Error: Connection attempt failed.'); } gatt.connected = true; return { getPrimaryService: async () => { if (window.__serviceMs) await new Promise((r) => { setTimeout(r, window.__serviceMs); }); if (!gatt.connected) throw new Error('GATT Server is disconnected. Cannot retrieve services.'); return { getCharacteristic: async () => char }; } }; },
    disconnect: () => { if (!gatt.connected) return; gatt.connected = false; window.__dev.dispatchEvent(new Event('gattserverdisconnected')); },
  };
  const dev = new EventTarget(); dev.id = 'fake-1'; dev.name = 'n11'; dev.gatt = gatt;
  window.__dev = dev;
  window.__failConnects = 0; window.__requestDevices = 0;
  navigator.bluetooth = { requestDevice: async () => { window.__requestDevices++; return dev; }, getAvailability: async () => true, getDevices: async () => [dev] };
  window.__notify = (bytes) => { char.value = new DataView(Uint8Array.from(bytes).buffer); char.dispatchEvent(new Event('characteristicvaluechanged')); };
`;
await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });

// the room: POST /room answers at once; every WebSocket is a fake that opens and records what is sent
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  if (sessionStorage.getItem('fakeBattery')) {                      // a phone battery the test can unplug (0.9.80)
    const bat = new EventTarget(); bat.level = 0.42; bat.charging = true; window.__bat = bat;
    navigator.getBattery = async () => bat;
  }
  const rf = window.fetch.bind(window);
  window.fetch = async (u, i = {}) => {
    const url = String(u);
    if (url.endsWith('/batray/api/log')) { window.__logUps = (window.__logUps || 0) + 1; return new Response(JSON.stringify({ id: 'ReaderLog' + window.__logUps }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }   // the reader's auto upload (0.9.88/89)
    if (url.endsWith('/batray/api/room') && (i.method || 'GET').toUpperCase() === 'POST') return new Response(JSON.stringify({ room: 'testroom0000000000000A', pub: 'testpub00000000000000A' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return rf(u, i);
  };
  window.__wsSent = []; window.__wsAll = [];
  window.WebSocket = class {
    constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; window.__wsAll.push(this); setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen(); }, 20); }
    send(s) { window.__wsSent.push(JSON.parse(s)); }
    close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; if (this.onclose) this.onclose({ code, reason, wasClean: true }); }
    push(m) { if (this.onmessage) this.onmessage({ data: JSON.stringify(m) }); }
  };` });

await send('Page.navigate', { url: `${BASE}/batray/?test` }); await sleep(2500);
await evalJs(`localStorage.setItem('batray_cutoff_mode', 'v'); localStorage.setItem('batray_cutoff_v', '46'); localStorage.setItem('batray_cutoff_pct', '10'); localStorage.removeItem(window.__batrayTest.tabKey('share_last')); 1`);
await send('Page.navigate', { url: `${BASE}/batray/?test&n=2` }); await sleep(2500);
await evalJs(`document.getElementById('connectBig').click(); 1`); await sleep(1500);
await evalJs(`{ const say = (b) => { window.__spoke++; window.__notify(b); }; window.__spoke = 0; say([${[...AIO_32S_DEV].join()}]); setInterval(say, 200, [${[...OWNER_32S_CELL].join()}]); } 1`); await sleep(1500);
await evalJs(`document.getElementById('share').click(); 1`); await sleep(300);
await evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(1200);
const said = () => evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey(new URL(window.__batrayTest.pubLink()).hash.replace('#k=', ''));
  const out = [];
  for (const m of window.__wsSent.filter((x) => x.type === 'd')) { const e = await L.decrypt(key, Uint8Array.from(atob(m.b), (c) => c.charCodeAt(0))); out.push({ k: e.k, t: e.t, r: e.r ? { t: e.r.t, id: e.r.id } : null, cut: e.k === 'hello' ? e.v.cut : undefined }); }
  return out;
})()`);
await evalJs(`window.__wsAll.at(-1).push({ type: 'status', viewers: 1, live: true }); 1`); await sleep(400);
await evalJs(`window.__wsSent.length = 0; 1`);
const seen0 = await evalJs(`window.__spoke`); await sleep(12_000);
const seen = await evalJs(`window.__spoke`) - seen0, all = await said();
const data = all.filter((m) => m.k === 'data'), gaps = data.slice(1).map((m, i) => m.t - data[i].t);
check('the battery speaks faster than once a second here', seen > 14, seen);
check('its viewers get about one reading a second; only one with a stored row comes sooner', data.length >= 8 && data.length <= 16 && gaps.every((g, i) => g >= 895 || data[i + 1].r), { n: data.length, gaps });
const rows = data.filter((m) => m.r).map((m) => m.r);
check('every stored row goes along, none twice', rows.length >= 3 && rows.slice(1).every((r, i) => r.t - rows[i].t >= 2900 && r.t - rows[i].t < 4300), rows);
const hello = all.filter((m) => m.k === 'hello').at(-1);
check('the hello has the cut-off; a battery that has taught nothing yet is not in it', hello && hello.cut.mode === 'v' && hello.cut.v === 46 && JSON.stringify(hello.cut.learned) === '{}', hello);

// two stored days with one discharge under the voltage: the battery has taught it, and the next hello says so
await evalJs(`(async () => {
  const D = 86400000, today = Math.floor(Date.now() / D) * D, rows = [];
  for (const d of [2, 1]) for (let m = 0; m < 330; m++) rows.push({ t: today - d * D + 3600000 + m * 240000, p: 'n11', soc: 60, v: 50, i: -8 });   // two 22 h days, a row per 4 min
  const t0 = today - D + 3600000 + 330 * 240000;
  rows.push({ t: t0, p: 'n11', soc: 33, v: 46.6, i: -12 }, { t: t0 + 3000, p: 'n11', soc: 33, v: 46.3, i: -12 }, { t: t0 + 6000, p: 'n11', soc: 33, v: 47.6, i: 0 });   // the inverter cut: the load gone
  return window.__batrayTest.histSeed(rows);
})()`);
await evalJs(`{ const v = document.getElementById('cutoffV'); v.value = '46.5'; v.dispatchEvent(new Event('change')); } 1`);
let own = null;
for (let i = 0; i < 40; i++) { own = await evalJs(`window.__batrayTest.cutState()`); if (own.learn && own.learn.ready) break; await sleep(100); }
await evalJs(`window.__wsSent.length = 0; 1`); await sleep(10_500);
const told = (await said()).filter((m) => m.k === 'hello').at(-1), one = told ? Object.values(told.cut.learned) : [];
check('what this battery taught is in the hello', own.learn && own.learn.ready && one.length === 1 && one[0].v === 46.5 && one[0].soc === own.learn.soc && one[0].n === own.learn.n, { own, told });

// ---- a viewer ----
const KEY = 'AAAAAAAAAAAAAAAAAAAAAA';
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=3#k=${KEY}` }); await sleep(2500);
const tell = (k, v, p = { id: '*', name: '*' }) => evalJs(`(async () => {
  const L = await import('/batray/live-logic.js'), key = await L.importKey('${KEY}'), sock = window.__wsAll.at(-1);
  const b = await L.encrypt(key, ${JSON.stringify({ k, v, p })} && { ...${JSON.stringify({ k, v, p })}, t: Date.now() });
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  sock.push({ type: 'status', viewers: 1, live: true }); sock.push({ type: 'd', b: btoa(s) }); return 1;
})()`);
const cut = () => evalJs(`window.__batrayTest.cutState()`);
const setting = { mode: 'v', pct: 10, v: 46 }, l = { ready: true, v: 46, soc: 17.4, n: 5, min: 14, max: 21, hours: 300 };
await tell('packs', [{ id: 'a', name: 'A', demo: false, connected: true }]);
await tell('hello', { channel: 'x', version: '0.9.116', cut: { ...setting, learned: { a: l } } }); await sleep(600);
let c = await cut();
check('a viewer goes by what the reader learned, at once', c.pct === 17 && c.learn && c.learn.ready === true && c.learn.n === 5, c);
await tell('hello', { channel: 'x', version: '0.9.116', cut: { ...setting, learned: { b: l } } }); await sleep(600);
c = await cut();
check('another battery\'s is not taken for it', c.pct !== 17, c);
await tell('hello', { channel: 'x', version: '0.9.115', cut: setting }); await sleep(600);
c = await cut();
check('a reader before this version: as it was', c.v === 46 && !(c.learn && c.learn.ready), c);
for (const bad of [5, 'x', [1], { a: 'x' }, { a: { ready: true, v: 46, soc: 999, n: 1 } }, null]) await tell('hello', { channel: 'x', version: '1', cut: { ...setting, learned: bad } });
await sleep(400);
c = await cut();
check('junk from the link changes nothing', c.v === 46 && !(c.learn && c.learn.ready), c);
const errs = await logs('/ERROR|UNHANDLED/');
check('no errors in the log', errs.length === 0, errs);
console.log(fails ? `${fails} failed` : 'all passed'); ws.close(); process.exit(fails ? 1 : 0);
