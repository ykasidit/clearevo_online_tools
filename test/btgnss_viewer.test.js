// Bluetooth GNSS live viewer - the viewer's pure logic (tests)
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
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as V from '../public/btgnss/viewer-logic.js';
import { pageLang, vt, WORDS } from '../public/btgnss/viewer-text-logic.js';
import { FRESH_MS } from '../public/batray/live-logic.js';

const A = 'aAaAaAaAaAaAaAaAaAaAa1', B = 'bBbBbBbBbBbBbBbBbBbBb2', K = 'AAECAwQFBgcICQoLDA0ODw', K2 = 'AAAAAAAAAAAAAAAAAAAAAA';
const link = (room, key) => `https://www.clearevo.com/btgnss/?view=${room}#k=${key}`;
const view = (lat = 13.75, lon = 100.5, live = true) => ({ view_v: 1, position_live: live, pos: { marker: [lat, lon] }, send: { state: 'sending' } });
const env = (v, name = 'Van') => ({ k: 'gnss', p: { id: 'gnss', name }, v, t: 1 });

test('add, refuse and remove phones', () => {
  const vs = V.viewerState();
  assert.deepEqual(V.addDevice(vs, link(A, K)), { ok: true, id: A });
  assert.equal(vs.selected, A);
  assert.deepEqual(V.addDevice(vs, `  ${link(B, K2)}\n`), { ok: true, id: B });
  assert.equal(vs.selected, A, 'adding does not steal the selection');
  assert.equal(V.addDevice(vs, link(A, K2)).why, 'already');
  for (const bad of ['', 'junk', 'https://www.clearevo.com/btgnss/', link(A, 'short'), `https://x/?view=${A}`, null]) assert.equal(V.addDevice(vs, bad).why, 'bad', String(bad));
  for (let i = 0; vs.devices.length < V.DEVICES_MAX; i++) V.addDevice(vs, link(String(i).padStart(22, 'x'), K));
  assert.equal(V.addDevice(vs, link('z'.repeat(22), K)).why, 'full');
  assert.equal(V.removeDevice(vs, A), true);
  assert.equal(vs.selected, B, 'the next phone is selected');
  assert.equal(V.removeDevice(vs, A), false);
  assert.equal(V.selectDevice(vs, 'nope'), B);
});

test('the page address carries every phone in its # part, never in the part a server sees', () => {
  const h = V.hrefFor('https://www.clearevo.com', [{ room: A, key: K }, { room: B, key: K2 }]);
  assert.equal(h, `https://www.clearevo.com/btgnss/?view=${A}#k=${K}&d=${B}.${K2}`);
  assert.deepEqual(V.devicesFromHref(h), [{ room: A, key: K }, { room: B, key: K2 }]);
  assert.deepEqual(V.devicesFromHref(`${link(A, K)}&d=${A}.${K2}~bad.key~${B}.${K}`), [{ room: A, key: K }, { room: B, key: K }], 'a duplicate and a bad entry are skipped');
  assert.deepEqual(V.devicesFromHref('not a link'), []);
  assert.equal(V.hrefFor('https://o', []), 'https://o/btgnss/');
  assert.deepEqual(V.devicesFromHref(`https://o/btgnss/#d=${B}.${K}`), [{ room: B, key: K }], 'only extra phones');
});

test('envelopes: the view state, the stop, the hello; a retained one carries its relay age', () => {
  const d = V.deviceState(A, K);
  assert.equal(V.takeEnvelope(d, env(view()), 100000, 5000), 'view');
  assert.equal(d.at, 95000);
  assert.equal(d.name, 'Van');
  assert.equal(V.takeEnvelope(d, { k: 'hello', p: { id: '*', name: '*' }, v: { channel: '  Field\n van  ' } }, 100000), 'hello');
  assert.equal(d.name, 'Field van');
  assert.equal(V.takeEnvelope(d, env(view(), 'x'.repeat(80)), 100000), 'view');
  assert.equal(d.name.length, V.NAME_MAX);
  assert.equal(V.takeEnvelope(d, env(view()), 100000, 50000), 'ignored', 'an older retained copy after a newer one');
  assert.equal(V.takeEnvelope(d, env(null), 101000), 'stopped');
  assert.equal(d.stopped, true);
  assert.equal(d.view, null);
  assert.equal(V.deviceStatus(d, 103000)[0], 'stopped');
  assert.equal(V.takeEnvelope(d, env(view()), 104000), 'view');
  assert.equal(d.stopped, false, 'a new share in the same room is live again');
  for (const bad of [null, 'x', {}, { k: 'data', p: { id: 'x' }, v: { soc: 80 } }, env({ view_v: 2 }), env('str'), env([1])])
    assert.equal(V.takeEnvelope(d, bad, 105000), 'ignored', JSON.stringify(bad));
});

