// BatRay by ClearEvo.com - tests (batray_status.mjs): the reader status over the real page, the viewer's offline box, the boot trail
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
// Owner ask 2026-10-06 ("ensure logs have the last state; show the viewer when the reader was last seen and how").
// The relay is a fake WebSocket in the page: the reader's sent messages are kept in window.__wsSent, and the viewer
// test pushes what the room would send (a status with `gone`, a retained status envelope encrypted with the link key).
// The boot trail is tested by blocking the app module itself - the blank tab of 2026-10-05.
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

// ---- 1. the reader sends its status when a share starts, and as last words ----
await send('Page.navigate', { url: `${BASE}/batray/?test` }); await sleep(2500);
// stored log files are needed for Browse logs below: tick "keep debug logs" (off until ticked since 0.9.75)
await evalJs(`localStorage.setItem('batray_debuglog', '1'); 1`);
await send('Page.navigate', { url: `${BASE}/batray/?test&logon=1` }); await sleep(2500);
const st = await evalJs('window.__batrayTest.statusState()');
check('the reader builds its status at start and logs it (no share yet: nothing sent)', st.last && st.last.why === 'start' && !st.sent, st);
let lines = await logs('/^\\S+\\s+status: why=start/');
check('the start status is in the log with the phone facts', lines.length === 1 && /hist=\S+ log=\S+ chrome \d+ \S+ missing=\S+ wake=\S+ tone=\S+ share=off net=online/.test(lines[0]), lines);
await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); document.getElementById('share').click(); 1`); await sleep(300);
await evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(1500);
const decryptAll = `(async () => {
  const L = await import('/batray/live-logic.js');
  const link = window.__batrayTest.pubLink(); const k = new URL(link).hash.replace('#k=', '');
  const key = await L.importKey(k);
  const out = [];
  for (const m of window.__wsSent.filter((x) => x.type === 'd' && x.slot === 'status')) out.push(await L.decrypt(key, Uint8Array.from(atob(m.b), (c) => c.charCodeAt(0))));
  return out;
})()`;
let sent = await evalJs(decryptAll);
check('sharing: one status envelope in the retained slot "status" once the socket is up, encrypted, why=online and sharing on', sent.length === 1 && sent[0].k === 'status' && sent[0].v.why === 'online' && sent[0].v.sharing === true && sent[0].p.id === '*', sent.map((e) => e.v && e.v.why));
// 0.9.91 (review round 1): a freeze closes the share socket at once with 4004 'frozen' - the relay records the end and
// viewers read "Chrome froze its page" from it; 0.9.92: the last-words status, encrypted ahead at each status tick, is
// sent just before the close; the resume reopens the socket and the room gets a fresh status
const pubSock = `[...window.__wsAll].reverse().find((x) => /role=pub/.test(x.url))`;
const before = await evalJs(`window.__wsAll.length`);
await evalJs(`document.dispatchEvent(new Event('freeze')); 1`); await sleep(400);
const fz = await evalJs(`({ closed: ${pubSock}.readyState === 3 })`);
check('a freeze closes the share socket at once, and says so in the log', fz.closed && (await logs('/freeze: closing the share socket \\(4004 frozen\\)/')).length === 1, fz);
await evalJs(`document.dispatchEvent(new Event('resume')); 1`); await sleep(1500);
sent = await evalJs(decryptAll);
check('the freeze still sends its last words (made ahead at the last status tick, review round 2); the resume reopens at once and the room gets a fresh status', (await evalJs(`window.__wsAll.length`)) > before && (await evalJs(`${pubSock}.readyState`)) === 1 && sent.map((e) => e.v.why).join(',') === 'online,freeze,online', sent.map((e) => e.v.why));
lines = await logs('/status: why=(freeze|resume)/');
check('...the freeze and the resume are in the log', lines.length === 2, lines);
await evalJs(`window.__batrayTest.statusTick('tick'); 1`); await sleep(300);
check('a minute tick with nothing changed sends nothing more', (await evalJs(decryptAll)).length === 3, null);
const rec = await evalJs(`(() => { window.__batrayTest.memTick(); return JSON.parse(localStorage.getItem(window.__batrayTest.tabKey('lastrun'))); })()`);
check('the last-run record carries the last status', rec && rec.status && rec.status.why === 'tick' && rec.status.sharing === true, rec && rec.status);

// ---- 2. the next start logs that status ----
await send('Page.navigate', { url: `${BASE}/batray/?test&n=2` }); await sleep(2500);
lines = await logs('/its last status \\(\\d+ s before this start\\): why=/');
check('the next start logs the previous run\'s last status', lines.length === 1, lines);

// ---- 3. the boot trail: a load whose app module never ran (the blank tab) ----
await send('Network.setBlockedURLs', { urls: ['*app.js*'] });
await send('Page.navigate', { url: `${BASE}/batray/?test&n=3` }); await sleep(13500);
const fail = await evalJs(`({ shown: !document.getElementById('bootFail').hidden, txt: document.getElementById('bootFail').textContent, boot: JSON.parse(localStorage.getItem('batrayTab:' + sessionStorage.getItem('batray_tab') + ':boot')) })`);
check('a page whose module never runs shows "BatRay did not start" after 12 s and records its stages', fail.shown && /did not start/.test(fail.txt) && fail.boot.st.map((x) => x[0]).join(',').startsWith('html') && fail.boot.st.some((x) => x[0] === 'stuck'), fail);
check('...with the failed script in the record', !!(fail.boot.err && /app\.js/.test(fail.boot.err)), fail.boot);
await send('Network.setBlockedURLs', { urls: [] });
await send('Page.navigate', { url: `${BASE}/batray/?test&n=4` }); await sleep(2500);
lines = await logs('/PREVIOUS PAGE LOAD|its error|module never ran/');
check('the next start names it: never finished starting, its error, the module never ran', lines.length === 3 && /NEVER FINISHED STARTING/.test(lines[0]) && /app\.js/.test(lines[1]), lines);
await send('Page.navigate', { url: `${BASE}/batray/?test&n=5` }); await sleep(2500);
check('a normal start after a normal start says nothing about it', (await logs('/PREVIOUS PAGE LOAD/')).length === 0);
const b = await evalJs(`JSON.parse(localStorage.getItem('batrayTab:' + sessionStorage.getItem('batray_tab') + ':boot')).st.map((x) => x[0])`);
check('a normal load reaches html, module, ready', b.join(',') === 'html,module,ready', b);

// ---- 4. Browse: every stored log file can be uploaded ----
await evalJs(`window.__batrayTest.flushLog(); 1`); await sleep(600);
void evalJs(`window.__batrayTest.openBrowse('log'); 1`); await sleep(800);
const items = await evalJs(`[...document.querySelectorAll('#sheetItems .item')].map((i) => ({ up: !!i.querySelector('[data-up]'), del: !!i.querySelector('[data-del]') }))`);
check('Browse logs: each file has Upload and Delete', items.length > 0 && items.every((i) => i.up && i.del), items);
await evalJs(`document.querySelector('#sheetItems [data-up]').click(); 1`); await sleep(500);
const up = await evalJs(`({ kind: window.__batrayTest.uiState().sheet && window.__batrayTest.uiState().sheet.kind })`);
check('Upload on a file asks first (the upload warning sheet)', up.kind === 'upload', up);
await evalJs(`document.querySelector('#sheetActs [data-act="cancel"]') ? document.querySelector('#sheetActs [data-act="cancel"]').click() : document.getElementById('sheetBack').click(); 1`); await sleep(300);

// ---- 5. the viewer: the reader away, what the room kept, what the relay saw ----
const KEY = 'qOZe1xrVxvTfYHUobOqjmg';
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=6#k=${KEY}` }); await sleep(2500);
await evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey('${KEY}');
  const sock = window.__wsAll[window.__wsAll.length - 1];
  const now = Date.now(), at = now - 3 * 3600_000 - 5 * 60_000;
  const v = { why: 'hidden', t: at, up: 86400, ver: '0.9.71', sid: 'r1d2', vis: false, bat: { pct: 34, chg: false }, mem: { used: 31, limit: 4096, pct: 1 }, sto: { used: 26, quota: 60000 }, hist: { backend: 'opfs', days: 5, rows: 8174, pend: 0, fails: 0 }, log: { on: true, files: 4, kb: 5323 }, br: 'chrome 154', os: 'android', miss: [], wake: true, sharing: true, net: { on: true, type: 'wifi' }, packs: [{ name: 'm-00', conn: true, at: at - 2000, soc: 78, v: 52.1, a: -5.6 }], prev: { clean: true, at: at - 86400_000 } };
  const b = await L.encrypt(key, { k: 'status', p: { id: '*', name: '*' }, t: at, v });
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  sock.push({ type: 'status', viewers: 1, live: false, gone: { ago: 3 * 3600_000, code: 1006, reason: '' } });
  sock.push({ type: 'd', b: btoa(s), ago: 3 * 3600_000 + 5 * 60_000 });
  return 1;
})()`);
await sleep(2500);
const box = await evalJs(`({ shown: !document.getElementById('readerOff').hidden, txt: document.getElementById('readerOff').innerText, rs: window.__batrayTest.readerState() })`);
check('the viewer shows the reader offline box: since when (3 h ago), how (screen off then quiet), the last reading, the phone', box.shown && /Reader offline since \d{4}-\d\d-\d\d \d\d:\d\d \(3 h( \d+ min)? ago\)/.test(box.txt) && /screen went off/.test(box.txt) && /m-00 78 % · 52\.1 V · -5\.6 A/.test(box.txt) && /phone battery 34 %, not charging/.test(box.txt), box);
check('the relay\'s word on the socket end is kept (code 1006)', box.rs.gone && box.rs.gone.code === 1006 && box.rs.reader === false, box.rs);
lines = await logs('/reader status \\(kept by the room|reader offline box|reader socket ended/');
check('the viewer log has the reader\'s status, the box text and the relay\'s close record', lines.length >= 3, lines);
await evalJs(`document.getElementById('readerOff').click(); 1`); await sleep(400);
const sh = await evalJs(`({ kind: window.__batrayTest.uiState().sheet && window.__batrayTest.uiState().sheet.kind, rows: [...document.querySelectorAll('#sheetRows .k')].map((e) => e.textContent) })`);
check('tapping the box opens the Reader phone sheet with every fact', sh.kind === 'reader' && ['Last status', 'm-00', 'Phone battery', 'Browser', 'History store', 'Page memory', 'Storage used', 'Debug log', 'Missing features', 'Page', 'Network', 'Page running for', 'The run before', 'Version', 'Connection close code'].every((k) => sh.rows.includes(k)), sh);
await evalJs(`document.querySelector('#sheetActs [data-act="ok"]').click(); 1`); await sleep(300);
check('More has a Reader phone button on the viewer', await evalJs(`!document.getElementById('readerPhone').hidden`));
for (const [w, h] of [[500, 900], [1440, 900]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }); await sleep(500);
  const r = await evalJs(`(() => { const b = document.getElementById('readerOff').getBoundingClientRect(); return { w: b.width, right: b.right, vw: innerWidth, h: b.height }; })()`);
  check(`${w}px: the box fits the width`, r.w > 0 && r.right <= r.vw && r.h > 30, r);
}
await send('Emulation.clearDeviceMetricsOverride');

// ---- 6. a viewer joins a room that still keeps a slot of the reader's pack under an OLD id (owner's viewer, 2026-10-05
// 15:29: one bank, but a second "n11" chip that never went live). First-seen order, as the room replays it: hello, the
// newest pack list (n11 under its new id), then pack slots - slot 0 from before the id changed, slot 1 the live one.
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=7#k=${KEY}` }); await sleep(2500);
await evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey('${KEY}');
  const sock = window.__wsAll[window.__wsAll.length - 1];
  const now = Date.now();
  const send = async (env, slot, ago) => { const b = await L.encrypt(key, env); let s = ''; for (const x of b) s += String.fromCharCode(x); sock.push({ type: 'd', b: btoa(s), slot, ago }); };
  const d = { soc: 64, packV: 52.4, current: -3.1, power: -162, cells: [{ v: 3.27 }, { v: 3.28 }], cellSum: 6.55, plausible: true, variant: 'JK02_32S' };
  sock.push({ type: 'status', viewers: 1, live: false, gone: { ago: 852_000, code: 1006, reason: '' } });
  await send({ k: 'hello', p: { id: '*', name: '*' }, t: now - 852_000, v: { channel: 'seahut-n11', version: '0.9.69' } }, 'hello', 852_000);
  await send({ k: 'packs', p: { id: '*', name: '*' }, t: now - 852_000, v: [{ id: 'bt-NEWid0000000000', name: 'n11', demo: false, connected: true }] }, 'packs', 852_000);
  await send({ k: 'info', p: { id: 'bt-OLDid0000000000', name: 'n11' }, t: now - 86_400_000, v: { model: 'JK_PB2A16S20P' } }, 'info0', 86_400_000);
  await send({ k: 'settings', p: { id: 'bt-OLDid0000000000', name: 'n11' }, t: now - 86_400_000, v: {} }, 'settings0', 86_400_000);
  await send({ k: 'data', p: { id: 'bt-OLDid0000000000', name: 'n11' }, t: now - 86_400_000, v: d }, 'data0', 86_400_000);
  await send({ k: 'data', p: { id: 'bt-NEWid0000000000', name: 'n11' }, t: now - 852_000, v: d }, 'data1', 852_000);
  return 1;
})()`);
await sleep(1500);
const pk = await evalJs(`window.__batrayTest.packIds()`);
check('one bank, one pack: the old id\'s retained slots add no second "n11"', pk.length === 1 && pk[0] === 'bt-NEWid0000000000', pk);
lines = await logs('/live: an old retained .* of pack "n11" \\(bt-OLDid00000.*ignored - the reader lists only 1 pack/');
check('...the log says once that an old retained slot was ignored', lines.length === 1, await logs('/live: (pack|an old)/'));
check('...and that n11 came from the reader\'s list', (await logs('/live: pack "n11" added \\(bt-NEWid00000.*from the reader.s pack list/')).length === 1, await logs('/live: (pack|an old)/'));

// ---- 6b. two packs, the reader online, its Bluetooth link to one of them down (owner's viewer log 2026-11-21: the viewer
// opened on m-00, whose last reading was 12 h old, and said "Reconnecting to the live stream" and "viewing m-00 live"
// while the stream was up and s-01 streamed). The viewer must open on the live pack and name the real cause on the other.
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=8#k=${KEY}` }); await sleep(2500);
await evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey('${KEY}');
  const sock = window.__wsAll[window.__wsAll.length - 1];
  const now = Date.now();
  const send = async (env, slot, ago) => { const b = await L.encrypt(key, env); let s = ''; for (const x of b) s += String.fromCharCode(x); sock.push({ type: 'd', b: btoa(s), slot, ago }); };
  const d = (soc) => ({ soc, packV: 52.2, current: -15.8, power: -825, cells: [{ v: 3.26 }, { v: 3.27 }], cellSum: 6.53, plausible: true, variant: 'JK02_32S' });
  sock.push({ type: 'status', viewers: 1, live: true });
  await send({ k: 'hello', p: { id: '*', name: '*' }, t: now - 1000, v: { channel: 'backyard', version: '0.9.86' } }, 'hello', 1000);
  await send({ k: 'packs', p: { id: '*', name: '*' }, t: now - 1000, v: [{ id: 'bt-M00', name: 'm-00', demo: false, connected: false }, { id: 'bt-S01', name: 's-01', demo: false, connected: true }] }, 'packs', 1000);
  await send({ k: 'data', p: { id: 'bt-M00', name: 'm-00' }, t: now - 12 * 3600_000, v: d(43) }, 'data0', 12 * 3600_000);
  await send({ k: 'data', p: { id: 'bt-S01', name: 's-01' }, t: now - 1000, v: d(51) }, 'data1', 1000);
  return 1;
})()`);
await sleep(1500);
const vw = () => evalJs(`({ on: (document.querySelector('.pchip.on') || {}).dataset?.pack, stat: document.getElementById('stat').textContent, off: document.getElementById('offlineTxt').textContent })`);
let pv = await vw();
check('the viewer opens on the live pack (s-01), not the one with a 12 h old reading', pv.on === 'bt-S01' && /s-01/.test(pv.stat) && !/m-00/.test(pv.stat), pv);
check('...and logs why it switched', (await logs('/live: showing s-01 \\(live\\) instead of m-00/')).length === 1, await logs('/live: showing/'));
await evalJs(`document.querySelector('.pchip[data-pack="bt-M00"]').click(); 1`); await sleep(500);
pv = await vw();
check('tapping m-00: the status names its Bluetooth link, never "live" or "reconnecting to the live stream"', pv.on === 'bt-M00' && /m-00: the reader has no Bluetooth link since /.test(pv.stat) && !/live|Reconnecting/i.test(pv.stat), pv);
check('...the card says the reader is online without a link to m-00, with the last reading time', /reader phone is online, but it has no Bluetooth link to m-00 right now \(last reading /.test(pv.off) && !/Reconnecting/.test(pv.off), pv);
await sleep(2500);
check('...the person\'s tap stands: no switch back to s-01 on the next tick', (await vw()).on === 'bt-M00');
// the reader's person renames a battery (the Android app): the viewer shows the new name and asks its copy of the history
// under the first one; a reader that sends no key (the page) is asked for by its label, as ever
await evalJs(`(async () => {
  const L = await import('/batray/live-logic.js'), key = await L.importKey('${KEY}'), sock = window.__wsAll[window.__wsAll.length - 1], now = Date.now();
  const b = await L.encrypt(key, { k: 'packs', p: { id: '*', name: '*' }, t: now, v: [{ id: 'bt-M00', name: 'm-00', demo: false, connected: false }, { id: 'bt-S01', name: 'Hut', key: 's-01', demo: false, connected: true }] });
  let s = ''; for (const x of b) s += String.fromCharCode(x); sock.push({ type: 'd', b: btoa(s) }); return 1;
})()`); await sleep(500);
const names = await evalJs(`[window.__batrayTest.packNames('bt-S01'), window.__batrayTest.packNames('bt-M00')]`);
check('a battery renamed at the reader keeps its history at the viewer', JSON.stringify(names) === '[["Hut","s-01"],["m-00","m-00"]]', names);

// ---- 6c. the cut-off on a viewer (2026-11-27, owner: "viewer can set separate from reader, just default from reader"):
// the reader's setting arrives in its hello; the viewer's own change is kept for that room only and never touches the
// reader's keys; "Use the reader's" goes back ----
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=9#k=${KEY}` }); await sleep(2500);
await evalJs(`localStorage.removeItem('batray_cutoff_view'); localStorage.setItem('batray_cutoff_mode', 'pct'); localStorage.setItem('batray_cutoff_pct', '10'); 1`);
await evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey('${KEY}');
  const sock = window.__wsAll[window.__wsAll.length - 1];
  const b = await L.encrypt(key, { k: 'hello', p: { id: '*', name: '*' }, t: Date.now(), v: { channel: 'seahut-n11', version: '0.9.99', cut: { mode: 'v', pct: 10, v: 46 } } });
  let s = ''; for (const x of b) s += String.fromCharCode(x); sock.push({ type: 'status', viewers: 1, live: true }); sock.push({ type: 'd', b: btoa(s), slot: 'hello', ago: 1000 });
  return 1;
})()`);
await sleep(800);
const cutUi = () => evalJs(`({ v: document.getElementById('cutModeV').checked, volts: document.getElementById('cutoffV').value, pct: document.getElementById('cutoff').value, src: document.getElementById('cutSrc').hidden ? '' : document.getElementById('cutSrc').textContent, use: !document.getElementById('cutUseReader').hidden, from: window.__batrayTest.cutState().from })`);
let cu = await cutUi();
check('a viewer starts from the reader\'s cut-off (46 V, from the hello) and says so', cu.v && cu.volts === '46' && cu.from === 'reader' && /reader's cut-off/.test(cu.src) && !cu.use, cu);
await evalJs(`{ const c = document.getElementById('cutoff'); c.value = '20'; c.dispatchEvent(new Event('change')); } 1`); await sleep(300);
cu = await cutUi();
const keys = await evalJs(`({ view: JSON.parse(localStorage.getItem('batray_cutoff_view') || '{}'), mode: localStorage.getItem('batray_cutoff_mode'), pct: localStorage.getItem('batray_cutoff_pct') })`);
check('the viewer\'s own change: 20 % for this room only, the reader\'s 46 V named, "Use the reader\'s" offered', !cu.v && cu.pct === '20' && cu.from === 'own' && /reader uses 46\.0 V/.test(cu.src) && cu.use && keys.view.AbCdEfGhIjKlMnOpQrStUv && keys.view.AbCdEfGhIjKlMnOpQrStUv.pct === 20, { cu, keys });
check('...and it never touches this device\'s own reader setting', keys.mode === 'pct' && keys.pct === '10', keys);
await evalJs(`document.getElementById('cutUseReader').click(); 1`); await sleep(300);
cu = await cutUi();
check('"Use the reader\'s" goes back to 46 V', cu.v && cu.volts === '46' && cu.from === 'reader' && !cu.use, cu);

// ---- 7. the reader PHONE's battery (0.9.80, owner: the seahut reader phone died, its charger was not connected) ----
// viewer side: the reader's statuses, as the room delivers them, say charging, then not, then low, then charging again
const sendStatus = (bat, packs = []) => evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey('${KEY}');
  const sock = window.__wsAll[window.__wsAll.length - 1];
  const now = Date.now();
  const v = { why: 'charging', t: now, up: 600, ver: '0.9.80', sid: 'r1d2', vis: true, bat: ${JSON.stringify(bat)}, mem: null, sto: { used: 26, quota: 60000 }, hist: null, log: null, br: 'chrome 141', os: 'android', miss: [], wake: true, sharing: true, net: { on: true, type: 'wifi' }, packs: ${JSON.stringify(packs)}, prev: null, setup: null };
  sock.push({ type: 'status', viewers: 1, live: true });
  const b = await L.encrypt(key, { k: 'status', p: { id: '*', name: '*' }, t: now, v });
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  sock.push({ type: 'd', b: btoa(s) });
  return 1;
})()`);
const warnNow = () => evalJs(`({ shown: !document.getElementById('phoneWarn').hidden, text: document.getElementById('phoneWarn').textContent, low: document.getElementById('phoneWarn').classList.contains('low') })`);
await sendStatus({ pct: 80, chg: true }); await sleep(600);
let pw = await warnNow();
check('viewer: the reader phone charges - no warning line', !pw.shown, pw);
await sendStatus({ pct: 79, chg: false }); await sleep(600);
pw = await warnNow();
check('...unplugged: the line says so (79 %, not charging, plug it in)', pw.shown && /Reader phone: 79 %, not charging/.test(pw.text) && /Plug it in/.test(pw.text) && !pw.low, pw);
check('...and the viewer is told once: a log line and an alert (no channel on in the test: the alert is logged)', (await logs('/reader phone: unplugged \\(79 %/')).length === 1 && (await logs('/alert.*Reader phone unplugged/')).length === 1, await logs('/reader phone|alert/'));
await sendStatus({ pct: 20, chg: false }); await sleep(600);
pw = await warnNow();
check('...at 20 %: the line turns red, "battery low", and the low alert fires once', pw.shown && pw.low && /battery low/.test(pw.text) && (await logs('/alert.*Reader phone battery low/')).length === 1, pw);
await sendStatus({ pct: 18, chg: false }); await sleep(400);
check('...no second low alert in the same dip', (await logs('/alert.*Reader phone battery low/')).length === 1);
await sendStatus({ pct: 18, chg: true }); await sleep(600);
pw = await warnNow();
check('...plugged in again: the line goes, "charging again" is said', !pw.shown && (await logs('/alert.*Reader phone charging again/')).length === 1, pw);
for (const [w, h] of [[500, 900], [1440, 900]]) {
  await sendStatus({ pct: 12, chg: false }); await sleep(300);
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }); await sleep(300);
  const r = await evalJs(`(() => { const b = document.getElementById('phoneWarn').getBoundingClientRect(); return { left: b.left, right: b.right, vw: innerWidth, h: b.height, sw: document.documentElement.scrollWidth }; })()`);
  check(`${w}px: the reader-phone line fits`, r.h > 10 && r.left >= 0 && r.right <= r.vw && r.sw <= r.vw, r);
}
await send('Emulation.clearDeviceMetricsOverride');

