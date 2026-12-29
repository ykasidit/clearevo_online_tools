// BatRay by ClearEvo.com - tests: review round 7 (Fable), the page as the Android app's screen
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
// node test/browser/review7_fable_app_page.mjs      PAGE=<folder> for the copy inside the app; PORT (default 9771)
// One failing check per finding. The harness is batray_app_page.mjs's: the page over a pretend app (the answers of
// bluetooth_gnss/batray_app main_activity.java / shell_calls.java) with the app's real store behind it.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import readline from 'node:readline';

const { chromium } = createRequire(import.meta.url)('playwright');
const repo = path.resolve(import.meta.dirname, '../..'), root = path.resolve(process.env.PAGE || path.join(repo, 'public/batray'));
const { decodeCellInfo, decodeDeviceInfo, decodeSettings } = await import(path.join(repo, 'public/batray/jkbms.js'));
const { demoState, buildDemoFrame, buildDemoDeviceInfo, buildDemoSettings } = await import(path.join(repo, 'public/batray/demo.js'));
let fails = 0;
const check = (ok, what, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` - got ${JSON.stringify(got).slice(0, 600)}`}`); if (!ok) fails++; };

// ---- the store: a day of readings in the app's own database ----
const built = spawnSync('cargo', ['build', '--release', '--quiet', '--example', 'cli', '--manifest-path', path.join(repo, 'rust/batray_store/Cargo.toml')], { encoding: 'utf8' });
if (built.status !== 0) throw new Error(built.stderr || 'no cargo');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'batray-review7-')), t0 = Date.now();
const cli = spawn(path.join(repo, 'rust/batray_store/target/release/examples/cli'), [dir, String(t0)], { stdio: ['pipe', 'pipe', 'inherit'] });
const wants = []; readline.createInterface({ input: cli.stdout }).on('line', (l) => wants.shift()(l));
const store = (q) => new Promise((ok) => { wants.push(ok); cli.stdin.write(`${JSON.stringify(q)}\n`); });
const real = decodeCellInfo(buildDemoFrame(demoState(40), 1), 15), info = decodeDeviceInfo(buildDemoDeviceInfo()), settings = decodeSettings(buildDemoSettings(), 15);
for (let i = 0; i < 1500; i++) await store({ op: 'reading', name: 'Sea hut', d: { ...real, soc: 90 - i / 40, current: Math.sin(i / 90) * 20, power: Math.sin(i / 90) * 1000 }, t: t0 - (1500 - i) * 12000 });
await store({ op: 'flush' });

const TYPE = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' };
const srv = http.createServer((q, r) => {
  if (q.url === '/store') { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { void store(JSON.parse(b)).then((l) => r.writeHead(200).end(l)); }); return; }
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/batray/api/tv' && q.method === 'POST') { r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ tv: 'tvstream00000000000001', token: 'tok' })); return; }
  if (u.pathname.startsWith('/batray/api/tv/')) { q.resume(); r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, head: 0, segs: 0, hits: 0, pullAgeS: null, subs: 0 })); return; }
  const f = path.join(root, path.basename(u.pathname));
  if (!q.url.startsWith('/batray/') || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((ok) => { srv.listen(Number(process.env.PORT || 9771), '127.0.0.1', ok); });
const BASE = `http://127.0.0.1:${srv.address().port}/batray/index.html`;