test('freshness: live under FRESH_MS, then "last seen", in minutes and hours', () => {
  const d = V.deviceState(A, K);
  assert.deepEqual(V.deviceStatus(d, 0), ['waiting', null]);
  V.takeEnvelope(d, env(view()), 1000);
  assert.equal(V.deviceStatus(d, 1000 + FRESH_MS - 1)[0], 'live');
  assert.deepEqual(V.deviceStatus(d, 1000 + FRESH_MS), ['old', 15]);
  const words = (kind, s, ja = false) => vt(ja ? 'ja' : 'en', ...V.statusWords(kind, s));
  assert.equal(words('old', 15), 'Last seen 15 s ago');
  assert.equal(words('old', 600), 'Last seen 10 min ago');
  assert.equal(words('old', 7380), 'Last seen 2 h 3 min ago');
  assert.equal(words('old', 600, true), '最終受信: 10 分前');
  assert.equal(words('live', 0), 'Live');
  d.error = 'decrypt';
  assert.equal(V.deviceStatus(d, 2000)[0], 'nokey');
  assert.ok(words('nokey').includes('key'));
});

test('a shared DEMO replay is named DEMO on the card and the map', () => {
  const vs = V.viewerState();
  V.addDevice(vs, link(A, K));
  const d = vs.devices[0];
  V.takeEnvelope(d, env({ ...view(13.7, 100.5), x: { demo: 'sent' } }), 1000);
  assert.equal(V.phoneName(d), 'DEMO: Van');
  assert.equal(V.mapPoints(vs, 1000)[0].name, 'DEMO: Van');
  V.takeEnvelope(d, env({ ...view(13.7, 100.5), x: {} }), 1000);
  assert.equal(V.phoneName(d), 'Van');
});

test('map points from each phone\'s marker; bad or missing markers are none', () => {
  const vs = V.viewerState();
  V.addDevice(vs, link(A, K)); V.addDevice(vs, link(B, K));
  V.takeEnvelope(vs.devices[0], env(view(13.7, 100.5)), 1000);
  V.takeEnvelope(vs.devices[1], env(view(13.8, 100.6, false), 'Truck'), 1000);
  const pts = V.mapPoints(vs, 2000);
  assert.deepEqual(pts.map((p) => [p.name, p.live]), [['Van', true], ['Truck', false]]);
  assert.deepEqual(V.mapPoints(vs, 1000 + FRESH_MS).map((p) => p.live), [false, false], 'an old one is drawn as old');
  const b = V.boundsOf(pts);
  assert.ok(b[0][0] < 100.5 && b[1][0] > 100.6 && b[0][1] < 13.7 && b[1][1] > 13.8);
  assert.equal(V.boundsOf([]), null);
  for (const m of [null, [], [91, 0], [0, 181], ['1', '2'], [NaN, 0]]) {
    const d = V.deviceState(A, K); d.view = { view_v: 1, pos: { marker: m } }; d.at = 1;
    assert.equal(V.pointOf(d, 2), null, JSON.stringify(m));
  }
  assert.deepEqual(V.tabModel(vs, 2000).map((t) => [t.label, t.selected, t.kind]), [['Van', true, 'live'], ['Truck', false, 'live']]);
});

test('the socket base64: btoa / atob form only', async () => {
  assert.throws(() => V.unb64('a b'));
  assert.throws(() => V.unb64('abc'));
  assert.throws(() => V.unb64(5));
  assert.deepEqual(V.unb64(V.b64(new Uint8Array([0, 255, 7]))), new Uint8Array([0, 255, 7]));
});

test('what stands in the page: the app\'s screen, or a sentence that says why not', () => {
  const d = V.deviceState(A, K);
  assert.ok(V.panelOf(null, 0).startsWith('No phone yet'));
  assert.ok(V.panelOf(d, 0).startsWith('Nothing has arrived'));
  V.takeEnvelope(d, env({ ...view(), x: { link: 'connected' } }), 1000);
  assert.equal(V.panelOf(d, 1000), 'screen');
  assert.equal(V.panelOf(d, 900000), 'screen', 'the last state stays, as last known');
  V.takeEnvelope(d, env({ ...view(), x: { link: 'idle' } }), 2000);
  assert.ok(V.panelOf(d, 2000).includes('not connected to a receiver'));
  V.takeEnvelope(d, env(null), 3000);
  assert.ok(V.panelOf(d, 3000).startsWith('The phone stopped'));
  d.error = 'decrypt';
  assert.ok(V.panelOf(d, 3000).startsWith('The key'));
});