// link quality (0.9.111, owner 2026-12-03 after the n11 sea hut logs): the reader's status names the drops and failed
// reconnects of the last hour per pack; a viewer showing that pack says so when the link is weak
await evalJs(`(() => { const T = window.__batrayTest; if (!T.activeLabel()) T.remoteTake('n11', { soc: 50, packV: 52, current: 1, power: 52, cells: [{ v: 3.25 }, { v: 3.26 }] }, Date.now(), null); return 1; })()`); await sleep(300);   // the viewer shows a pack of the reader
const name = await evalJs(`window.__batrayTest.activeLabel()`);
const linkNow = () => evalJs(`({ shown: !document.getElementById('linkWarn').hidden, text: document.getElementById('linkWarn').textContent })`);
await sendStatus({ pct: 90, chg: true }, [{ name, conn: true, at: Date.now(), soc: 50, v: 52, a: 1, drops: 2, fails: 4 }]); await sleep(1500);
let lk = await linkNow();
check('viewer: two drops in the hour - no link line', !lk.shown, { lk, name });
await sendStatus({ pct: 90, chg: true }, [{ name, conn: true, at: Date.now(), soc: 50, v: 52, a: 1, drops: 15, fails: 40 }]); await sleep(1500);
lk = await linkNow();
check(`viewer: the reader says 15 drops and 40 failed reconnects in the hour for ${name} - the viewer shows "weak Bluetooth link"`, lk.shown && new RegExp(`Weak Bluetooth link to ${name}: 15 drops and 40 failed reconnects in the last hour`).test(lk.text), { lk, name });
await sendStatus({ pct: 90, chg: true }, [{ name, conn: true, at: Date.now(), soc: 50, v: 52, a: 1 }]); await sleep(1500);
check('viewer: a status without counts (an older reader) shows no link line', !(await linkNow()).shown);

