// BatRay by ClearEvo.com - tests: review round 5 (Fable), the page as the Android app's screen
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
// node test/browser/review5_fable_app_page.mjs      PAGE=<folder> for the copy inside the app; PORT (default 9731)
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'batray-review5-')), t0 = Date.now();
const cli = spawn(path.join(repo, 'rust/batray_store/target/release/examples/cli'), [dir, String(t0)], { stdio: ['pipe', 'pipe', 'inherit'] });
const wants = []; readline.createInterface({ input: cli.stdout }).on('line', (l) => wants.shift()(l));
const store = (q) => new Promise((ok) => { wants.push(ok); cli.stdin.write(`${JSON.stringify(q)}\n`); });
const real = decodeCellInfo(buildDemoFrame(demoState(40), 1), 15), info = decodeDeviceInfo(buildDemoDeviceInfo()), settings = decodeSettings(buildDemoSettings(), 15);
for (let i = 0; i < 1500; i++) await store({ op: 'reading', name: 'Sea hut', d: { ...real, soc: 90 - i / 40, current: Math.sin(i / 90) * 20, power: Math.sin(i / 90) * 1000 }, t: t0 - (1500 - i) * 12000 });
await store({ op: 'flush' });

const TYPE = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' };
const srv = http.createServer((q, r) => {
  if (q.url === '/store') { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { void store(JSON.parse(b)).then((l) => r.writeHead(200).end(l)); }); return; }
  const f = path.join(root, path.basename(new URL(q.url, 'http://x').pathname));
  if (!q.url.startsWith('/batray/') || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((ok) => { srv.listen(Number(process.env.PORT || 9731), '127.0.0.1', ok); });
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
/** A row of the menu, as a person taps it. */
async function menu(p, row) { await p.click('#menuBtn'); await p.waitForTimeout(350); await p.locator(row).click(); await p.waitForTimeout(350); }
const PHONE = { width: 390, height: 800 };


try {
  // ---- R5-4. The watch is wanted, the service is not running (state.watch true, state.running false): Android refused
  // to keep it running because "Nearby devices" was not allowed when the app opened (watch_service.onStartCommand:
  // refused(), stopSelf()). The service is started only by main_activity.onCreate, by onRequestPermissionsResult and by
  // the page's `watch` call. A permission refused twice is given on Android's own page (main_activity opens it); coming
  // back from there runs none of the three (the activity has no onResume). On the screen every battery is
  // "disconnected", the card's "not reading - Start" line is hidden (shown only while state.watch is false), and
  // Connect sends only `now`, which the app answers {ok: false}: nothing on the screen starts the watch again.
  let p = await open(PHONE, { set: () => { const s = window.st; s.running = false; delete s.share.state; delete s.share.viewers; delete s.share.why; s.log = { on: false }; for (const x of s.packs) { x.phase = 'stopped'; x.live = false; for (const k of ['attempt', 'next_s', 'why', 'drops', 'fails', 'reading', 'info', 'settings', 'at', 'age_ms']) delete x[k]; } } });
  check(/disconnected from Sea hut/i.test(await txt(p, '#stat')) && await p.locator('#appIdle').isVisible(), 'nothing is read, and the card offers Start', [await txt(p, '#stat'), await p.locator('#appIdle').isHidden()]);
  await p.evaluate(() => document.getElementById('disconnect').click()); await p.waitForTimeout(700);   // the toolbar's Connect
  check((await did(p, 'now')).length === 1, 'premise: Connect reaches the app', await p.evaluate(() => window.calls));
  check((await did(p, 'watch')).length >= 1, 'R5-4: Connect starts a watch that is wanted but not running', await p.evaluate(() => window.calls.filter((c) => !['saved', 'alerts', 'cut', 'awake'].includes(c[0]))));
  check(p.errors.length === 0, 'no error', p.errors);
  await p.context().close();

  // ---- R5-5. A renamed battery loses its history on the screen. The store keeps every reading under the battery's NAME
  // (history.reading(l.name, ..); the page asks query / span with p = the label), and `rename` only changes
  // batray.json (store.rename_pack): no row is renamed. From the rename on the page asks for the new name: the History
  // tab says "Collecting readings for the trend" and then draws only what came after it; the days before are still on
  // the phone, under a name no battery has (and watcher.sync ends the Bluetooth link and makes a new one for it).
  // Renaming is the app's own feature: a JK BMS calls itself JK_B2A8S20P, a person calls it "Hut".
  p = await open(PHONE);
  await menu(p, '[data-go^=trendCard]'); await p.waitForTimeout(2500);
  const before = await txt(p, '#trendEnergy');
  check(await p.locator('#trendCard').isVisible() && /charged \d+(\.\d+)? kWh/.test(before), 'premise: five hours of readings are drawn', before);
  await p.evaluate(() => window.batrayBack()); await p.waitForTimeout(300);
  await p.locator('#appPacks button', { hasText: 'Rename' }).first().click(); await p.fill('#sheetInput', 'Hut A'); await p.locator('[data-act=ok]').click(); await p.waitForTimeout(700);
  check((await did(p, 'rename')).at(-1).name === 'Hut A' && /Hut A/.test(await txt(p, '#packBar')), 'premise: renamed', await did(p, 'rename'));
  for (let i = 20; i >= 0; i--) await store({ op: 'reading', name: 'Sea hut', d: real, t: Date.now() - i * 3000 });   // the service goes on, under the battery's first name
  await store({ op: 'flush' });
  await p.evaluate(() => sessionStorage.setItem('pretend', JSON.stringify(window.st))); await p.reload(); await p.waitForTimeout(1500);   // the app opened again
  await menu(p, '[data-go^=trendCard]'); await p.waitForTimeout(3000);
  const after = await p.locator('#trendCard').isVisible() ? await txt(p, '#trendEnergy') : `(no chart) ${(await txt(p, '#trendWait').catch(() => '')).trim()}`;
  check(/charged \d+(\.\d+)? kWh/.test(after), 'R5-5: a renamed battery still shows the readings from before its new name', { before, after });
  check(p.errors.length === 0, 'no error', p.errors);
  await p.context().close();
} finally { await browser.close(); srv.close(); cli.stdin.end(); cli.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(fails ? `${fails} FAILED` : 'review 5 (fable) app page ok');
process.exit(fails ? 1 : 0);
