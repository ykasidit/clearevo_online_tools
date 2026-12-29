// BatRay by ClearEvo.com - tests (batray_app_page.mjs): the page as the Android app's screen, over a pretend app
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
// node test/browser/batray_app_page.mjs [folder for pictures]     PAGE=<folder> for the copy inside the app
// The history is the app's real store (rust/batray_store) behind the pretend bridge; its own server and browser.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import readline from 'node:readline';

const { chromium } = createRequire(import.meta.url)('playwright');
const repo = path.resolve(import.meta.dirname, '../..'), root = path.resolve(process.env.PAGE || path.join(repo, 'public/batray')), shots = process.argv[2] || '';
const { decodeCellInfo, decodeDeviceInfo, decodeSettings } = await import(path.join(repo, 'public/batray/jkbms.js'));
const { demoState, buildDemoFrame, buildDemoDeviceInfo, buildDemoSettings } = await import(path.join(repo, 'public/batray/demo.js'));
let fails = 0;
const check = (ok, what, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` - got ${JSON.stringify(got).slice(0, 600)}`}`); if (!ok) fails++; };

// ---- the store: a day of readings in the app's own database ----
const built = spawnSync('cargo', ['build', '--release', '--quiet', '--example', 'cli', '--manifest-path', path.join(repo, 'rust/batray_store/Cargo.toml')], { encoding: 'utf8' });
if (built.status !== 0) throw new Error(built.stderr || 'no cargo');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'batray-app-page-')), t0 = Date.now();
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
await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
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
    cast_look: () => { if (!w.st.cast) w.st.cast = { list: [], ready: true, why: '', dev: '', player: '', idle: '', t: 0, n: 0 }; setTimeout(() => { w.st.cast.list = w.tvs || [{ id: 'r1', name: 'Living <b>room</b>' }]; }, 300); return OK; },
    cast_play: (a) => { const c = w.st.cast; Object.assign(c, { n: a.n, why: '', player: '', idle: '', t: 0 }); setTimeout(() => { if (w.castBad) { c.why = 'connect'; return; } c.dev = 'Living <b>room</b>'; c.player = 'BUFFERING'; }, 700); setTimeout(() => { if (!w.castBad) { c.player = 'PLAYING'; c.t = 4; } }, 2000); return OK; },
    cast_end: () => { Object.assign(w.st.cast, { dev: '', player: '', t: 0 }); return OK; },
    test_ntfy: (a) => { later(a.n, async () => ({ ok: true, why: '' })); return OK; }, exit: () => OK,
    auto_start: (a) => { w.st.auto_start = a.on; return OK; }, auto_connect: (a) => { w.st.auto_connect = a.on; return OK; }, bt_reset: (a) => { w.st.bt_reset = a.on; return OK; }, watch: () => { w.st.watch = true; return OK; },
  };
  w.newLink = () => { const k = String(Date.now()).slice(-6); setTimeout(() => { w.st.share.link = `https://www.clearevo.com/batray/?view=${'R'.repeat(16)}${k}#k=${'K'.repeat(22)}`; w.st.share.state = 'live'; }, 600); };
  w.shell = { call(name, a) { const args = JSON.parse(a); if (!['state', 'find', 'store', 'log', 'space'].includes(name)) w.calls.push([name, args]); return JSON.stringify((does[name] || (() => OK))(args)); } };
}