test('a state nothing followed is not shown as this moment\'s and says nothing is being sent', () => {
  const d = V.deviceState(A, K);
  const v = { ...view(), mock_line: { kind: 'sent', ago_s: 0.2 }, sats: { list: [1], stale: false }, params: { lat: 1 }, send: { state: 'sending', live: true, values_live: true, fix_word_live: true } };
  V.takeEnvelope(d, env(v), 1000);
  assert.equal(V.shownView(d, 2000), v, 'fresh: as sent');
  const o = V.shownView(d, 1000 + FRESH_MS);
  assert.deepEqual([o.send.state, o.send.live, o.send.values_live, o.send.fix_word_live, o.position_live, o.sats.stale, o.mock_line.kind], ['waiting', false, false, false, false, true, 'none']);
  assert.deepEqual([o.params.lat, o.pos], [1, v.pos], 'the last values stay on the screen');
  assert.equal(v.send.state, 'sending', 'the state itself is not changed');
});

test('the path so far: kept for the screen, gone when the share stops', () => {
  const d = V.deviceState(A, K);
  const rows = [[1, 2, 3, true]];
  assert.equal(V.takeEnvelope(d, { k: 'track', p: { id: 'gnss', name: 'Van' }, v: rows }, 1000), 'track');
  assert.deepEqual(d.track, rows);
  assert.equal(V.deviceStatus(d, 1000)[0], 'waiting', 'a path alone is no view state');
  assert.equal(V.takeEnvelope(d, { k: 'track', v: 'x' }, 1000), 'ignored');
  V.takeEnvelope(d, env(null), 2000);
  assert.equal(d.track, null);
});

test('when a state was true: clocks that differ, a clock that is set, a burst after a freeze', () => {
  const d = V.deviceState(A, K);
  const at = (t, now, ago = null) => V.sentAt(d, t, now, ago);
  assert.equal(at(500000, 1000000, 4000), 996000, 'the relay\'s age for a kept one');
  assert.equal(at(505000, 1001000), 1001000, 'the phone\'s clock is another');
  assert.equal(at(506000, 1002100), 1002000, 'the network\'s jitter');
  assert.equal(at(507000, 1040000), 1003000, 'queued for 37 s');
  assert.equal(at(508000, 1040005), 1004000);
  assert.equal(at(544000, 1040010), 1040000, 'the newest one of the queue');
  assert.equal(at(545000, 1041000), 1041000);
  assert.equal(at(145000, 1042000), 1042000, 'the phone\'s clock set back');
  assert.equal(at(146000, 1043000), 1043000);
  assert.equal(at(3746000, 1044000), 1044000, 'set forward');
  assert.equal(at(3747000, 1045000), 1045000);
  assert.equal(at(NaN, 1046000), 1046000);
  // the phone's clock set back by less than a silence: late for two minutes, then taken as it is
  assert.equal(at(3787000, 1145000), 1085000);
  for (let i = 1; i <= 120; i++) assert.equal(at(3787000 + i * 1000, 1145000 + i * 1000), 1085000 + i * 1000);
  assert.equal(at(3908000, 1266000), 1266000);
});

test('the map of all phones is there only with more than one', () => {
  const vs = V.viewerState();
  V.addDevice(vs, link(A, K));
  assert.equal(V.selectDevice(vs, V.ALL), A);
  V.addDevice(vs, link(B, K));
  assert.equal(V.selectDevice(vs, V.ALL), V.ALL);
  V.removeDevice(vs, B);
  assert.equal(vs.selected, A);
});

test('every word of the page has its Japanese', () => {
  const src = fs.readFileSync(new URL('../public/btgnss/app.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../public/btgnss/viewer-logic.js', import.meta.url), 'utf8');
  for (const m of src.matchAll(/\bT\('((?:[^'\\]|\\.)+)'/g)) assert.ok(WORDS.includes(m[1].replaceAll("\\'", "'")), m[1]);
  for (const w of WORDS) assert.ok(src.includes(w.replaceAll("'", "\\'")), `not used: ${w}`);
  assert.equal(vt('ja', 'Phone {n}', { n: 2 }), 'スマートフォン 2');
  assert.equal(vt('en', 'no such words'), 'no such words');
});