/** The app's bridge as the page sees it (bluetooth_gnss/batray_app main_activity.java, shell_calls.java). */
// eslint-disable-next-line no-shadow -- runs in the page: its own copies of the reading, the facts and the settings
function pretend({ real, info, settings, first }) {
  const w = window, KEEP = 'pretend';
  const base = { version: '1.0.0', watch: true, running: true, packs: [], share: { on: false, name: '', link: null, proven: false, unproven: '', state: 'off', viewers: 0, why: '' }, tv: [], log: { on: false, sent_at: 0, why: '', id: '', bytes: 24000 },
    setup: ['app_near', 'app_bluetooth', 'app_notify', 'app_battery', 'app_unused', 'app_lock', 'app_start'].map((id) => ({ id, state: 'ok' })), can_reset: true, bt_reset: true, auto_start: true, auto_connect: true };
  const pack = (n, name, over) => ({ id: `android-${n}`, name, key: name, phase: 'reading', off: false, live: true, attempt: 0, next_s: null, why: '', drops: 0, fails: 0, at: Date.now(), age_ms: 400, reading: real, info, settings, ...over });
  w.calls = []; w.st = JSON.parse(sessionStorage.getItem(KEEP) || 'null') || base; w.pack = pack;
  if (!first && !w.st.packs.length) w.st.packs = [pack(1, 'Sea hut'), pack(2, 'LFP 8S', { phase: 'waiting', next_s: 38, live: false, reading: null, at: 0, age_ms: null, info: null, settings: null, why: 'the link dropped (Android code 8)', drops: 4, fails: 9 })];
  w.savedNow = { version: '1.0.0', alerts: { rules: { socLow: { on: true, value: 44, holdS: 60 } }, channels: { chrome: true, ntfy: false }, ntfy: { server: 'https://ntfy.sh', topic: '', token: '' } }, cut: { mode: 'pct', pct: 17, v: null }, lang: 'en', android: 15, brand: 'iQOO', packs_max: 7, crashed: false };
  const find = (id) => w.st.packs.find((p) => p.id === id);
  const later = (n, f) => { void (async () => { w.batrayAnswer(n, await f()); })(); };
  const OK = { ok: true };
  const does = {
    state: () => { for (const p of w.st.packs) if (p.phase === 'reading' && p.live) { p.at = Date.now(); p.age_ms = 300; } const s = JSON.stringify(w.st); w.st.tv = []; return JSON.parse(s); },
    saved: () => w.savedNow, find: () => ({ why: '', list: w.found || [{ name: 'JK_B1A24S15P', addr: 'C8:47:80:00:12:34', rssi: -61, jk: true }, { name: '<b>x</b>', addr: 'C8:47:80:00:12:35', rssi: -88, jk: false }] }),
    add: (a) => { if (w.st.packs.some((p) => p.addr === a.addr)) return { ok: false }; w.st.packs.push(pack(w.st.packs.length + 1, a.name, { phase: 'connecting', attempt: 1, reading: null, info: null, settings: null, live: false, at: 0, addr: a.addr })); return OK; },
    remove: (a) => { w.st.packs = w.st.packs.filter((p) => p.id !== a.id); return OK; }, rename: (a) => { find(a.id).name = a.name; return OK; },
    pack_on: (a) => { const p = find(a.id); p.off = !a.on; p.phase = a.on ? 'connecting' : 'stopped'; p.attempt = a.on ? 1 : 0; p.live = a.on; p.next_s = null; if (a.on) setTimeout(() => { p.phase = 'reading'; p.reading = real; }, 900); return OK; },
    share: (a) => { w.st.share.on = a.on; w.st.share.name = a.name; w.st.share.state = a.on ? 'connecting' : 'off'; if (!a.on) w.st.share.viewers = 0; else if (!w.st.share.link) w.newLink(); else w.st.share.state = 'live'; return OK; },
    share_new: () => { w.st.share.link = null; if (w.st.share.on) w.newLink(); return OK; },
    store: (a) => { later(a.n, async () => (await fetch('/store', { method: 'POST', body: JSON.stringify(a.q) })).json()); return OK; },
    space: () => ({ usage: 5e6, quota: 1e9 }), backup: (a) => { later(a.n, async () => ({ ok: true })); return OK; }, restore: (a) => { later(a.n, async () => ({ ok: true, r: { days: 2, rows: 900, bad: 0, why: '' } })); return OK; },
    log_text: (a) => { later(a.n, async () => ({ text: 'one\ntwo\nthree' })); return OK; }, log_file: (a) => { later(a.n, async () => OK); return OK; }, save: (a) => { later(a.n, async () => OK); return OK; },
    log_send: () => { setTimeout(() => { w.st.log.sent_at = Date.now(); w.st.log.id = 'abc123'; }, 300); return OK; }, debug: (a) => { w.st.log.on = a.on; return OK; },
    test_ntfy: (a) => { later(a.n, async () => ({ ok: true, why: '' })); return OK; }, exit: () => OK,
    auto_start: (a) => { w.st.auto_start = a.on; return OK; }, auto_connect: (a) => { w.st.auto_connect = a.on; return OK; }, bt_reset: (a) => { w.st.bt_reset = a.on; return OK; }, watch: () => { w.st.watch = true; return OK; },
  };
  w.newLink = () => { const k = String(Date.now()).slice(-6); setTimeout(() => { w.st.share.link = `https://www.clearevo.com/batray/?view=${'R'.repeat(16)}${k}#k=${'K'.repeat(22)}`; w.st.share.state = 'live'; }, 600); };
  w.shell = { call(name, a) { const args = JSON.parse(a); if (!['state', 'find', 'store', 'log', 'space'].includes(name)) w.calls.push([name, args]); return JSON.stringify((does[name] || (() => OK))(args)); } };
}

