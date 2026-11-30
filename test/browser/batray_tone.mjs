// BatRay by ClearEvo.com - browser test: the quiet tone that keeps a reader running in the background (0.9.106)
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
// The real page, sharing over a stubbed relay: the tone is on by default and plays once the reader shares; the
// decoded clip is above Chromium's audible threshold; a pause by the browser is retried; an autoplay refusal waits
// for a tap; the Notes box and the media notification's pause turn it off (kept over a reload); the background
// notice says the tone should keep it reading. Headless Chrome cannot hide or freeze a page, so whether Android keeps
// an audible reader unfrozen is for the phone; this proves the page does what it should for that.
const PORT = +(process.env.PORT || 8077), CDP = +(process.env.CDP || 9333);
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); if (d.error) err(new Error(JSON.stringify(d.error))); else ok(d.result); } else if (d.method) events.push(d); };
const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((ok) => { ws.onopen = ok; });
await send('Runtime.enable'); await send('Page.enable');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
let fails = 0;
const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got).slice(0, 700)}`}`); if (!cond) fails++; };
const logs = (re) => evalJs(`window.__batrayTest.logLines().filter((l) => ${re}.test(l))`);
const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evalJs(expr)) return true; await sleep(100); } return false; };

await send('Browser.grantPermissions', { origin: BASE, permissions: ['notifications'] }).catch((e) => console.log('grant:', e.message));
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const rf = window.fetch.bind(window);
  window.fetch = async (u, i = {}) => {
    const url = String(u), m = (i.method || 'GET').toUpperCase();
    if (url.endsWith('/batray/api/room') && m === 'POST') return new Response(JSON.stringify({ room: 'testroom0000000000000T', pub: 'testpub00000000000000T' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/batray/api/')) return new Response('{}', { status: 404 });
    return rf(u, i);
  };
  window.WebSocket = class { constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen(); }, 20); } send() {} close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; if (this.onclose) this.onclose({ code, reason, wasClean: true }); } };
  window.__actions = {};
  if (navigator.mediaSession) { const sah = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession); navigator.mediaSession.setActionHandler = (a, f) => { window.__actions[a] = f; return sah(a, f); }; }
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (this.id === 'toneAudio' && Number(sessionStorage.getItem('refuseTone') || 0) > 0) {
      sessionStorage.setItem('refuseTone', String(Number(sessionStorage.getItem('refuseTone')) - 1));
      return Promise.reject(new DOMException('play() failed because the user didn\\'t interact with the document first.', 'NotAllowedError'));
    }
    return play.call(this);
  };` });

const tone = () => evalJs(`(() => { const a = document.getElementById('toneAudio') || { paused: true, src: '', loop: false, muted: false, volume: 1 }, b = document.getElementById('toneOn'), r = document.getElementById('toneRow');
  return { paused: a.paused, src: a.src.slice(0, 5), loop: a.loop, muted: a.muted, vol: a.volume, box: b.checked, row: !r.hidden && getComputedStyle(r).display !== 'none', word: document.getElementById('toneState').textContent,
    title: navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : null, stored: localStorage.getItem('batray_tone') }; })()`);
const share = async () => {
  await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); document.getElementById('share').click(); 1`); await sleep(300);
  await evalJs(`document.getElementById('shareName').value = 'tonetest'; document.getElementById('shareGo').click(); 1`);
};

// ---- 1. a fresh reader: on by default, idle until there is something to keep running ----
await send('Page.navigate', { url: `${BASE}/batray/?test` }); await sleep(2000);
let t = await tone();
check('a fresh reader: the box is ticked, the row is in Notes, nothing plays yet', t.box && t.row && t.paused && t.stored === null && /starts when a BMS connects or sharing starts/.test(t.word), t);
check('the row sits right under the cut-off setting', await evalJs(`document.getElementById('etaLine').nextElementSibling.id === 'toneRow'`));

// ---- 2. sharing: it plays, as Chrome must hear it, with a media session that says what it is ----
await share();
check('sharing starts the tone', await waitFor(`window.__batrayTest.logLines().some((l) => /tone: playing/.test(l))`), await tone());
t = await tone();
check('the element plays a generated clip, looped, not muted, at full element volume (the level is in the samples)', t.src === 'blob:' && t.loop && !t.muted && t.vol === 1 && t.word === 'playing', t);
check('Android\'s media notification says what it is', t.title === 'BatRay: quiet tone for the reader', t);
check('the log says it started and why, and its own playing event is not taken for the browser resuming it', (await logs('/tone: playing \\(1\\) - sharing/')).length === 1 && (await logs('/the browser resumed it/')).length === 0, await logs('/tone:/'));
const lvl = await evalJs(`(async () => { const a = document.getElementById('toneAudio'); const buf = await (await fetch(a.src)).arrayBuffer();
  const ctx = new OfflineAudioContext(1, 8000, 8000); const d = (await ctx.decodeAudioData(buf)).getChannelData(0); let s = 0; for (const x of d) s += x * x;
  return { secs: d.length / 8000, db: 10 * Math.log10(s / d.length) }; })()`);
