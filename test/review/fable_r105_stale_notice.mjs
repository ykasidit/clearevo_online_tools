// BatRay by ClearEvo.com - review tests (fable, 0.9.105): notifications that outlive the outage they announce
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
// The night of 2026-11-29 replayed with 0.9.105: hidden -> "readings stop soon"; frozen -> "readings stopped" and the
// 4004 close; 3 min later the relay's push -> "NAME stopped - tap to reopen". Both stay until tapped.
// (1) The person comes back by the tab switcher (or taps ONE of the two): the page is in front and reading, but the
//     "stopped - tap to reopen" push notification is never cleared (only the away tag is).
// (2) Chrome discarded the frozen tab meanwhile (or the person reloads): the new document has no awayS, never posts
//     reader-visible, and "BatRay: readings stopped" stays over a reader that is in front.
// Run: CDP=9460 PORT=8460 node test/review/fable_r105_stale_notice.mjs
const PORT = +(process.env.PORT || 8077), CDP = +(process.env.CDP || 9333);
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); if (d.error) err(new Error(JSON.stringify(d.error))); else ok(d.result); } else if (d.method) events.push(d); };
const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((ok) => { ws.onopen = ok; });
await send('Runtime.enable'); await send('Page.enable'); await send('ServiceWorker.enable');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
let fails = 0;
const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got).slice(0, 700)}`}`); if (!cond) fails++; };
const logs = (re) => evalJs(`window.__batrayTest.logLines().filter((l) => ${re}.test(l))`);

await send('Browser.grantPermissions', { origin: BASE, permissions: ['notifications'] }).catch((e) => console.log('grant:', e.message));
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__calls = [];
  const rf = window.fetch.bind(window);
  window.fetch = async (u, i = {}) => {
    const url = String(u), m = (i.method || 'GET').toUpperCase();
    if (url.endsWith('/batray/api/room') && m === 'POST') return new Response(JSON.stringify({ room: 'testroom0000000000000A', pub: 'testpub00000000000000A' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/batray/api/push/key')) return new Response(JSON.stringify({ key: 'BPm3' + 'A'.repeat(83) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (/\\/batray\\/api\\/room\\/[^/]+\\/push/.test(url)) { window.__calls.push({ url, m, body: i.body || null }); return new Response('{"ok":true,"afterS":180}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    return rf(u, i);
  };
  if (typeof PushManager !== 'undefined') {
    PushManager.prototype.getSubscription = async () => null;
    PushManager.prototype.subscribe = async (o) => { window.__subOpts = { userVisibleOnly: o.userVisibleOnly, keyLen: o.applicationServerKey.byteLength }; return { endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint' }; };
  }
  window.WebSocket = class { constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen(); }, 20); } send() {} close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; if (this.onclose) this.onclose({ code, reason, wasClean: true }); } };` });


await send('Page.navigate', { url: `${BASE}/batray/?test` }); await sleep(2000);
await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); localStorage.setItem(window.__batrayTest.tabKey('share_name'), 'seahut'); document.getElementById('share').click(); 1`); await sleep(300);
await evalJs(`document.getElementById('shareName').value = 'seahut'; document.getElementById('shareGo').click(); 1`); await sleep(3500);
const regs = events.filter((e) => e.method === 'ServiceWorker.workerRegistrationUpdated').flatMap((e) => e.params.registrations).filter((r) => /\/batray\/$/.test(r.scopeURL));
const reg = regs[regs.length - 1];
check('setup: sharing, notifications allowed, the service worker is registered', !!reg && (await evalJs('Notification.permission')) === 'granted', regs);
const notes = (tag) => evalJs(`(async () => { const r = await navigator.serviceWorker.getRegistration('/batray/'); const n = await r.getNotifications({ tag: '${tag}' }); return n.map((x) => x.title); })()`);
const hide = () => evalJs(`(() => { window.__vis = 'hidden'; Object.defineProperty(document, 'visibilityState', { get: () => window.__vis, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);
const show = () => evalJs(`(() => { document.dispatchEvent(new Event('resume')); window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); return 1; })()`);

// ---- 1. hidden, frozen, the relay's push 3 min later, then the person brings the tab back ----
await hide(); await sleep(2600);
await evalJs(`(() => { document.dispatchEvent(new Event('freeze')); return 1; })()`); await sleep(800);
await send('ServiceWorker.deliverPushMessage', { origin: BASE, registrationId: reg.registrationId, data: '' }); await sleep(1500);
check('setup: both notifications are up while away', (await notes('batray-reader-away')).length === 1 && (await notes('batray-reader-stopped')).length === 1, [await notes('batray-reader-away'), await notes('batray-reader-stopped')]);
await show(); await sleep(1500);
check('setup: back in front clears the background notice', (await notes('batray-reader-away')).length === 0, await notes('batray-reader-away'));
check('F1: back in front also clears "stopped - tap to reopen" (the reader is in front and running)', (await notes('batray-reader-stopped')).length === 0, await notes('batray-reader-stopped'));

// ---- 2. hidden and frozen, then the document is replaced (Chrome discarded the frozen tab; the person opens it) ----
await hide(); await sleep(2600);
await evalJs(`(() => { document.dispatchEvent(new Event('freeze')); return 1; })()`); await sleep(800);
check('setup: "readings stopped" is up', (await notes('batray-reader-away'))[0] === 'BatRay: readings stopped', await notes('batray-reader-away'));
await send('Page.reload'); await sleep(5000);
check('setup: the reloaded page is visible and started', (await evalJs('document.visibilityState')) === 'visible' && (await evalJs('!!window.__batrayTest')));
check('F2: a reader page that starts in front clears a left-over "readings stopped"', (await notes('batray-reader-away')).length === 0, await notes('batray-reader-away'));

console.log(fails ? 'FABLE R105 STALE NOTICE FAILED' : 'fable r105 stale notice ok');
ws.close(); process.exit(fails ? 1 : 0);