// reader side: the phone running the reader is unplugged - it says so itself, and the setup sign shows
await send('Page.navigate', { url: `${BASE}/batray/?test&power=1` }); await sleep(1500);
await evalJs(`sessionStorage.setItem('fakeBattery', '1'); 1`);
await send('Page.navigate', { url: `${BASE}/batray/?test&power=2` }); await sleep(3000);
await evalJs(`(() => { window.__bat.charging = false; window.__bat.level = 0.37; window.__bat.dispatchEvent(new Event('chargingchange')); return 1; })()`); await sleep(600);
const rd = await evalJs(`({ toast: document.getElementById('toast').textContent, items: (() => { window.__batrayTest.statusTick('tick'); const st = window.__batrayTest.statusState().last; return st && st.setup ? st.setup.missing : null; })(), bat: window.__batrayTest.statusState().last ? window.__batrayTest.statusState().last.bat : null })`);
check('reader: unplugged - a toast on this phone ("not charging (37 %)"), the status carries it, the checklist names charging', /This phone is not charging \(37 %\)/.test(rd.toast) && rd.bat && rd.bat.pct === 37 && rd.bat.chg === false && rd.items && rd.items.includes('charging'), rd);
check('...and its log says so', (await logs('/battery: charging=false/')).length === 1);
await evalJs(`sessionStorage.removeItem('fakeBattery'); 1`);

