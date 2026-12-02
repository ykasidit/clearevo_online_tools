// BatRay by ClearEvo.com - review harness (Fable, round 2 of 0.9.110): the real page over a fake relay, driven by CDP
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
// Own ports: CDP 9460, page 8460 (env CDP / PORT / BASE override; test/review/run.sh passes its own).
// The relay is faked in the page as in test/browser/batray_tv_reader.mjs: rooms, sockets (they record what is sent;
// the test pushes what the relay would) and the TV routes. window.__tvPostMs delays the relay's answer to POST /tv.
export const PORT = +(process.env.PORT || 8460), CDP = +(process.env.CDP || 9460);
export const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
export const KEY = 'qOZe1xrVxvTfYHUobOqjmg';
export const VIEW = (extra = '') => `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test${extra}#k=${KEY}`;
export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page') || await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: 'PUT' })).json();   // an earlier test in the same Chrome may have closed the last tab
  for (const t of targets) if (t.type === 'page' && t.id !== page.id) await fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`);   // an earlier two-tab test may have left a reader tab holding the one-reader lock
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const events = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); if (d.error) err(new Error(JSON.stringify(d.error))); else ok(d.result); } else if (d.method) events.push(d); };
  const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
  await new Promise((ok) => { ws.onopen = ok; });
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  let fails = 0;
  const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got === undefined ? null : got).slice(0, 900)}`}`); if (!cond) fails++; };
  const logs = (re) => evalJs(`window.__batrayTest.logLines().filter((l) => ${re}.test(l))`);
  const done = (name) => { console.log(fails ? `${name}: ${fails} FAILED` : `${name} ok`); process.exit(fails ? 1 : 0); };
  const scripts = [];
  /** Scripts for every new document; the previous test's are removed first (one Chrome serves every test). */
  const onNewDocument = async (source) => { const r = await send('Page.addScriptToEvaluateOnNewDocument', { source }); scripts.push(r.identifier); };
  return { send, evalJs, events, check, logs, done, onNewDocument };
}

export const FAKE_RELAY = `
  // every test reuses this tab and the fake stream ids: a test starts without a tab's TV ownership from the one before
  // (a real stream id is new for every stream, so a real tab never meets its old one again)
  try { if (!window.__keepTvTab) { sessionStorage.removeItem('batray_tv_mine'); sessionStorage.removeItem('batray_tv_start'); } } catch {}
  const rf = window.fetch.bind(window);
  window.__tvPuts = 0; window.__tvPosts = 0; window.__tvPostMs = 0; window.__tvDeletes = 0;
  window.fetch = async (u, i = {}) => {
    const url = String(u), m = (i.method || 'GET').toUpperCase(), j = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/batray/api/room') && m === 'POST') return j({ room: 'testroom0000000000000A', pub: 'testpub00000000000000A' });
    if (url.endsWith('/batray/api/tv') && m === 'POST') { const n = ++window.__tvPosts; if (window.__tvPostMs) await new Promise((r) => setTimeout(r, window.__tvPostMs)); return j({ tv: 'fakeTvMadeHere000000' + String(n).padStart(2, '0'), token: 'tok' }); }
    if (url.includes('/batray/api/tv/')) { if (m === 'PUT') window.__tvPuts++; if (m === 'DELETE') window.__tvDeletes++; return j({ ok: true, head: 0, segs: 0, hits: 0, pullAgeS: null, subs: 0 }); }
    return rf(u, i);
  };
  window.__wsSent = []; window.__wsAll = [];
  window.WebSocket = class {
    constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; window.__wsAll.push(this); setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen(); }, 20); }
    send(s) { const m = JSON.parse(s); window.__wsSent.push(m); if (m.type === 'ping') setTimeout(() => this.push({ type: 'pong' }), 5); }   // the relay answers a ping, so a socket is not torn down for silence
    close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; if (this.onclose) this.onclose({ code, reason, wasClean: true }); }
    push(m) { if (this.onmessage) this.onmessage({ data: JSON.stringify(m) }); }
  };`;

/** In the page: __enc / __dec with the room key, __sock(re) = the newest fake socket whose URL matches,
 *  __tvMsg(v, extra) = the reader's `tv` message as the relay hands it to a viewer, __req(act, nonce) = a viewer's
 *  request as the relay hands it to the reader, __tvAnswers() = every `tv` message the reader sent. */
export const helpers = (key) => `(async () => {
  const L = await import('/batray/live-logic.js');
  window.__key = await L.importKey(${key});
  const b64 = (u) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
  window.__enc = async (env) => b64(await L.encrypt(window.__key, env));
  window.__dec = async (b) => L.decrypt(window.__key, Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
  window.__sock = (re) => [...window.__wsAll].reverse().find((x) => re.test(x.url));
  window.__tvMsg = async (v, extra = {}) => { window.__sock(/role=view/).push({ type: 'd', slot: 'tv', ...extra, b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now(), v }) }); return 1; };
  window.__req = async (act, nonce, more = {}) => { window.__sock(/role=pub/).push({ type: 'req', from: 'viewer9', b: await window.__enc({ k: 'tv-req', p: { id: '*', name: '*' }, t: Date.now(), v: { act, nonce, ...more } }) }); return 1; };   // more: { of, res } (round 4: a stop names the start it belongs to)
  window.__tvAnswers = async () => { const out = []; for (const m of window.__wsSent.filter((x) => x.type === 'd' && (x.slot === 'tv' || x.to))) { const e = await window.__dec(m.b); if (e.k === 'tv') out.push(e.v); } return out; };   // rounds 9 / 12: answers go to the asker only (to, no slot)
  window.__reqs = async () => { const out = []; for (const m of window.__wsSent.filter((x) => x.type === 'req')) out.push((await window.__dec(m.b)).v); return out; };
  return 1;
})()`;

const READING = `{ soc: 57, packV: 50.3, current: -4.4, power: -221, cells: [{ v: 3.6 }], cellSum: 3.6, plausible: true, variant: 'JK02_32S' }`;
/** A viewer page with the reader online and one fresh reading. */
export async function openViewer(c, extra = '') {
  await c.send('Page.navigate', { url: VIEW(extra) }); await sleep(2500);
  await c.evalJs(helpers(`'${KEY}'`));
  await c.evalJs(`(async () => { const s = window.__sock(/role=view/); s.push({ type: 'status', viewers: 1, live: true });
    s.push({ type: 'd', b: await window.__enc({ k: 'data', p: { id: 'bt-n11', name: 'n11' }, t: Date.now(), v: ${READING} }) }); return 1; })()`);
  await sleep(600);
}
/** A reader page: the demo pack, sharing over the fake relay. */
export async function openReader(c, extra = '') {
  await c.send('Page.navigate', { url: `${BASE}/batray/?test${extra}` }); await sleep(2500);
  await c.evalJs(`document.getElementById('demoBtn').click(); 1`); await sleep(2500);
  await c.evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); localStorage.removeItem('batray_tv_viewers'); document.getElementById('share').click(); 1`); await sleep(300);
  await c.evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(1500);
  await c.evalJs(helpers(`new URL(window.__batrayTest.pubLink()).hash.replace('#k=', '')`));
}
