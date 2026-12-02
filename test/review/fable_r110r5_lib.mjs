// BatRay by ClearEvo.com - review harness (Fable, round 5 of 0.9.110): a real reader page and real viewer pages in their own tabs, joined by a relay played in node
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
// Rounds 2-4 drove one page and played the other side by hand. Here both sides are the real page: each tab has the
// fake relay of fable_r110_lib.mjs (its sockets record what the page sends), and bridge() does what the relay does
// between them - the reader's `d` messages go to every viewer (the newest per slot is kept for a late joiner, with
// its age), a viewer's `req` goes to the reader with the sender's name. A message the reader's page never put on a
// socket (its socket was down) reaches nobody, as with the real relay.
import { FAKE_RELAY, sleep, BASE, CDP } from './fable_r110_lib.mjs';
export { sleep };

/** A new tab with its own CDP session. */
export async function tab() {
  const t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const events = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); if (d.error) err(new Error(JSON.stringify(d.error))); else ok(d.result); } else if (d.method) events.push(d); };
  const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
  await new Promise((ok) => { ws.onopen = ok; });
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const close = () => fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`).catch(() => {});
  const logs = (re) => evalJs(`window.__batrayTest.logLines().filter((l) => ${re}.test(l))`);
  const click = (el) => evalJs(`document.getElementById('${el}').click(); 1`);
  return { send, evalJs, events, close, logs, click };
}
// in each page: __take() = what the page sent since the last call, __push(re, m) = a message from the relay on the
// newest OPEN socket whose URL matches
const TAKE = `
  window.__taken = 0;
  window.__take = () => { const out = window.__wsSent.slice(window.__taken); window.__taken = window.__wsSent.length; return out; };
  window.__sockOf = (re) => [...window.__wsAll].reverse().find((x) => re.test(x.url) && x.readyState === 1);
  window.__push = (re, m) => { const s = window.__sockOf(re); if (s) { s.push(m); return 1; } return 0; };`;

/** The reader: the demo pack, sharing. reader.link = its share link (the viewers open it). */
export async function openReaderTab(extra = '') {
  // A BatRay page left by an earlier test in this Chrome may hold the one-reader lock: close them first.
  const old = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
  let closed = 0;
  for (const t of old) if (t.type === 'page' && t.url.includes('/batray/')) { await fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`).catch(() => {}); closed++; }
  if (closed) await sleep(800);
  const c = await tab();
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_RELAY + TAKE });
  await c.send('Page.navigate', { url: `${BASE}/batray/?test${extra}` }); await sleep(2500);
  await c.click('demoBtn'); await sleep(2500);
  await c.evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); localStorage.removeItem('batray_tv_viewers'); document.getElementById('share').click(); 1`); await sleep(300);
  await c.click('shareGo'); await sleep(1500);
  c.link = await c.evalJs(`window.__batrayTest.pubLink()`);
  return c;
}
/** A viewer of that share link; name = what the relay calls this socket (`from`). */
export async function openViewerTab(link, name) {
  const c = await tab();
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_RELAY + TAKE });
  const u = new URL(link); c.name = name;
  await c.send('Page.navigate', { url: `${u.origin}${u.pathname}${u.search}&test&n=r5${name}${u.hash}` }); await sleep(2500);
  await c.evalJs(`sessionStorage.removeItem('batray_tv_mine'); 1`);
  return c;
}
/** The relay between the tabs. bridge.join(v) = the viewer's socket joined the room (status + the retained set). */
export function bridge(r, viewers) {
  const b = { stop: false, retained: new Map(), reqs: 0 };
  b.join = async (v) => {
    await v.evalJs(`window.__push(/role=view/, { type: 'status', viewers: ${viewers.length}, live: true })`);
    for (const [, x] of b.retained) await v.evalJs(`window.__push(/role=view/, ${JSON.stringify({ ...x.m, ago: Date.now() - x.at })})`);
  };
  b.task = (async () => {
    while (!b.stop) {
      try {
        for (const m of await r.evalJs(`window.__take()`)) {
          if (m.type !== 'd') continue;
          if (m.slot) b.retained.set(m.slot, { m, at: Date.now() });
          for (const v of viewers) if (!m.to || m.to === v.name) await v.evalJs(`window.__push(/role=view/, ${JSON.stringify(m)})`);
        }
        for (const v of viewers) for (const m of await v.evalJs(`window.__take()`)) if (m.type === 'req') { b.reqs++; await r.evalJs(`window.__push(/role=pub/, ${JSON.stringify({ type: 'req', from: v.name, b: m.b })})`); }
      } catch (e) { if (!b.stop) console.log(`bridge: ${e.message}`); }
      await sleep(50);
    }
  })();
  b.end = async () => { b.stop = true; await b.task; };
  return b;
}
/** PASS / FAIL lines and the exit code, as the one-page harness. */
export function checker() {
  let fails = 0;
  const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got === undefined ? null : got).slice(0, 900)}`}`); if (!cond) fails++; };
  const done = (name) => { console.log(fails ? `${name}: ${fails} FAILED` : `${name} ok`); process.exit(fails ? 1 : 0); };
  return { check, done };
}