test('the viewer\'s copy of the app\'s screen is the app\'s page, file by file (when the app is checked out beside this repo)', (t) => {
  const app = process.env.BTGNSS_PANELS || new URL('../../bluetooth_gnss/panels/', import.meta.url).pathname;
  if (!fs.existsSync(`${app}/viewer-bridge.js`)) { t.skip(`no app checkout with the viewer's bridge at ${app}`); return; }
  const mine = new URL('../public/btgnss/app/', import.meta.url).pathname;
  const list = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(d, path.join(e.parentPath, e.name)))
    .filter((f) => !/^(node_modules|test)\/|^(package.*\.json|tsconfig\.json|eslint\.config\..*)$/.test(f)).sort();
  assert.deepEqual(list(mine), list(app), 'run tool/sync_btgnss_app.sh');
  for (const f of list(mine)) assert.ok(fs.readFileSync(path.join(mine, f)).equals(fs.readFileSync(path.join(app, f))), `${f} differs from the app's: run tool/sync_btgnss_app.sh`);
});

// ---- opening a link (owner, 2026-12-24: one calm state, then the screen, once) ----
const st = (o = {}) => ({ k: 'gnss', p: { name: 'Van' }, t: 1000, v: { view_v: 1, x: { link: 'connected', source: 'bt', name: 'GLO 2', ...o } } });

test('Opening until the room had its time to answer; a state, a stop or a wrong key ends it at once', () => {
  const d = V.deviceState('r', 'k');
  assert.equal(V.isOpening(d, 1e6), true, 'the socket is not open: nothing is known, however long');
  d.openAt = 1000;
  assert.equal(V.isOpening(d, 1000 + V.EMPTY_MS - 1), true);
  assert.equal(V.isOpening(d, 1000 + V.EMPTY_MS), false, 'the socket was open for some seconds: nothing has arrived is true');
  assert.equal(V.isOpening(d, -1e6), false, 'a clock set back does not hold it');
  V.takeEnvelope(d, { k: 'hello', v: { channel: 'Van' } }, 1500);
  assert.equal(V.isOpening(d, 1500), true, 'a name is not a state');
  const e = V.deviceState('r', 'k'); e.openAt = 1000; e.error = 'decrypt';
  assert.equal(V.isOpening(e, 1001), false);
  V.takeEnvelope(d, st(), 1600);
  assert.equal(V.isOpening(d, 1600), false);
  V.takeEnvelope(d, { k: 'gnss', t: 1700, v: null }, 1700);
  assert.equal(V.isOpening(d, 1700), false);
});

test('one frame per session: what was not known yet is no change, another receiver, source, replay or phone is', () => {
  const id = (...a) => JSON.stringify(a);
  assert.equal(V.sameScreen(null, id('a', 'bt', 'X', null)), true);
  assert.equal(V.sameScreen(id('a', null, null, null), id('a', 'bt', 'X', null)), true);
  assert.equal(V.sameScreen(id('a', 'bt', '', null), id('a', 'bt', 'X', null)), true);
  assert.equal(V.sameScreen(id('a', '', '', null), id('a', 'demo', 'X', 'sent')), true);
  for (const b of [id('b', 'bt', 'X', null), id('a', 'usb', 'X', null), id('a', 'bt', 'Y', null), id('a', 'bt', 'X', 'sent'), id('a', 'bt', '', null)])
    assert.equal(V.sameScreen(id('a', 'bt', 'X', null), b), false, b);
});

test('the frame, step by step: there with the page, kept, new behind the old, gone under a note', () => {
  const d = V.deviceState('a', 'k'), f = { whose: null, drawn: false, at: 0 };
  assert.equal(V.frameStep(f, null, 0), 'off');
  assert.equal(V.frameStep(f, d, 0), 'keep', 'opening: the page is being loaded');
  assert.equal(V.frameStep(null, d, 0), 'new');
  d.openAt = 0;
  assert.equal(V.frameStep(f, d, V.EMPTY_MS), 'off', 'nothing has arrived');
  V.takeEnvelope(d, st(), 5000);
  assert.equal(V.frameStep(f, d, 9e6), 'keep', 'the first state after hours: the page is there');
  f.whose = V.screenId(d); f.at = 5000;
  assert.equal(V.frameStep(f, d, 5000 + V.DRAW_MS - 1), 'keep');
  assert.equal(V.frameStep(f, d, 5000 + V.DRAW_MS), 'new', 'it never drew: once more');
  f.drawn = true;
  assert.equal(V.frameStep(f, d, 9e6), 'keep');
  V.takeEnvelope(d, { ...st({ name: 'Flex' }), t: 2000 }, 6000);
  assert.equal(V.frameStep(f, d, 6000), 'new');
  assert.equal(V.staysBehind(f, d), true);
  assert.equal(V.staysBehind({ ...f, drawn: false }, d), false);
  assert.equal(V.staysBehind(null, d), false);
  const b = V.deviceState('b', 'k');
  assert.equal(V.frameStep(f, b, 6000), 'new', 'another phone, not known yet');
  assert.equal(V.staysBehind(f, b), false, 'never one phone\'s screen under another\'s name');
  V.takeEnvelope(d, { ...st({ link: 'idle' }), t: 3000 }, 7000);
  assert.equal(V.frameStep(f, d, 7000), 'off');
});