// ---- 8. 0.9.89 (owner 2026-11-21): a viewer's Upload log asks the reader for its own log, so the two come together ----
// reader side: the room forwards {type:'log-req', from, nonce}; the reader uploads only with its own debug log on and
// answers that one viewer (encrypted, addressed, never retained)
await evalJs(`localStorage.setItem('batray_debuglog', '1'); 1`);
await send('Page.navigate', { url: `${BASE}/batray/?test&logreq=1` }); await sleep(2500);
await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); document.getElementById('share').click(); 1`); await sleep(300);
await evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(1500);
const ask = (nonce) => evalJs(`(() => { const s = [...window.__wsAll].reverse().find((x) => /role=pub/.test(x.url)); s.push({ type: 'log-req', from: 'v1', nonce: ${JSON.stringify(nonce)} }); return 1; })()`);
const answers = () => evalJs(`(async () => {
  const L = await import('/batray/live-logic.js');
  const key = await L.importKey(new URL(window.__batrayTest.pubLink()).hash.replace('#k=', ''));
  const out = [];
  for (const m of window.__wsSent.filter((x) => x.type === 'd' && x.to === 'v1')) { const e = await L.decrypt(key, Uint8Array.from(atob(m.b), (c) => c.charCodeAt(0))); out.push({ k: e.k, v: e.v, slot: m.slot || null }); }
  return out;
})()`);
await evalJs(`window.__logUps = 0; 1`);
await ask('askOne'); await sleep(1500);
let an = await answers();
check('reader, debug on: a viewer\'s ask uploads now and answers that viewer only with the id, never retained', an.length === 1 && an[0].k === 'log-id' && an[0].v.nonce === 'askOne' && an[0].v.id === 'ReaderLog1' && /^[a-z0-9]{6}$/.test(an[0].v.sid) && an[0].slot === null && (await evalJs('window.__logUps')) === 1, an);
check('...the reader logs the ask', (await logs('/log request from a viewer: uploading now/')).length === 1);
await ask('askTwo'); await sleep(800);
an = await answers();
check('a second ask within 2 min: the same id again, no second upload', an.length === 2 && an[1].v.nonce === 'askTwo' && an[1].v.id === 'ReaderLog1' && (await evalJs('window.__logUps')) === 1, an);
await ask('a b<'); await sleep(500);
check('a malformed nonce: no answer, a log line', (await answers()).length === 2 && (await logs('/log request from a viewer: malformed/')).length === 1);
await evalJs(`document.getElementById('debugBtn').click(); 1`); await sleep(300);
await ask('askThree'); await sleep(800);
an = await answers();
check('reader, debug off: answers "off" with no id and uploads nothing - a viewer can never switch it on', an.length === 3 && an[2].v.nonce === 'askThree' && an[2].v.id === null && an[2].v.why === 'off' && (await evalJs('window.__logUps')) === 1 && !(await evalJs('window.__batrayTest.logState().on')), an);
await evalJs(`document.getElementById('liveStop') && document.getElementById('liveStop').click(); 1`); await sleep(300);

// viewer side: its Upload log asks, waits (3 s here, 20 s live), and its own upload carries the reader's id
await evalJs(`localStorage.setItem('batray_debuglog', '1'); 1`);
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=9&readerlogms=3000#k=${KEY}` }); await sleep(2500);
await evalJs(`(async () => {
  window.__xhrBodies = [];
  window.XMLHttpRequest = function () {
    const x = { upload: {}, status: 0, responseText: '' };
    x.open = () => {}; x.setRequestHeader = () => {}; x.abort = () => { if (x.onabort) x.onabort(); };
    x.send = (body) => { const text = new TextDecoder().decode(body); window.__xhrBodies.push(text); setTimeout(() => { if (x.upload.onprogress) x.upload.onprogress({ loaded: body.byteLength, total: body.byteLength, lengthComputable: true }); x.status = 200; x.responseText = JSON.stringify({ id: 'ViewerLog' + window.__xhrBodies.length }); if (x.onload) x.onload(); }, 100); };
    return x;
  };
  const L = await import('/batray/live-logic.js');
  window.__vkey = await L.importKey('${KEY}');
  window.__vsend = async (env) => { const b = await L.encrypt(window.__vkey, env); let s = ''; for (const c of b) s += String.fromCharCode(c); window.__wsAll[window.__wsAll.length - 1].push({ type: 'd', b: btoa(s) }); };
  window.__wsAll[window.__wsAll.length - 1].push({ type: 'status', viewers: 1, live: true });
  await window.__vsend({ k: 'data', p: { id: 'bt-S01', name: 's-01' }, t: Date.now(), v: { soc: 51, packV: 52.2, current: -1, power: -52, cells: [{ v: 3.26 }], cellSum: 3.26, plausible: true, variant: 'JK02_32S' } });
  return 1;
})()`);
await sleep(800);
const upload = async () => { await evalJs(`document.getElementById('upload').click(); 1`); await sleep(400); await evalJs(`document.querySelector('#sheetActs [data-act=ok]').click(); 1`); await sleep(400); };
const lastAsk = () => evalJs(`(window.__wsSent.filter((m) => m.type === 'log-req').pop() || {}).nonce || null`);
const answer = (v) => evalJs(`window.__vsend({ k: 'log-id', p: { id: '*', name: '*' }, t: Date.now(), v: ${JSON.stringify(v)} }).then(() => 1)`);
await upload();
let nonce = await lastAsk();
const askToast = await evalJs(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`);
check('viewer Upload log: after the warning it asks the reader (a nonce on its socket) and says so', /^[a-z0-9]{8,}$/.test(nonce || '') && /Asking the reader phone for its debug log/.test(askToast), { nonce, askToast });
await answer({ nonce: 'someoneElse', id: 'NotMine', sid: 'zzzzzz' }); await sleep(300);
await answer({ nonce, id: 'ReaderLog7', sid: 'r1d2', why: '' }); await sleep(1200);
let bodies = await evalJs('window.__xhrBodies');
const toastBoth = await evalJs(`document.getElementById('toast').textContent`);
check('...the answer lands at once: the viewer\'s upload carries the reader\'s id, another viewer\'s answer is ignored', bodies.length === 1 && /log upload: the reader's debug log is id ReaderLog7 \(its session r1d2\)/.test(bodies[0]) && !/NotMine/.test(bodies[0]), (bodies[0] || '').split('\n').filter((l) => /reader/.test(l)));
check('...and the done toast names both ids', /ViewerLog1.*reader: ReaderLog7/.test(toastBoth), toastBoth);
const t0 = Date.now();
await upload(); nonce = await lastAsk();
await sleep(3800);
bodies = await evalJs('window.__xhrBodies');
check('no answer: the viewer waits its timeout (3 s here), says so in its log, and uploads its own', bodies.length === 2 && /no answer from the reader in 3 s/.test(bodies[1]) && Date.now() - t0 >= 3000, (bodies[1] || '').split('\n').filter((l) => /reader/.test(l)));
await upload(); nonce = await lastAsk();
await answer({ nonce, id: null, sid: 'r1d2', why: 'off' }); await sleep(1200);
bodies = await evalJs('window.__xhrBodies');
check('the reader\'s debug log is off: said in the viewer\'s log, the plain done toast', bodies.length === 3 && /reader's debug log is off/.test(bodies[2]) && !/reader:/.test(await evalJs(`document.getElementById('toast').textContent`)), (bodies[2] || '').split('\n').filter((l) => /reader/.test(l)));

const thrown = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text).filter((t) => !/app\.js/.test(t));
check('no page exceptions', thrown.length === 0, thrown);
ws.close();
console.log(fails ? 'BATRAY STATUS TEST FAILED' : 'batray status test ok');
process.exit(fails ? 1 : 0);