const browser = await chromium.launch();
async function open(viewport, over = {}) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: viewport.width < 700 });
  const p = await c.newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.stack || e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/404|ERR_FAILED/.test(m.text())) p.errors.push(m.text()); });
  p.outside = []; p.on('request', (r) => { if (!r.url().startsWith(BASE.replace('/batray/index.html', '')) && !/^(data|blob):/.test(r.url())) p.outside.push(r.url()); });
  await p.route((u) => u.host !== new URL(BASE).host, (r) => r.abort());   // nothing leaves this machine from a test
  await p.addInitScript(pretend, { real: JSON.parse(JSON.stringify(real)), info: JSON.parse(JSON.stringify(info)), settings: JSON.parse(JSON.stringify(settings)), ...over });
  if (over.set) await p.addInitScript(over.set);
  await p.goto(BASE); await p.waitForTimeout(1500);
  return p;
}
const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) }); };
const txt = (p, sel) => p.locator(sel).innerText();
const did = (p, name) => p.evaluate((n) => window.calls.filter((c) => c[0] === n).map((c) => c[1]), name);
/** A row of the menu, as a person taps it. */
async function menu(p, row) { await p.click('#menuBtn'); await p.waitForTimeout(350); await p.locator(row).click(); await p.waitForTimeout(350); }
const PHONE = { width: 390, height: 800 };