check('decoded by Chrome: longer than 5 s, about -47 dBFS (Chromium hears >= -72.25)', lvl.secs > 5 && lvl.db > -52 && lvl.db < -42, lvl);
check('the reader status line carries the tone word', (await logs('/status: why=/')).some((l) => / tone=(idle|waiting|playing) /.test(l)), await logs('/status: /'));

// ---- 3. the browser pauses it (a call, audio focus): back after the back-off ----
await evalJs(`document.getElementById('toneAudio').pause(); 1`);
check('a pause by the browser is logged', await waitFor(`window.__batrayTest.logLines().some((l) => /tone: paused by the browser \\(1, 1 in a row\\)/.test(l))`, 3000), await logs('/tone:/'));
check('and the tone plays again after about 5 s', await waitFor(`!document.getElementById('toneAudio').paused`, 9000), await logs('/tone:/'));

// ---- 4. the box in Notes: off, kept over a reload, on again ----
await evalJs(`document.getElementById('toneOn').click(); 1`); await sleep(500);
t = await tone();
check('unticked: the tone stops, the choice is stored, the state says off', t.paused && !t.box && t.stored === '0' && t.word === 'off', t);
check('the log says who turned it off', (await logs('/tone: turned off \\(Notes\\)/')).length === 1 && (await logs('/tone: stopped - off in Notes/')).length === 1, await logs('/tone:/'));
await send('Page.reload'); await sleep(2500);
await share(); await sleep(2000);
t = await tone();
check('after a reload it stays off while sharing', t.paused && !t.box && t.word === 'off', t);
await evalJs(`document.getElementById('toneOn').click(); 1`);
check('ticked again: it plays', await waitFor(`!document.getElementById('toneAudio').paused`), await tone());
check('stored as on', (await tone()).stored === '1');

// ---- 5. the pause button in Android's media notification: held for this page load (a headset key must not turn it
// off for good), the box unticked on screen, not stored; the handlers go when the tone stops ----
check('the page answers the media notification\'s pause', await waitFor(`typeof window.__actions.pause === 'function'`), await evalJs('Object.keys(window.__actions)'));
await evalJs(`window.__actions.pause(); 1`); await sleep(500);
t = await tone();
check('pause in the media notification: the tone stops, the box shows unticked, the stored choice stays on, said', t.paused && !t.box && t.stored === '1' && /paused from the media notification/.test(t.word) && (await logs('/tone: paused from the media notification/')).length === 1, t);
check('the handlers are cleared once it stopped (the page\'s other media keeps its own pause)', await evalJs(`window.__actions.pause === null && window.__actions.stop === null`), await evalJs(`Object.entries(window.__actions).map(([k, v]) => k + ':' + typeof v)`));
await evalJs(`document.getElementById('toneOn').click(); 1`);
check('ticked again: it plays', await waitFor(`!document.getElementById('toneAudio').paused`), await logs('/tone:/'));

// ---- 6. the page reopened without a tap (resume): Chrome refuses audible autoplay until a tap ----
await evalJs(`sessionStorage.setItem('refuseTone', '1'); 1`);
await send('Page.reload'); await sleep(2500);
await share();
check('an autoplay refusal says a tap is needed, and does not retry against the rule', await waitFor(`/tap the page once/.test(document.getElementById('toneState').textContent)`), await tone());
check('the in-front warning line says Chrome waits for one tap (shown under the keep-in-front note while a BMS is connected)', /waiting for one tap on this page/.test(await evalJs(`document.getElementById('frontTone').textContent`)), await evalJs(`document.getElementById('frontTone').textContent`));
await sleep(6000);
check('still waiting for the tap after the back-off (no loop of refusals)', (await logs('/tone: Chrome wants a tap first/')).length === 1 && (await tone()).paused, await logs('/tone:/'));
await evalJs(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 1`);
check('the next tap anywhere starts it', await waitFor(`!document.getElementById('toneAudio').paused`), await logs('/tone:/'));

// ---- 7. hidden while the tone plays: the background notice says it should keep reading ----
await evalJs(`(() => { window.__vis = 'hidden'; Object.defineProperty(document, 'visibilityState', { get: () => window.__vis, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
await sleep(2800);
const an = await evalJs(`(async () => { const r = await navigator.serviceWorker.getRegistration('/batray/'); return r ? (await r.getNotifications({ tag: 'batray-reader-away' })).map((n) => ({ title: n.title, body: n.body })) : null; })()`);
check('the background notice says the tone should keep it reading', an && an.length === 1 && an[0].title === 'BatRay is in the background' && /quiet tone should keep it reading/.test(an[0].body), an);
await evalJs(`(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);

// ---- 8. stop sharing: nothing left to keep running, the tone stops ----
await evalJs(`document.getElementById('share').click(); 1`); await sleep(800);
await evalJs(`(() => { const b = [...document.querySelectorAll('#sheet button, .sheet button')].find((x) => /stop/i.test(x.textContent)); if (b) b.click(); return 1; })()`);
check('sharing stopped: the tone stops', await waitFor(`document.getElementById('toneAudio').paused`, 6000), await logs('/tone:|share/'));

console.log(fails ? 'BATRAY TONE FAILED' : 'batray tone ok');
ws.close(); process.exit(fails ? 1 : 0);
