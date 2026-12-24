// Bluetooth GNSS live viewer - opening a link: what a person sees, frame by frame (browser test, Playwright)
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
// One calm "Opening ...", then the whole screen, once (owner, 2026-12-24: "a lot of jittering and swapping states").
// Every drawn frame is looked at: the strip, the note, the placeholder, and what of the app's screen is visible.
// node test/browser/btgnss_open.mjs [--pub=dist]             the checks (dist: the built page)
// node test/browser/btgnss_open.mjs --measure [--rtt=150 --kbit=1600 --cpu=4]   the timeline only, over HTTP/2 as on the site
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { A, B, KEY, sleep, start, until, view, inner } from './review_share1_harness.mjs';

const arg = (k) => { const m = process.argv.find((a) => a.startsWith(`--${k}=`)); return m ? m.slice(k.length + 3) : null; };
const pub = arg('pub') ? path.resolve(arg('pub')) : undefined;
let bad = 0;
const fail = (m) => { bad++; console.log(`FAIL ${m}`); };
const LIGHT = { app_theme: 'light', len_unit: 'metric' };
const X = view(0, 0).x;

/** Runs in every document: the page notes each change of what is visible, with its time. */
function watch() {
  const shifts = []; window.__shifts = shifts;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) shifts.push({ t: performance.timeOrigin + e.startTime, v: e.value, what: e.sources.map((s) => (s.node && (s.node.id || s.node.nodeName)) || '?').join(',') }); }).observe({ type: 'layout-shift', buffered: true });
  if (window.parent !== window) return;
  const seen = []; window.__seen = seen;
  const vis = (e) => { if (!e || e.getClientRects().length === 0) return false; const c = getComputedStyle(e); return c.visibility !== 'hidden' && Number(c.opacity) > 0.02; };
  const say = (id) => { const e = document.getElementById(id); return vis(e) ? e.textContent.trim() : ''; };
  const steady = (s) => s.replace(/\d+/g, 'N');                 // ages count on: the same state
  const look = () => {
    window.requestAnimationFrame(look);
    if (!document.body) return;
    const f = [...document.querySelectorAll('iframe')].find((e) => e.getClientRects().length && !e.classList.contains('wait'));   // from the first frame of its fade on
    let cards = null;
    if (f) {
      let d = null; try { d = f.contentDocument; } catch { /* a frame being loaded */ }
      const bodies = d && d.body ? [...d.querySelectorAll('header, #loading, #page-main > *, #status, #glance, #page > *')].filter((e) => vis(e) && e.getClientRects()[0].height > 0 && e.textContent.trim() !== '') : [];
      cards = bodies.map((e) => e.id || e.nodeName.toLowerCase()).filter((x) => x !== 'page-main').join(' ') || 'EMPTY';
    }
    const s = { strip: steady(`${say('pname')} | ${say('pstatus')}`), note: steady(say('panel')), opening: f ? '' : say('opening'), frame: cards, theme: document.documentElement.dataset.theme || 'navy' };
    const key = JSON.stringify(s);
    if (seen.length && seen[seen.length - 1].key === key) return;
    seen.push({ key, t: Math.round(performance.now()), ...s });
  };
  window.requestAnimationFrame(look);
}
const seenOf = (p) => p.evaluate(() => window.__seen.map(({ key, ...r }) => r));
const lines = (list) => list.map((s) => `    ${String(s.t).padStart(6)} ms  [${s.strip}] ${s.theme}  ${s.note ? `note "${s.note.slice(0, 60)}"` : ''}${s.opening ? `opening "${s.opening}"` : ''}${s.frame !== null ? `  SCREEN: ${s.frame}` : ''}`).join('\n');
const whole = (s) => s.frame !== null && /\bstatus\b/.test(s.frame) && /\bposition\b/.test(s.frame) && !/loading/.test(s.frame);
const appLoads = (H) => H.asked.filter((q) => /\/btgnss\/app\/(\?|index|$)/.test(q.url)).length;
async function open(H, o = {}) {
  const p = await H.ctx.newPage();
  p.errors = []; p.on('pageerror', (e) => p.errors.push(String(e && e.stack || e)));
  await p.addInitScript(watch);
  if (o.reduced) await p.emulateMedia({ reducedMotion: 'reduce' });
  if (o.cpu) { const c = await H.ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: o.cpu }); }
  await p.goto(`${H.base}/btgnss/?view=${o.room || A}#k=${KEY}${o.rest ? `&d=${o.rest}.${KEY}` : ''}`, { waitUntil: 'commit' });
  return p;
}
const shown = (p, ms = 30000) => until(async () => (await seenOf(p)).some(whole), ms);

