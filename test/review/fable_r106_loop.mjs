// BatRay by ClearEvo.com - review 0.9.106 (Fable): the tone loop's state is its own bookkeeping, not the element's
// (a spin after a browser pause, a tone left playing, the media handlers left behind)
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


const mutations = () => evalJs(`window.__toneMut || 0`);
const watch = () => evalJs(`(() => { window.__toneMut = 0; if (!window.__toneObs) { window.__toneObs = new MutationObserver((m) => { window.__toneMut += m.length; }); window.__toneObs.observe(document.getElementById('toneState'), { childList: true, characterData: true, subtree: true }); } return 1; })()`);

// ---- A. HOT LOOP: the browser pauses the tone (audio focus lost), then the tone stops being wanted inside the
// 5 s back-off (unticked here; Disconnect or Stop sharing do the same). toneDecision says 'none', nothing clears
// retryAt, and the loop's `due` arm sleeps 0 ms for ever. ----
await send('Page.navigate', { url: `${BASE}/batray/?test&r106a=${Date.now()}` }); await sleep(2000);
await share();
await waitFor(`window.__batrayTest.logLines().some((l) => /tone: playing/.test(l))`);
await evalJs(`document.getElementById('toneAudio').pause(); 1`);                       // Chrome: AUDIOFOCUS_LOSS -> OnSuspend
await waitFor(`window.__batrayTest.logLines().some((l) => /tone: paused by the browser/.test(l))`, 3000);
await evalJs(`document.getElementById('toneOn').click(); 1`);                          // off, inside the back-off
await sleep(6000);                                                                     // past retryAt
await watch(); await sleep(3000);
const spins = await mutations();
check('A. after the back-off an unwanted tone leaves the loop asleep (repaints of #toneState in 3 s, want <= 3)', spins <= 3, { repaintsIn3s: spins });

// ---- B. LEFT PLAYING: Chrome resumes the player itself when a transient focus loss ends (AudioFocusDelegate
// AUDIOFOCUS_GAIN -> onResume); the loop has no 'play' listener, so toneS.playing stays false, and a stop inside the
// back-off decides 'none': the tone plays on with the state word saying off. ----
await send('Page.navigate', { url: `${BASE}/batray/?test&r106b=${Date.now()}` }); await sleep(2000);
await evalJs(`if (!document.getElementById('toneOn').checked) document.getElementById('toneOn').click(); 1`);
await share();
await waitFor(`window.__batrayTest.logLines().some((l) => /tone: playing/.test(l))`);
await evalJs(`document.getElementById('toneAudio').pause(); 1`);                       // a call starts
await waitFor(`window.__batrayTest.logLines().some((l) => /tone: paused by the browser/.test(l))`, 3000);
await evalJs(`document.getElementById('toneAudio').play().then(() => 1)`);             // the call ends 1 s later: Chrome resumes the player
await sleep(300);
await evalJs(`document.getElementById('toneOn').click(); 1`);                          // the person turns the tone off
await sleep(1500);
let t = await tone();
check('B. turned off in Notes: the tone is not playing', t.paused, t);
check('B. and the state word matches the element', !(t.word === 'off' && !t.paused), t);

// ---- C. HANDLERS LEFT BEHIND: once the tone has played, the page keeps the media session's pause handler for good.
// Chrome routes every UI pause to it (MediaSessionImpl::Suspend, ShouldRouteAction): with the tone OFF, a pause
// meant for other media of the page (the TV preview) is answered "quiet tone turned off". ----
await evalJs(`if (!document.getElementById('toneAudio').paused) document.getElementById('toneAudio').pause(); 1`); await sleep(300);
const before = (await logs('/tone: turned off \\(pause in the media notification\\)/')).length;
const has = await evalJs(`typeof window.__actions.pause === 'function'`);
if (has) await evalJs(`window.__actions.pause(); 1`);
await sleep(300);
const after = (await logs('/tone: turned off \\(pause in the media notification\\)/')).length;
check('C. with the tone off, the page no longer answers the media session pause as "tone off"', !has || after === before, { handler: has, lines: after - before, title: (await tone()).title });

console.log(fails ? 'R106 LOOP FAILED' : 'r106 loop ok');
ws.close(); process.exit(fails ? 1 : 0);
