// BatRay by ClearEvo.com - tests (batray_tv_reader.mjs)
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

// 0.9.110 (owner 2026-12-02): Show on TV from a viewer asks the READER to make the stream (the viewer's phone got warm,
// and its TV stopped whenever the phone left the tab); the reader answers in its retained `tv` message; a reader that
// cannot (switched off, no encoder, no answer) lets the viewer make it itself, as before.
// The relay is faked in the page: rooms, sockets (they record what is sent; the test pushes what the relay would)
// and the TV routes.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const rf = window.fetch.bind(window);
  window.__tvPuts = 0;
  window.fetch = async (u, i = {}) => {
    const url = String(u), m = (i.method || 'GET').toUpperCase(), j = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/batray/api/room') && m === 'POST') return j({ room: 'testroom0000000000000A', pub: 'testpub00000000000000A' });
    if (url.endsWith('/batray/api/tv') && m === 'POST') return j({ tv: 'fakeTvMadeHere0000000A', token: 'tok' });
    if (url.includes('/batray/api/tv/')) { if (m === 'PUT') window.__tvPuts++; return j({ ok: true, head: 0, segs: 0, hits: 0, pullAgeS: null, subs: 0 }); }
    return rf(u, i);
  };
  window.__wsSent = []; window.__wsAll = [];
  window.WebSocket = class {
    constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; window.__wsAll.push(this); setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen(); }, 20); }
    send(s) { window.__wsSent.push(JSON.parse(s)); }
    close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; if (this.onclose) this.onclose({ code, reason, wasClean: true }); }
    push(m) { if (this.onmessage) this.onmessage({ data: JSON.stringify(m) }); }
  };` });
const KEY = 'qOZe1xrVxvTfYHUobOqjmg';
const helpers = (key) => `(async () => {
  const L = await import('/batray/live-logic.js');
  window.__key = await L.importKey(${key});
  const b64 = (u) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
  window.__enc = async (env) => b64(await L.encrypt(window.__key, env));
  window.__dec = async (b) => L.decrypt(window.__key, Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
  window.__sock = (re) => [...window.__wsAll].reverse().find((x) => re.test(x.url));
  return 1;
})()`;

// ---- 1. the viewer asks; the reader answers with its stream ----
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&tvanswerms=2500#k=${KEY}` }); await sleep(2500);
await evalJs(helpers(`'${KEY}'`));
await evalJs(`(async () => { const s = window.__sock(/role=view/); s.push({ type: 'status', viewers: 1, live: true });
  s.push({ type: 'd', b: await window.__enc({ k: 'data', p: { id: 'bt-n11', name: 'n11' }, t: Date.now(), v: { soc: 57, packV: 50.3, current: -4.4, power: -221, cells: [{ v: 3.6 }], cellSum: 3.6, plausible: true, variant: 'JK02_32S' } }) }); return 1; })()`);