try {
  // ---- 1. first run: nothing added yet; the search is the page's own list
  let p = await open(PHONE, { first: true });
  check(await p.locator('#empty').isVisible() && /near the battery/.test(await txt(p, '#emptyTxt')), 'first run says where the phone goes', await txt(p, '#main'));
  check(!/Chrome or Edge|this tab|chooser/.test(await txt(p, 'body')), 'no browser words on the first screen', (await txt(p, 'body')).match(/.{30}(Chrome or Edge|this tab|chooser).{30}/));
  await shot(p, '1-first');
  await p.click('#connectBig'); await p.waitForTimeout(1300);
  check(await p.locator('#sheetItems .item').count() === 2 && /strong signal/.test(await txt(p, '#sheetItems')) && /<b>x<\/b>/.test(await txt(p, '#sheetItems')), 'the search lists what it finds, names as text', await txt(p, '#sheet'));
  await shot(p, '2-find');
  await p.locator('[data-add]').first().tap(); await p.waitForTimeout(900);
  check((await did(p, 'add')).length === 1 && (await did(p, 'find_stop')).length === 1 && await p.locator('#sheet').isHidden(), 'Add adds it, ends the search and closes the list', await p.evaluate(() => window.calls));
  check(/connecting to JK_B1A24S15P/i.test(await txt(p, '#offlineTxt') + await txt(p, '#reCount') + await txt(p, '#stat')), 'the page follows the connecting', await txt(p, '#main'));
  check(!/undefined|NaN/.test(await txt(p, 'body')), 'no undefined on the screen', (await txt(p, 'body')).match(/.{40}(undefined|NaN).{40}/));
  check(p.errors.length === 0, 'no error on the first run', p.errors);
  await p.context().close();

  // ---- 2. two batteries, one of them lost
  p = await open(PHONE);
  check(/BatRay by ClearEvo.com v1.0.0/.test(await p.locator('#titleText').textContent()), 'the app\'s version in the title', await p.locator('#titleText').textContent());
  check(await txt(p, '.pchip.on .pn') === 'Sea hut' && (await p.locator('#fSoc').textContent()).startsWith(String(real.soc)), 'opens on the battery that is read', await txt(p, '#packBar'));
  check(await p.locator('#cells > *').count() >= real.cells.length && /4/.test(await txt(p, '#secondary')), 'cells and details are the page\'s own', await txt(p, '#secondary'));
  check(await p.locator('#settingsCard').isVisible() && await p.locator('#device').isVisible(), 'device facts and BMS settings are shown', null);
  check(await p.inputValue('#cutoff') === '17' && await p.evaluate(() => JSON.parse(localStorage.getItem('batray_alerts')).rules.socLow.value) === 44, 'cut-off and alert limits come from the app', await p.inputValue('#cutoff'));
  for (const id of ['frontNote', 'btNote', 'toneRow', 'keepAwakeRow', 'gaNote']) check(await p.locator(`#${id}`).isHidden(), `${id} is for a browser only`, id);
  await shot(p, '3-now');
  const words = await p.evaluate(() => document.body.innerText);
  check(!/undefined|NaN|\[object/.test(words), 'no undefined on the screen', words.match(/.{40}(undefined|NaN|\[object).{40}/));
  check(!/this tab|in Chrome|browser/i.test(words.replace(/TV browser[^\n]*|close BatRay in Chrome[^\n]*|open your share link in Chrome[^\n]*/g, '')), 'no talk of tabs and browsers', words.match(/.{40}(this tab|in Chrome|browser).{40}/i));
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone', await p.evaluate(() => document.documentElement.scrollWidth));
  await p.locator('.pchip', { hasText: 'LFP 8S' }).tap(); await p.waitForTimeout(700);
  check(/reconnecting to LFP 8S in 38 s/.test(await txt(p, '#reCount')) && await p.locator('#reNow').isVisible(), 'a lost battery counts down', await txt(p, '#offline'));
  await shot(p, '4-lost');
  await p.click('#reNow'); check((await did(p, 'now')).some((a) => a.id === 'android-2'), 'Reconnect now reaches the app', await did(p, 'now'));
  await p.click('#cancelRe'); await p.waitForTimeout(700);
  check((await did(p, 'pack_on')).some((a) => a.id === 'android-2' && a.on === false) && await p.locator('#reIdle').isVisible(), 'Cancel leaves the battery alone', await did(p, 'pack_on'));
  await p.click('#disconnect'); await p.waitForTimeout(1900);
  check((await did(p, 'pack_on')).at(-1).on === true && await p.locator('#disconnect').getAttribute('aria-pressed') === 'true', 'Connect takes it again', await did(p, 'pack_on'));

  // ---- 3. history from the app's store
  await p.locator('.pchip', { hasText: 'Sea hut' }).tap();
  await menu(p, '[data-go^=trendCard]'); await p.waitForTimeout(2000);
  check(await p.locator('#trendCard').isVisible() && await p.locator('#trend canvas').count() > 0 && /kWh|Wh/.test(await txt(p, '#trendEnergy')), 'the chart draws the app\'s stored readings', await txt(p, '#main'));
  check(await p.locator('#histOff').isHidden() && /days?|MB|KB/.test(await txt(p, '#stHistSize')), 'the storage box counts them', await txt(p, '#storage'));
  await shot(p, '5-history');
  await p.click('#histRestore'); await p.waitForTimeout(500);
  check(/Restored 2 days/.test(await txt(p, '#toast')), 'Restore says what came in', await txt(p, '#toast'));
  await p.click('#histBackup'); check((await did(p, 'backup')).length === 1, 'Download hands the file over', null);
  await p.click('#histBrowse'); await p.waitForTimeout(500);
  check(await p.locator('#sheetItems .item').count() >= 1, 'Browse lists the days', await txt(p, '#sheet'));
  check(await p.evaluate(() => window.batrayBack()) === true, 'Android\'s Back closes the sheet', null); await p.waitForTimeout(300);
  check(await p.locator('#sheet').isHidden() && await p.locator('#trendCard').isVisible(), 'and stays on History', null);
  await p.evaluate(() => window.batrayBack()); await p.waitForTimeout(300);
  check(await p.locator('#cellsCard').isVisible() && await p.evaluate(() => window.batrayBack()) === false, 'then to Now, then out', null);

  // ---- 4. sharing
  await p.click('#share'); await p.waitForTimeout(200);
  check(/Anyone with the link sees/.test(await txt(p, '#shareWarn')), 'sharing says who sees what', await txt(p, '#sharePanel'));
  await p.fill('#shareName', 'Hut'); await p.click('#shareGo'); await p.waitForTimeout(1800);
  check((await did(p, 'share')).at(-1).name === 'Hut' && await p.locator('#qrPanel').isVisible() && /view=R/.test(await txt(p, '#qrLink')), 'the share is on with its QR', await txt(p, '#main'));
  check((await did(p, 'copy')).length === 1 && await p.locator('#shareSend').isVisible(), 'link copied, and can be sent', await did(p, 'copy'));
  await p.evaluate(() => { window.st.share.viewers = 2; }); await p.waitForTimeout(800);
  check(/2/.test(await txt(p, '#liveTxt')), 'the viewers are counted', await txt(p, '#liveTxt'));
  await p.locator('#qrPanel').scrollIntoViewIfNeeded(); await shot(p, '6-share');
  await p.evaluate(() => sessionStorage.setItem('pretend', JSON.stringify(window.st))); await p.reload(); await p.waitForTimeout(1500);
  check(await p.locator('#liveChip').isVisible() && await p.locator('#share').evaluate((b) => b.classList.contains('on')) && (await did(p, 'share')).length === 0, 'opened again: the share goes on as it was', await did(p, 'share'));
  await p.click('#share'); await p.waitForTimeout(700);
  check((await did(p, 'share')).at(-1).on === false && await p.locator('#liveChip').isHidden(), 'and stops from here', await did(p, 'share'));
  await p.click('#share'); await p.waitForTimeout(200);
  const oldLink = await p.evaluate(() => window.st.share.link);
  await p.locator('#shareReuse').setChecked(false); await p.click('#shareGo'); await p.waitForTimeout(1800);
  check((await did(p, 'share_new')).length === 1 && !(await txt(p, '#qrLink')).includes(oldLink) && /view=R/.test(await txt(p, '#qrLink')), 'a fresh link when asked for', [oldLink, await txt(p, '#qrLink')]);
  await p.click('#liveStop'); await p.waitForTimeout(500);

  // ---- 5. alerts, cut-off, checklist, the phone's card
  await p.locator('#alertsCard > summary').click();
  await p.locator('#alNtfy').check(); await p.fill('#alTopic', 'hut_long_topic'); await p.locator('#alTopic').blur(); await p.click('#alNtfyTest'); await p.waitForTimeout(400);
  const al = (await did(p, 'alerts')).at(-1);
  check(al.v.channels.ntfy === true && al.v.ntfy.topic === 'hut_long_topic' && (await did(p, 'test_ntfy')).at(-1).to.topic === 'hut_long_topic' && /Sent/.test(await txt(p, '#toast')), 'ntfy is set, tested and kept in the app', al);
  await p.locator('[data-val=socLow]').fill('33'); await p.locator('[data-val=socLow]').blur();
  check((await did(p, 'alerts')).at(-1).v.rules.socLow.value === 33, 'a changed limit reaches the app', (await did(p, 'alerts')).at(-1));
  await p.locator('#alertsCard').scrollIntoViewIfNeeded(); await shot(p, '7-alerts');
  await p.fill('#cutoff', '20'); await p.locator('#cutoff').blur(); await p.waitForTimeout(700);
  check((await did(p, 'cut')).at(-1).v.pct === 20, 'the cut-off reaches the app', (await did(p, 'cut')).at(-1));
  await p.evaluate(() => { window.st.setup.find((i) => i.id === 'app_battery').state = 'missing'; window.st.share.unproven = ''; }); await p.waitForTimeout(700);
  check(/2 to do/.test(await txt(p, '#appSetup')) && await p.locator('#setupWarn').getAttribute('hidden') === null, 'something missing in the setup shows at once', await txt(p, '#appCard'));
  await p.locator('#appCard').scrollIntoViewIfNeeded(); await shot(p, '8-card');
  await p.click('#appSetup'); await p.waitForTimeout(300);
  check(/BatRay may run all the time - missing/.test(await txt(p, '#sheetItems')), 'the checklist names it', await txt(p, '#sheetItems')); await shot(p, '9-setup');
  await p.locator('[data-tog=app_maker]').tap(); await p.waitForTimeout(700); check(/1 to do/.test(await p.locator('#appSetup').textContent()), 'the maker\'s own switch is confirmed by the person', await p.locator('#appSetup').textContent());
  await p.locator('[data-fix=app_battery]').tap(); check((await did(p, 'open')).at(-1).what === 'battery', 'and opens the right page of Android\'s', await did(p, 'open'));
  await p.evaluate(() => window.batrayBack()); await p.waitForTimeout(300);
  await p.locator('#appPacks button', { hasText: 'Rename' }).first().click(); await p.fill('#sheetInput', 'Hut A'); await p.locator('[data-act=ok]').click(); await p.waitForTimeout(700);
  check(/Hut A/.test(await txt(p, '#packBar')), 'a battery is renamed', await txt(p, '#packBar'));
  await p.locator('#appPacks button', { hasText: 'Remove' }).nth(1).click(); await p.waitForTimeout(200); await p.locator('[data-act=ok]').click(); await p.waitForTimeout(700);
  check(await p.locator('.pchip[data-pack]').count() === 1, 'and removed', await txt(p, '#packBar'));

  // ---- 6. the log, Thai, DEMO
  await menu(p, '#debugBtn'); await p.waitForTimeout(200);
  check(/Every 15 minutes/.test(await txt(p, '#sheetLead')), 'sending the log is asked first', await txt(p, '#sheet'));
  await p.locator('[data-act=ok]').click(); await p.waitForTimeout(600);
  check((await did(p, 'debug')).at(-1).on === true && await p.locator('#debugBtn').getAttribute('aria-pressed') === 'true', 'and then on', await did(p, 'debug'));
  await menu(p, '#upload'); await p.waitForTimeout(200); await p.locator('[data-act=ok]').click(); await p.waitForTimeout(1700);
  check(/abc123/.test(await txt(p, '#toast')), 'an upload tells its id', await txt(p, '#toast'));
  await menu(p, '#langBtn'); await p.locator('[data-opt=th]').click(); await p.waitForTimeout(700);
  check((await did(p, 'lang')).at(-1).v === 'th' && /มือถือเครื่องนี้/.test(await txt(p, '#appCard')), 'Thai everywhere, also in the app\'s notifications', await txt(p, '#appCard'));
  await p.locator('#appCard').scrollIntoViewIfNeeded(); await shot(p, '10-thai');
  check(p.outside.filter((u) => process.env.PAGE || !/googletagmanager/.test(u)).length === 0, 'nothing is asked from outside', p.outside);
  check(p.errors.length === 0, 'no error', p.errors);
  await p.context().close();

  p = await open(PHONE, { first: true });
  await p.click('#demoBtn'); await p.waitForTimeout(3000);
  check(await p.locator('#demoBadge').isVisible() && /^\d+%$/.test((await p.locator('#fSoc').textContent()).trim()), 'the DEMO runs in the app', await txt(p, '#main'));
  check(p.errors.length === 0, 'no error in the DEMO', p.errors);
  await p.context().close();

  // ---- 7. a tablet, and a start with everything wrong
  p = await open({ width: 1280, height: 800 }, { set: () => { window.st.watch = false; window.st.setup.find((i) => i.id === 'app_near').state = 'missing'; window.st.packs[0].phase = 'stopped'; window.st.packs[0].live = false; window.st.packs[1].phase = 'stopped'; window.savedNow.crashed = true; } });
  check(/stopped with an error/.test(await txt(p, '#sheetTitle')), 'after a crash the app asks once', await txt(p, '#sheet'));
  await p.locator('[data-act=cancel]').click(); await p.waitForTimeout(400);
  check(await p.locator('#appIdle').isVisible(), 'says that it is not reading', await txt(p, '#appCard'));
  await p.click('#appStart'); check((await did(p, 'watch')).length === 1, 'Start starts it', null);
  await p.click('#addPack'); await p.waitForTimeout(300);
  check(/Android has to allow/.test(await txt(p, '#sheetLead')), 'the search asks Android first', await txt(p, '#sheet'));
  await p.locator('[data-act=allow]').click(); await p.evaluate(() => { window.st.setup.find((i) => i.id === 'app_near').state = 'ok'; }); await p.waitForTimeout(2300);
  check((await did(p, 'permissions')).length === 1 && await p.locator('#sheetItems .item').count() === 2, 'then searches', await txt(p, '#sheet'));
  await shot(p, '11-tablet');
  check(p.errors.length === 0, 'no error on the tablet', p.errors);
  await p.context().close();

  // ---- 8. Cast to TV: the app's own cast library behind the page's button, list and progress sheet
  p = await open(PHONE);
  const cast = () => p.evaluate(() => document.getElementById('tvCastTest').click());
  await cast(); await p.waitForTimeout(1300);
  check(await p.locator('#sheetItems .item').count() === 1 && /Living <b>room<\/b>/.test(await txt(p, '#sheetItems')) && await p.locator('#sheetItems b').count() === 0, 'the TVs that were found are listed, their names as text', await txt(p, '#sheet'));
  await shot(p, '12-cast');
  await p.locator('[data-add]').click(); await p.waitForTimeout(1000);
  check(/waiting|buffer/i.test(await txt(p, '#sheetLead')), 'then the sheet waits for the TV', await txt(p, '#sheet'));
  await p.waitForTimeout(2000);
  check(/playing/i.test(await txt(p, '#sheetLead')) && await p.locator('[data-act=ok]').isVisible(), '... and says that it plays', await txt(p, '#sheet'));
  const sent = (await did(p, 'cast_play'))[0];
  check(sent.id === 'r1' && sent.live === false && /\/batray\/test-tv[.0-9a-f]*\.mp4$/.test(sent.url), 'the app was given the TV and the test picture', sent);
  await p.locator('[data-act=ok]').click(); await p.waitForTimeout(700);
  check((await did(p, 'cast_look')).at(-1).on === false && await p.locator('#tvCast').isEnabled(), 'the search ends, the button is back', await did(p, 'cast_look'));
  await cast(); await p.waitForTimeout(1300);
  check(/connected/.test(await txt(p, '#sheetItems')), 'a second tap shows which TV is connected', await txt(p, '#sheet'));
  await p.locator('[data-act=end]').click(); await p.waitForTimeout(500);
  check((await did(p, 'cast_end')).length === 1, 'and can end it', await did(p, 'cast_end'));
  await p.evaluate(() => { window.castBad = true; }); await cast(); await p.waitForTimeout(1300);
  await p.locator('[data-add]').click(); await p.waitForTimeout(1700);
  check(await p.locator('#sheet').isHidden() && /did not answer/.test(await p.evaluate(() => document.getElementById('tvCastHint').textContent)), 'a TV that does not answer is said', await p.evaluate(() => document.getElementById('tvCastHint').textContent));
  await p.evaluate(() => { window.st.cast = { list: [], why: 'no_library' }; window.tvs = []; }); await cast(); await p.waitForTimeout(1300);
  check(/Google Play services/.test(await txt(p, '#sheetLead')) && await p.locator('#sheetItems .item').count() === 0, 'a phone without the cast library says so', await txt(p, '#sheet'));
  await p.locator('[data-act=cancel]').click(); await p.waitForTimeout(400);
  check(p.errors.length === 0, 'no error while casting', p.errors);
  await p.context().close();

  // ---- 9. the bar and the menu (owner, 2026-12-30): one Android bar, everything under it one page that scrolls
  for (const [w, h] of [[320, 640], [360, 740]]) {
    p = await open({ width: w, height: h });
    const lay = await p.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect(), bar = document.querySelector('.appbar'), kids = [...bar.children].filter((e) => !e.hidden).map((e) => e.getBoundingClientRect()), m = document.getElementById('main');
      return { bar: bar.getBoundingClientRect().height, over: kids.some((k, i) => i && k.left < kids[i - 1].right - 1), wide: document.documentElement.scrollWidth, main: r('main').bottom, inside: ['packBar', 'flowCard', 'trendCard', 'alertsCard', 'debug'].every((id) => m.contains(document.getElementById(id))), foot: m.contains(document.querySelector('.status-bar')), more: m.scrollHeight > m.clientHeight * 2 };
    });
    check(lay.bar >= 56 && lay.bar <= 72 && !lay.over && lay.wide <= w && Math.abs(lay.main - h) <= 1 && lay.inside && lay.foot && lay.more, `${w} px: one bar, and all the rest scrolls under it`, lay);
    await p.click('#menuBtn'); await p.waitForTimeout(400);
    if (w === 360) await shot(p, '13-menu');
    const rows = await p.evaluate(() => { const M = document.getElementById('menu').getBoundingClientRect(); return { left: M.left, small: [...document.querySelectorAll('#menu .mi:not([hidden])')].filter((e) => e.getBoundingClientRect().height < 48 || !e.textContent.trim()).map((e) => e.id || e.dataset.go), go: [...document.querySelectorAll('[data-go]:not([hidden])')].map((e) => e.dataset.go), wide: [...document.querySelectorAll('#menu .mi:not([hidden])')].some((e) => e.scrollWidth > e.clientWidth + 1) }; });
    check(rows.left === 0 && rows.small.length === 0 && !rows.wide && ['flowCard', 'cellsCard', 'alertsCard', 'appCard', 'debug'].every((g) => rows.go.includes(g)), `${w} px: the menu's rows are whole and big enough for a finger`, rows);
    check(await p.evaluate(() => window.batrayBack()) === true, 'Android\'s Back is taken by the open menu', null); await p.waitForTimeout(400);
    check(!(await p.locator('#menu').isVisible()) && await p.evaluate(() => window.batrayBack()) === false, '... closes it, and leaves the app at the next one', null);
    await p.click('#menuBtn'); await p.waitForTimeout(400); await p.mouse.click(w - 8, h / 2); await p.waitForTimeout(400);
    check(!(await p.locator('#menu').isVisible()), 'a tap beside the menu closes it', null);
    await menu(p, '[data-go=alertsCard]'); await p.waitForTimeout(900);
    const at = await p.evaluate(() => { const e = document.getElementById('alertsCard'), b = e.getBoundingClientRect(), m = document.getElementById('main'); return { open: e.open, top: b.top, end: m.scrollTop + m.clientHeight >= m.scrollHeight - 2, h: m.clientHeight }; });
    check(at.open && at.top < 120, 'a row of the menu goes to its part of the page and opens it', at);
    await menu(p, '#langBtn'); check(await p.locator('#sheet').isVisible(), 'a row that asks something opens its sheet', null);
    await p.evaluate(() => window.batrayBack()); await p.waitForTimeout(400);
    check(!(await p.locator('#sheet').isVisible()) && !(await p.locator('#menu').isVisible()) && await p.evaluate(() => window.batrayBack()) === false, '... which Back closes, with nothing left behind it', await p.evaluate(() => history.state));
    check(p.errors.length === 0, 'no error', p.errors);
    await p.context().close();
  }
  p = await open({ width: 1280, height: 800 });
  const side = await p.evaluate(() => ({ menu: document.getElementById('menu').getBoundingClientRect().width, page: document.getElementById('page').getBoundingClientRect().left, btn: getComputedStyle(document.getElementById('menuBtn')).display }));
  check(side.menu === 280 && side.page === 280 && side.btn === 'none' && await p.locator('#menu').isVisible(), 'on a wide screen the menu stands beside the page', side);
  await p.click('[data-go=debug]'); await p.waitForTimeout(900); check(await p.locator('#log').isVisible(), '... and works there', null);
  await shot(p, '14-wide');
} finally { await browser.close(); srv.close(); cli.stdin.end(); cli.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(fails ? `${fails} FAILED` : 'batray app page ok');
process.exit(fails ? 1 : 0);