const browser = await chromium.launch();
async function open(viewport, over = {}) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: viewport.width < 700 });
  const p = await c.newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.stack || e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/404|ERR_FAILED/.test(m.text())) p.errors.push(m.text()); });
  p.outside = []; p.on('request', (r) => { if (!r.url().startsWith(BASE.replace('/batray/index.html', '')) && !/^(data|blob):/.test(r.url())) p.outside.push(r.url()); });
  await p.route((u) => u.host !== new URL(BASE).host, (r) => r.abort());   // nothing leaves this machine from a test
  await p.addInitScript(pretend, { real: JSON.parse(JSON.stringify(real)), info: JSON.parse(JSON.stringify(info)), settings: JSON.parse(JSON.stringify(settings)), ...over });
  if (over.set) await p.addInitScript(over.set);
  await p.goto(BASE); await p.waitForTimeout(1500);
  return p;
}
const txt = (p, sel) => p.locator(sel).innerText();
const did = (p, name) => p.evaluate((n) => window.calls.filter((c) => c[0] === n).map((c) => c[1]), name);
const PHONE = { width: 390, height: 800 };


try {
  // ---- R7-1. A viewer's TV request that reaches the page while it has no share is kept (native.js `asks`, review 6: one that
  // came before the page had its share waits for it) with no time and no end. The service still hands requests over for
  // the moments its socket takes to end after the person stopped sharing (shell_calls.state polls watcher.tv_asks; the
  // page drops its share at the tap). Such a request waits in the page for as long as the app's screen lives, and the
  // next time the person shares, a TV stream starts by itself for a viewer who asked before the share was stopped.
  const LINK = `https://www.clearevo.com/batray/?view=${'R'.repeat(22)}#k=${'K'.repeat(22)}`;
  const sharing = (link) => { const s = window.st; s.share = { on: true, name: 'Farm', link, proven: true, unproven: '', state: 'live', viewers: 1, why: '' }; };
  const ask = (p, nonce, from) => p.evaluate(([n, f]) => { window.st.tv.push({ v: { act: 'start', nonce: n }, from: f }); }, [nonce, from]);
  const tvCalls = async (p) => (await did(p, 'tv')).map((c) => [c.to, c.v && c.v.nonce, c.v && c.v.on]);

  // premise: a viewer's request while the share is on is handled at once
  let p = await open(PHONE, { set: `(${sharing})(${JSON.stringify(LINK)})` });
  await p.waitForTimeout(1500);
  await ask(p, 'now1', 'viewer-a'); await p.waitForTimeout(4000);
  check((await tvCalls(p)).some((c) => c[0] === 'viewer-a' && c[1] === 'now1'), 'premise: a request while sharing is answered to its asker', await tvCalls(p));
  await p.context().close();

  p = await open(PHONE, { set: `(${sharing})(${JSON.stringify(LINK)})` });
  await p.waitForTimeout(1500);
  check(await p.evaluate(() => document.getElementById('share').classList.contains('on')), 'premise: the page shows the share', null);
  await p.evaluate(() => document.getElementById('share').click()); await p.waitForTimeout(200);                 // the person stops sharing
  check((await did(p, 'share')).at(-1).on === false, 'premise: the share was stopped', await did(p, 'share'));
  await ask(p, 'late1', 'viewer-b'); await p.waitForTimeout(1500);                                             // a request the service still took while its socket was ending
  check(!(await tvCalls(p)).some((c) => c[1] === 'late1'), 'premise: nothing is done with it now', await tvCalls(p));
  await p.waitForTimeout(12000);                                                                               // much later
  await p.evaluate(() => document.getElementById('share').click()); await p.waitForTimeout(400);
  await p.evaluate(() => document.getElementById('shareGo').click()); await p.waitForTimeout(6000);
  check((await did(p, 'share')).at(-1).on === true, 'premise: shared again', await did(p, 'share'));
  check(!(await tvCalls(p)).some((c) => c[1] === 'late1') && !(await p.evaluate(() => document.getElementById('tv').classList.contains('on') || document.getElementById('tv').classList.contains('busy'))), 'R7-1: a TV request from before the share was stopped does not start a stream when the person shares again', await tvCalls(p));
  check(p.errors.length === 0, 'no error', p.errors);
  await p.context().close();
  // ---- Cast in the app. The app's side as tv_cast.java has it: one state for the process (`shown`, static), kept over
  // every screen; look() publishes it as it is, play() takes the page's number `n` and clears why / player.
  const castApp = (old) => {
    const w = window, c = w.st.cast = old || { list: [], ready: true, why: '', dev: '', player: '', idle: '', t: 0, n: 0 }, call = w.shell.call;
    w.shell.call = (name, a) => {
      const x = JSON.parse(a);
      if (name === 'cast_look') { w.calls.push([name, x]); if (x.on) c.list = [{ id: 'r1', name: 'Den' }]; return '{"ok":true}'; }
      if (name === 'cast_play') { w.calls.push([name, x]); Object.assign(c, { n: x.n, why: '', player: '', idle: '', t: 0 }); setTimeout(() => { c.dev = 'Den'; c.player = 'BUFFERING'; }, 700); setTimeout(() => { c.player = 'PLAYING'; c.t = 4; }, 2000); return '{"ok":true}'; }
      if (name === 'cast_end') { Object.assign(c, { dev: '', player: '', t: 0 }); return '{"ok":true}'; }
      return call(name, a);
    };
  };
  const hint = (q) => q.evaluate(() => document.getElementById('tvCastHint').textContent);

  // ---- R7-2. The page numbers its Cast taps from 1 again each time the screen is made (native.js castN), while the app's
  // cast state lives as long as the process, which the watch keeps alive for weeks. The screen before ended with a TV
  // that did not answer (state {why: connect, n: 1}). Opened again, the first Cast tap is number 1 too: the flow reads the
  // old state as this tap's answer and says "cast failed: the TV did not answer" at once, while the TV it was just
  // given takes the stream and plays.
  p = await open(PHONE, { set: `(${castApp})(${JSON.stringify({ list: [{ id: 'r1', name: 'Den' }], ready: true, why: 'connect', dev: '', player: '', idle: '', t: 0, n: 1 })})` });
  await p.evaluate(() => document.getElementById('tvCastTest').click()); await p.waitForTimeout(1300);
  check(await p.locator('#sheetItems .item').count() === 1, 'premise: the TV is listed', await txt(p, '#sheet').catch(() => ''));
  await p.locator('[data-add]').click(); await p.waitForTimeout(3200);
  check((await did(p, 'cast_play')).length === 1 && (await p.evaluate(() => window.st.cast.player)) === 'PLAYING', 'premise: the TV was given the stream and plays it', await p.evaluate(() => window.st.cast));
  check(!/failed|did not answer/i.test(await hint(p)) && await p.locator('#sheet').isVisible() && /playing/i.test(await txt(p, '#sheetLead').catch(() => '')), 'R7-2: the first Cast tap of a screen opened again is not answered with the failure of the screen before', [await hint(p), await txt(p, '#sheetLead').catch(() => '(no sheet)')]);
  check(p.errors.length === 0, 'no error', p.errors);
  await p.context().close();

  // ---- R7-3. Once the sheet that says "playing" is closed, nothing reads the app's cast state any more (appCastFlow
  // ends with the sheet). The TV is switched off or given to another app (tv_cast.onSessionEnded: no device, no player):
  // the TV card goes on saying that it plays, for as long as the screen lives.
  p = await open(PHONE, { set: `(${castApp})()` });
  await p.evaluate(() => document.getElementById('tvCastTest').click()); await p.waitForTimeout(1300);
  await p.locator('[data-add]').click(); await p.waitForTimeout(3200);
  check(/playing/i.test(await txt(p, '#sheetLead').catch(() => '')), 'premise: it plays, and the sheet says so', await txt(p, '#sheet').catch(() => ''));
  await p.locator('[data-act=ok]').click(); await p.waitForTimeout(700);
  const said = await hint(p);
  check(/Den/.test(said), 'premise: the TV card names the TV that plays', said);
  await p.evaluate(() => Object.assign(window.st.cast, { dev: '', player: '', t: 0 })); await p.waitForTimeout(4000);   // the session ended at the TV
  check(await hint(p) !== said, 'R7-3: the TV card stops saying that the TV plays once its session ended', await hint(p));
  check(p.errors.length === 0, 'no error', p.errors);
  await p.context().close();
} finally { await browser.close(); srv.close(); cli.stdin.end(); cli.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(fails ? `${fails} FAILED` : 'review 7 (fable) app page ok');
process.exit(fails ? 1 : 0);