await sleep(600);
await evalJs(`document.getElementById('tv').click(); 1`); await sleep(200);
const step = await evalJs(`({ step1: document.querySelector('[data-i18n=tvStep1]').textContent, viewersRow: !document.getElementById('tvViewersRow').hidden, summary: document.querySelector('[data-i18n=tvSummary]').textContent })`);
check('a viewer\'s TV card: Step 1 says the reader makes it when it can, Chromecast / Google TV only, no reader setting here', /reader phone makes it/.test(step.step1) && !step.viewersRow && step.summary === 'Chromecast / Google TV - not encrypted', step);
await evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(500);
const asked = await evalJs(`(async () => { const r = window.__wsSent.filter((m) => m.type === 'req'); return { n: r.length, keys: r[0] ? Object.keys(r[0]).sort() : [], env: r[0] ? await window.__dec(r[0].b) : null, stat: document.getElementById('tvAskNote').hidden ? '' : document.getElementById('tvAskNote').textContent, local: window.__batrayTest.tvState() }; })()`);
check('Start on a viewer sends one encrypted request to the reader (start, a nonce, the resolution picked here) and makes nothing on this phone', asked.n === 1 && asked.keys.join() === 'b,type' && asked.env.k === 'tv-req' && asked.env.v.act === 'start' && /^[a-z0-9]{8,}$/.test(asked.env.v.nonce) && /^\d+x\d+$/.test(asked.env.v.res) && asked.local === null && /asking the reader phone/.test(asked.stat), asked);
await evalJs(`(async () => { window.__sock(/role=view/).push({ type: 'd', slot: 'tv', b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now(), v: { on: true, id: 'readerTvId000000000000', by: 'viewer', segs: 4, queue: 0, dropped: 0, episodes: 0, error: '', nonce: ${JSON.stringify(asked.env && asked.env.v.nonce)}, why: '', started: true } }) }); return 1; })()`);   // the answer: this request started it
await sleep(600);
const on = await evalJs(`({ now: window.__batrayTest.tvNow(), local: window.__batrayTest.tvState(), stat: document.getElementById('tvStat').textContent, link: document.getElementById('tvLink').textContent, live: !document.getElementById('tvLive').hidden, step2: !document.getElementById('tvStep2').hidden, ui: window.__batrayTest.tvUiState().phase, puts: window.__tvPuts })`);
check('the reader\'s answer: the card shows the reader\'s stream (links on this origin from its id), Step 2 and Cast, nothing encoded or uploaded here', on.now && on.now.remote && on.now.id === 'readerTvId000000000000' && on.link === `${BASE}/batray/api/tv/readerTvId000000000000/index.m3u8`.replace('127.0.0.1', '127.0.0.1') && /made by the reader phone/.test(on.stat) && on.live && on.step2 && on.ui === 'on' && on.local === null && on.puts === 0, on);
// a slow reader uplink shows on the viewer
await evalJs(`(async () => { window.__sock(/role=view/).push({ type: 'd', slot: 'tv', b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now(), v: { on: true, id: 'readerTvId000000000000', by: 'viewer', segs: 9, queue: 3, dropped: 5, episodes: 0, error: '' } }) }); return 1; })()`);
await sleep(400);
check('the reader\'s slow uplink shows: segments waiting and dropped', /slow upload: 3 segments waiting, 5 dropped/.test(await evalJs(`document.getElementById('tvStat').textContent`)), await evalJs(`document.getElementById('tvStat').textContent`));
// a message that is not an id is refused (it could never point a TV elsewhere anyway)
await evalJs(`(async () => { window.__sock(/role=view/).push({ type: 'd', slot: 'tv', b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now(), v: { on: true, id: '../../evil', by: 'viewer' } }) }); return 1; })()`);
await sleep(300);
check('a TV message whose id is not an id is ignored', (await evalJs(`window.__batrayTest.tvNow().id`)) === 'readerTvId000000000000' && (await logs('/malformed TV message/')).length === 1);
// Stop on the viewer: a stream a viewer started is stopped by the reader on request
await evalJs(`document.getElementById('tvStop').click(); 1`); await sleep(500);
const stop = await evalJs(`(async () => { const r = window.__wsSent.filter((m) => m.type === 'req'); return { n: r.length, env: await window.__dec(r[r.length - 1].b), ui: window.__batrayTest.tvUiState().phase, now: window.__batrayTest.tvNow() }; })()`);
check('Stop on the viewer asks the reader to stop the stream this tab started (the stop names its start), and the card closes', stop.n === 2 && stop.env.v.act === 'stop' && stop.env.v.of === asked.env.v.nonce && stop.ui === 'off' && stop.now === null, stop);

// ---- 2. a retained message: a viewer that opens later sees the running stream ----
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=2#k=${KEY}` }); await sleep(2500);
await evalJs(helpers(`'${KEY}'`));
await evalJs(`(async () => { const s = window.__sock(/role=view/); s.push({ type: 'status', viewers: 1, live: true });
  s.push({ type: 'd', slot: 'tv', ago: 4000, b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now() - 4000, v: { on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' } }) }); return 1; })()`);