async function measure() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'btgnss_open_'));
  try {
    const key = `${dir}/k.pem`, cert = `${dir}/c.pem`;
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
    const c = fs.readFileSync(cert);
    const spki = crypto.createHash('sha256').update(new crypto.X509Certificate(c).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
    const line = arg('kbit') ? { rtt: Number(arg('rtt') || 150), kbit: Number(arg('kbit')) } : null, cpu = Number(arg('cpu') || 0);
    const H = await start({ pub, line, cache: true, tls: { key: fs.readFileSync(key), cert: c, spki } });
    let on = true;
    const phone = (async () => { for (let i = 0; on; i++) { await H.publish(A, 'gnss', view(18.79 + i * 1e-5, 98.98, { x: { ...X, look: LIGHT } })); await sleep(1000); } })();
    try {
      await sleep(300);
      for (const run of ['first visit', 'second visit (cached)']) {
        const n0 = H.asked.length, p = await open(H, { cpu });
        if (!(await shown(p, 60000))) fail('the screen never came');
        await sleep(2500);
        const s = await seenOf(p), t = s.find(whole);
        console.log(`${run}${line ? `, ${line.kbit} kbit/s ${line.rtt} ms` : ''}${cpu ? `, CPU ${cpu}x` : ''}: the whole screen at ${t && t.t} ms, ${s.length} visible states, ${H.asked.length - n0} requests, frame loads so far ${appLoads(H)}\n${lines(s)}`);
        await p.close();
      }
    } finally { on = false; await phone; await H.end(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** From the first frame on: Opening (the name may come), then the whole screen, and it stays. */
function calm(what, s, { theme = null } = {}) {
  const i = s.findIndex((x) => x.frame !== null);
  if (i < 0) { fail(`${what}: no screen\n${lines(s)}`); return; }
  const wrong = [];
  for (const x of s.slice(0, i)) if (x.note || !/^Opening/.test(x.opening) || / \| \S/.test(x.strip)) wrong.push('something else than Opening before the screen');
  if (new Set(s.slice(0, i).map((x) => x.strip)).size > 2) wrong.push('the strip changed more than once');
  for (const x of s.slice(i)) if (!whole(x)) wrong.push('the screen is shown while it is not whole, or goes again');
  if (s.some((x) => x.frame && /offline/.test(x.frame))) wrong.push('Offline maps showed');
  if (theme && s.slice(i).some((x) => x.theme !== theme)) wrong.push('the wrong look around the screen');
  if (new Set(s.slice(0, i).map((x) => x.theme)).size > 1) wrong.push('the look changed while opening');
  if (wrong.length) fail(`${what}: ${[...new Set(wrong)].join('; ')}\n${lines(s)}`);
}

async function checks() {
  const H = await start({ pub });
  const V = (o = {}) => view(18.79, 98.98, { ...o, x: { ...X, look: LIGHT, ...(o.x || {}) } });
  try {
    {
      await H.publish(A, 'gnss', V());                            // retained: due as soon as the socket opens
      const n = appLoads(H), p = await open(H);
      if (!(await shown(p))) fail('the screen never came');
      for (let i = 1; i < 4; i++) { await H.publish(A, 'gnss', V({ params: { ...V().params, lat: 18.79 + i * 1e-5 } })); await sleep(700); }
      const s = await seenOf(p);
      calm('a sharing phone', s, { theme: 'light' });
      if (appLoads(H) - n !== 1) fail(`one session is one load of the app's screen: ${appLoads(H) - n}`);
      const at = await p.evaluate((t) => performance.timeOrigin + t, (s.find((x) => x.frame !== null) || { t: 0 }).t);
      for (const [who, f] of [['page', p.mainFrame()], ['screen', inner(p)]]) {
        const late = (await f.evaluate(() => window.__shifts)).filter((x) => x.t > at);
        const sum = late.reduce((a, x) => a + x.v, 0);
        if (sum > 0.02) fail(`the ${who} moves after it is shown: ${sum.toFixed(3)} ${JSON.stringify(late)}`);
      }
      const frames = H.asked.filter((q) => /^\/btgnss\//.test(q.url)).map((q) => q.url);
      if (frames.findIndex((u) => /strings-ja/.test(u)) >= 0) fail('an English reader loads the Japanese words');
      const first = frames.findIndex((u) => /maplibre-gl\.js/.test(u));
      if (first >= 0 && first < frames.findIndex((u) => /main-connect\.js/.test(u))) fail('the map library comes before the screen');
      if (!(await until(() => inner(p).evaluate(() => !!document.querySelector('#map canvas')), 15000))) fail('the map card has its map in the end');
      if (p.errors.length) fail(`page errors: ${p.errors.join('\n')}`);

      // the receiver's name known a moment later is the same session; another receiver is another, behind the first
      await p.close();
      const m = appLoads(H);
      await H.publish(A, 'gnss', V({ x: { name: '' } }));
      const q = await open(H);
      await shown(q);
      await H.publish(A, 'gnss', V({ x: { name: 'Garmin GLO 2' } }));
      if (!(await until(() => inner(q).evaluate(() => /Garmin GLO 2/.test(document.body.textContent)), 6000))) fail('the name that came later is on the screen');
      await sleep(500);
      if (appLoads(H) - m !== 1) fail(`a name known later loads the screen again: ${appLoads(H) - m}`);
      calm('a name known later', await seenOf(q));
      const k = (await seenOf(q)).length;
      await H.publish(A, 'gnss', V({ x: { name: 'Bad Elf Flex' } }));
      if (!(await until(() => inner(q).evaluate(() => /Bad Elf Flex/.test(document.body.textContent)), 8000))) fail('another receiver is on the screen');
      await sleep(800);
      const after = (await seenOf(q)).slice(k);
      if (after.some((x) => !whole(x))) fail(`a new session blanks the old screen:\n${lines(after)}`);
      if (appLoads(H) - m !== 2) fail(`another receiver is one new screen: ${appLoads(H) - m}`);
      if (await q.evaluate(() => document.querySelectorAll('iframe').length) !== 1) fail('the old screen is gone');
      await q.close();
    }
    {                                                            // an old retained state is shown as old
      await H.publish(A, 'gnss', V());
      H.kept.get(A).at -= 100000;
      const p = await open(H, { reduced: true });
      await shown(p);
      const s = await seenOf(p);
      calm('an old state, reduced motion', s);
      if (s.some((x) => /Live/.test(x.strip)) || !/Last seen/.test(s[s.length - 1].strip) || !(await p.evaluate(() => document.getElementById('screen').classList.contains('old')))) fail(`an old state is shown as old\n${lines(s)}`);
      if (await p.evaluate(() => parseFloat(getComputedStyle(document.getElementById('screen')).transitionDuration)) > 0) fail('no fade with reduced motion');
      await p.close();
    }
    {                                                            // stopped, or without a receiver: straight to the note
      await H.publish(A, 'gnss', null);
      const p = await open(H);
      await until(async () => (await seenOf(p)).some((x) => x.note), 6000);
      await sleep(4000);
      const s = await seenOf(p), i = s.findIndex((x) => x.note);
      if (i < 0 || s.slice(0, i).some((x) => !/^Opening/.test(x.opening)) || s.slice(i).some((x) => !/^The phone stopped/.test(x.note) || x.frame !== null || x.opening)) fail(`a stopped phone: Opening, then its note\n${lines(s)}`);
      await H.publish(A, 'gnss', V());                            // it starts again: Opening, the screen
      if (!(await shown(p, 10000))) fail('a phone that starts again shows its screen');
      calm('a phone that starts again', (await seenOf(p)).slice(s.length));
      await p.close();
    }
    {                                                            // a room nothing was ever sent to
      const p = await open(H, { room: B });
      await until(async () => (await seenOf(p)).some((x) => x.note), 9000);
      const s = await seenOf(p), i = s.findIndex((x) => x.note);
      if (i < 0 || !/^Nothing has arrived/.test(s[i].note) || s[i].t < 2500) fail(`nothing came: said only after some seconds\n${lines(s)}`);
      if (s.slice(0, i).some((x) => !/^Opening/.test(x.opening) || / \| \S/.test(x.strip))) fail(`nothing came: Opening until then\n${lines(s)}`);
      await p.close();
    }
  } finally { await H.end(); }
  const J = await start({ pub, locale: 'ja-JP' });
  try {
    await J.publish(A, 'gnss', V());
    const p = await open(J);
    if (!(await until(async () => (await seenOf(p)).some((x) => x.frame !== null)))) fail('JA: the screen never came');
    await sleep(300);
    const s = await seenOf(p);
    if (!s[0] || !/開いています/.test(s.map((x) => x.opening).join(' '))) fail(`JA: the placeholder's words\n${lines(s)}`);
    if (!(await inner(p).evaluate(() => /位置情報を送信中/.test(document.body.textContent) || /[぀-ヿ]{3}/.test(document.getElementById('status').textContent)))) fail('JA: the screen in Japanese');
    await p.close();
  } finally { await J.end(); }
}

await (process.argv.includes('--measure') ? measure() : checks());
if (bad) { console.log(`btgnss_open: ${bad} failed`); process.exit(1); }
if (!process.argv.includes('--measure')) console.log('btgnss_open: a calm opening, one whole screen, once');
process.exit(0);
