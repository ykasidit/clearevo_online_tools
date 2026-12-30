// BatRay by ClearEvo.com - tests (browser/review9_sonnet_two_packs.mjs): review of 0.9.116. Two batteries: stored rows must reach viewers in the order of their ids.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
import { OWNER_32S_CELL, AIO_32S_DEV } from '../batray_frames.js';
const PORT = +(process.env.PORT || 8741), CDP = +(process.env.CDP || 9741);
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
// batteries over a fake Web Bluetooth; each chooser call gives the next one
const FAKE = `
  const make = (n) => {
    const char = new EventTarget();
    char.startNotifications = async () => char;
    char.writeValueWithoutResponse = async () => {};
    const dev = new EventTarget(); dev.id = 'fake-' + n; dev.name = n;
    const gatt = { connected: false,
      connect: async () => { gatt.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async () => char }) }; },
      disconnect: () => { if (!gatt.connected) return; gatt.connected = false; dev.dispatchEvent(new Event('gattserverdisconnected')); } };
    dev.gatt = gatt;
    return { dev, say: (bytes) => { char.value = new DataView(Uint8Array.from(bytes).buffer); char.dispatchEvent(new Event('characteristicvaluechanged')); } };
  };
  window.__bat = [make('n11'), make('m00')]; let chosen = 0;
  navigator.bluetooth = { requestDevice: async () => window.__bat[chosen++].dev, getAvailability: async () => true, getDevices: async () => window.__bat.map((b) => b.dev) };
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
await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); 1`);
const say = (i, b) => evalJs(`window.__bat[${i}].say([${[...b].join()}]); 1`);
const rowsSent = () => evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey(new URL(window.__batrayTest.pubLink()).hash.replace('#k=', ''));
  const out = [];
  for (const m of window.__wsSent.filter((x) => x.type === 'd')) { const e = await L.decrypt(key, Uint8Array.from(atob(m.b), (c) => c.charCodeAt(0))); if (e.k === 'data' && e.r) out.push({ pack: e.p.name, id: e.r.id }); }
  return out;
})()`);
async function connect(i, button) {
  await evalJs(`document.querySelector('${button}').click(); 1`); await sleep(1000);
  await say(i, AIO_32S_DEV); await say(i, OWNER_32S_CELL); await sleep(500);
}
async function share() {
  await evalJs(`document.getElementById('share').click(); 1`); await sleep(300);
  await evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(1200);
  await evalJs(`window.__wsAll.at(-1).push({ type: 'status', viewers: 1, live: true }); 1`); await sleep(300);
}
// what a viewer's copy makes of the rows in the order they are sent (its own rule, history-logic replicaDecision)
const gapsAtViewer = (rows) => evalJs(`(async () => {
  const H = await import('/batray/history-logic.js'), today = H.dayKey(Date.now());
  const hs = { contig: ${0} }, rows = ${JSON.stringify(rows)}, gaps = [];
  hs.contig = Math.min(...rows.map((r) => r.id)) - 1;
  for (const r of rows) if (H.replicaDecision(hs, { id: r.id, t: Date.now() }, today).action === 'gap') gaps.push(r.id);
  return { gaps, completeTo: hs.contig };
})()`);
await connect(0, '#connectBig');
await connect(1, '#addPack');
await share();
await sleep(3500); await evalJs(`window.__wsSent.length = 0; 1`);
// both batteries due for a row: n11 then m00
await say(0, OWNER_32S_CELL); await sleep(500); await say(1, OWNER_32S_CELL); await sleep(2400);
await say(0, OWNER_32S_CELL); await sleep(200);                        // 2.9 s: a reading, no row yet
await say(0, OWNER_32S_CELL); await sleep(500);                        // 3.1 s: n11's row, too soon after the last send: held
await say(1, OWNER_32S_CELL); await sleep(600);                        // 3.6 s: m00's row (the next id) goes at once
await say(0, OWNER_32S_CELL); await sleep(600);                        // 4.2 s: now n11's row goes
const rows = await rowsSent(), v = await gapsAtViewer(rows);
check('rows of two batteries are sent in the order of their ids: the viewer sees no hole', rows.length >= 4 && v.gaps.length === 0, { rows, v });
const errs = await logs('/ERROR|UNHANDLED/');
check('no errors in the log', errs.length === 0, errs);
console.log(fails ? `${fails} failed` : 'all passed'); ws.close(); process.exit(fails ? 1 : 0);