await sleep(600);
const late = await evalJs(`({ now: window.__batrayTest.tvNow(), ui: window.__batrayTest.tvUiState().phase, req: window.__wsSent.filter((m) => m.type === 'req').length })`);
check('a viewer that opens while the reader\'s stream runs gets it from the room (retained): Cast is ready without asking', late.now && late.now.remote && late.now.by === 'reader' && late.ui === 'on' && late.req === 0, late);
await evalJs(`document.getElementById('tv').click(); 1`); await sleep(500);
const own = await evalJs(`({ req: window.__wsSent.filter((m) => m.type === 'req').length, ui: window.__batrayTest.tvUiState().phase, toast: document.getElementById('toast').textContent })`);
check('...the toolbar press on a stream started on the reader closes the card here and says to stop it there - no stop request', own.req === 0 && own.ui === 'off' && /started on the reader phone - stop it there/.test(own.toast), own);
// an old retained message (the reader went away without a word) is not a running stream
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&n=3&tvanswerms=2500#k=${KEY}` }); await sleep(2500);
await evalJs(helpers(`'${KEY}'`));
await evalJs(`(async () => { const s = window.__sock(/role=view/); s.push({ type: 'status', viewers: 1, live: true });
  s.push({ type: 'd', slot: 'tv', ago: 600000, b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now() - 600000, v: { on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40 } }) }); return 1; })()`);
await sleep(500);
check('a TV message ten minutes old is a stream that is gone', (await evalJs(`window.__batrayTest.tvNow()`)) === null);

// ---- 3. the reader cannot: switched off -> this phone makes the stream (as before), and says why ----
await evalJs(`(async () => { const s = window.__sock(/role=view/);
  s.push({ type: 'd', b: await window.__enc({ k: 'data', p: { id: 'bt-n11', name: 'n11' }, t: Date.now(), v: { soc: 57, packV: 50.3, current: -4.4, power: -221, cells: [{ v: 3.6 }], cellSum: 3.6, plausible: true, variant: 'JK02_32S' } }) }); return 1; })()`);
await sleep(400);
await evalJs(`document.getElementById('tv').click(); 1`); await sleep(200);
await evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(400);
const ask2 = await evalJs(`(async () => { const r = window.__wsSent.filter((m) => m.type === 'req'); return (await window.__dec(r[r.length - 1].b)).v.nonce; })()`);
await evalJs(`(async () => { window.__sock(/role=view/).push({ type: 'd', slot: 'tv', b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now(), v: { on: false, id: null, nonce: '${ask2}', why: 'off' } }) }); return 1; })()`);
await sleep(3000);
const fb = await evalJs(`({ local: window.__batrayTest.tvState(), now: window.__batrayTest.tvNow(), toast: document.getElementById('toast').textContent, ui: window.__batrayTest.tvUiState().phase })`);
check('the reader refused (viewers may not start it there): this phone makes the stream itself and says why', fb.local && fb.local.live && fb.now && !fb.now.remote && fb.ui === 'on' && /viewers may not start it there/.test(fb.toast), fb);
await evalJs(`document.getElementById('tvStop').click(); 1`); await sleep(800);

// ---- 4. no answer within the wait (2.5 s here, 20 s live) -> this phone makes it ----
await evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(3500);
const to = await evalJs(`({ local: window.__batrayTest.tvState(), toast: document.getElementById('toast').textContent, lines: window.__batrayTest.logLines().filter((l) => /cannot make the TV stream \\(timeout\\)/.test(l)).length, tv: window.__batrayTest.logLines().filter((l) => /tv:/.test(l)).slice(-8) })`);
check('no answer from the reader in time: this phone makes the stream, and the log says why', to.local && to.local.live && to.lines === 1 && /no answer in 20 s/.test(to.toast), to);
await evalJs(`document.getElementById('tvStop').click(); 1`); await sleep(800);