test('the page asks for its modules at once, has the words of its first drawing, and loads no map library', () => {
  const dir = new URL('../public/btgnss/', import.meta.url), html = fs.readFileSync(new URL('index.html', dir), 'utf8');
  const seen = new Set(['app.js']), todo = ['app.js'];
  while (todo.length) {
    const f = todo.shift();
    for (const m of fs.readFileSync(new URL(f, dir), 'utf8').matchAll(/^import\b[^;'"]*['"](\.[^'"]+)['"]/gm)) {
      const to = new URL(m[1], new URL(f, dir)).pathname.slice(dir.pathname.length);
      if (!seen.has(to)) { seen.add(to); todo.push(to); }
    }
  }
  assert.deepEqual(new Set([...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1])), seen);
  assert.doesNotMatch(html, /maplibre/);
  const words = [...html.matchAll(/data-ja="([^"]+)" data-cn="([^"]+)" data-hant="([^"]+)">([^<]+)</g)];
  assert.equal(words.length, 2);
  for (const [, ja, cn, hant, en] of words) assert.deepEqual(['ja', 'zh-CN', 'zh-TW', 'zh-HK'].map((l) => vt(l, en)), [ja, cn, hant, hant]);
  assert.match(html, /<iframe id="screen" class="wait" inert src="app\/\?n=1">/);
});

test('live data: the phone is asked while someone looks, with the newest lines first', () => {
  const vs = V.viewerState();
  assert.equal(V.addDevice(vs, link(A, K)).ok, true);
  const dev = vs.devices[0];
  assert.equal(V.liveAsk(dev, 1000), 'live0', 'just opened');
  assert.equal(V.liveAsk(dev, 2000), null);
  let asked = 0;
  for (let t = 3000; t <= 61000; t += 1000) if (V.liveAsk(dev, t)) asked++;
  assert.ok(asked === 3, `one word every 20 s, the phone holds 30 s: ${asked}`);
  assert.equal(V.liveAsk(dev, 90000), 'live0', 'closed for a while: from the newest lines again');
  dev.live.askedAt = null; // a new socket
  assert.equal(V.liveAsk(dev, 91000), 'live0');
  assert.equal(V.takeEnvelope(dev, { k: 'live', v: { v: 1, rows: [] } }, 1000, null), 'live');
  for (const v of [undefined, null, 5, {}, { rows: 'x' }]) assert.equal(V.takeEnvelope(dev, { k: 'live', v }, 1000, null), 'ignored');
  assert.equal(dev.view, null, 'lines are not a state');
});

test('the page speaks Chinese: every word in all three, placeholders kept, the script before the region', () => {
  const ph = (x) => (x.match(/\{\w+\}/g) || []).sort().join();
  for (const l of ['zh-CN', 'zh-TW', 'zh-HK'])
    for (const w of WORDS) {
      assert.ok(/[\u4e00-\u9fff]/.test(vt(l, w)), `${l}: ${w}`);
      assert.equal(ph(vt(l, w)), ph(w), `${l}: ${w}`);
    }
  const want = { 'zh-CN': 'zh-CN', zh: 'zh-CN', 'zh-SG': 'zh-CN', 'zh-Hans-HK': 'zh-CN', 'yue-Hans-CN': 'zh-CN', 'zh-TW': 'zh-TW', 'zh-Hant': 'zh-TW', 'zh-Hant-TW': 'zh-TW',
    'zh-HK': 'zh-HK', 'zh-Hant-MO': 'zh-HK', 'zh_Hant_HK': 'zh-HK', yue: 'zh-HK', 'yue-Hant-HK': 'zh-HK', ja: 'ja', 'ja-JP': 'ja', en: 'en', de: 'en', '': 'en', zha: 'en' };
  for (const [t, l] of Object.entries(want)) assert.equal(pageLang(t), l, t);
});