// ---- 5. the reader side: a viewer's request starts its stream; switched off it refuses; a viewer stops what a viewer started ----
await send('Page.navigate', { url: `${BASE}/batray/?test&n=4` }); await sleep(2500);
await evalJs(`document.getElementById('demoBtn').click(); 1`); await sleep(2500);
await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); document.getElementById('share').click(); 1`); await sleep(300);
await evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(1500);
await evalJs(helpers(`new URL(window.__batrayTest.pubLink()).hash.replace('#k=', '')`));
const tvAnswers = `(async () => { const out = []; for (const m of window.__wsSent.filter((x) => x.type === 'd' && (x.slot === 'tv' || x.to))) { const e = await window.__dec(m.b); if (e.k === 'tv') out.push({ ...e.v, to: m.to || null }); } return out; })()`;   // round 9: refusals and plain answers go to the asker only
const ask = (act, nonce, of = '') => evalJs(`(async () => { window.__sock(/role=pub/).push({ type: 'req', from: 'viewer9', b: await window.__enc({ k: 'tv-req', p: { id: '*', name: '*' }, t: Date.now(), v: { act: '${act}', nonce: '${nonce}'${of ? `, of: '${of}'` : ''} } }) }); return 1; })()`);
check('the reader\'s TV card has the setting, on by default', await evalJs(`!document.getElementById('tvViewersRow').hidden && document.getElementById('tvViewers').checked`));
await ask('start', 'rq1'); await sleep(3500);
let rs = await evalJs(`({ st: window.__batrayTest.tvState(), req: window.__batrayTest.tvReq(), toast: document.getElementById('toast').textContent })`);
let ans = await evalJs(tvAnswers);
check('a viewer\'s request starts the reader\'s stream (at most 3 segments queue, the live readings first) and the answer carries its nonce in the retained slot', rs.st && rs.st.live && rs.req.by === 'viewer' && ans.some((a) => a.nonce === 'rq1' && a.on && a.started === true && a.id === 'fakeTvMadeHere0000000A') && /a viewer started the TV stream on this phone/.test(rs.toast), { rs, ans });
await ask('stop', 'rqX', 'someoneElse'); await sleep(800);
rs = await evalJs(`({ st: window.__batrayTest.tvState() })`); ans = await evalJs(tvAnswers);
check('a stop that names another start is refused (why: other) and the stream runs on (round 4, H1)', rs.st && rs.st.live && ans.some((a) => a.nonce === 'rqX' && a.on && a.why === 'other'), { rs, ans: ans.slice(-1) });
await sleep(2100); await ask('stop', 'rq2', 'rq1'); await sleep(1500);
rs = await evalJs(`({ st: window.__batrayTest.tvState() })`); ans = await evalJs(tvAnswers);
check('the viewer that asked can stop it: the reader stops and tells the room the stream is off', rs.st === null && ans.some((a) => a.nonce === 'rq2' && a.on === false), { rs, ans: ans.slice(-2) });
await evalJs(`document.getElementById('tvViewers').click(); 1`);
await sleep(2100); await ask('start', 'rq3'); await sleep(1200);
rs = await evalJs(`({ st: window.__batrayTest.tvState(), off: localStorage.getItem('batray_tv_viewers') })`); ans = await evalJs(tvAnswers);
check('switched off on the reader: a viewer\'s request is refused (why: off), nothing starts', rs.st === null && rs.off === '0' && ans.some((a) => a.nonce === 'rq3' && a.on === false && a.why === 'off' && a.to === 'viewer9'), { rs, ans: ans.slice(-1) });
await evalJs(`document.getElementById('tvViewers').click(); 1`);
// a stream started on the reader is not stopped by a viewer
await evalJs(`window.__batrayTest.startTv({ res: '640x360', codecs: ['vp09.00.10.08'] })`); await sleep(1500);
await sleep(2100); await ask('stop', 'rq4'); await sleep(1200);
rs = await evalJs(`({ st: window.__batrayTest.tvState(), by: window.__batrayTest.tvReq().by })`); ans = await evalJs(tvAnswers);
check('a stream started on the reader: a viewer\'s stop is refused (why: reader) and it runs on', rs.st && rs.st.live && rs.by === 'reader' && ans.some((a) => a.nonce === 'rq4' && a.on && a.why === 'reader'), { rs, ans: ans.slice(-1) });
// a flood: requests within 2 s are ignored
const before = (await evalJs(tvAnswers)).length;
for (let i = 0; i < 5; i++) await ask('start', `fl${i}`);
await sleep(600);
check('a flood of requests: one answered, the rest within 2 s ignored', (await evalJs(tvAnswers)).length - before <= 1 && (await logs('/too soon/')).length >= 4);
await evalJs(`window.__batrayTest.stopTv('test'); 1`); await sleep(800);

const errors = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
check('no page exceptions', errors.length === 0, errors);
console.log(fails ? `batray tv reader test: ${fails} FAILED` : 'batray tv reader test ok');
process.exit(fails ? 1 : 0);
