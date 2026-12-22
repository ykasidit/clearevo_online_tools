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
import * as V from '../public/btgnss/viewer-logic.js';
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
  assert.equal(V.statusText('old', 15), 'Last seen 15 s ago');
  assert.equal(V.statusText('old', 600), 'Last seen 10 min ago');
  assert.equal(V.statusText('old', 7380), 'Last seen 2 h 3 min ago');
  assert.equal(V.statusText('live', 0), 'Live');
  d.error = 'decrypt';
  assert.equal(V.deviceStatus(d, 2000)[0], 'nokey');
  assert.ok(V.statusText('nokey').includes('key'));
});

test('a shared DEMO replay is named DEMO on the card and the map', () => {
  const vs = V.viewerState();
  V.addDevice(vs, link(A, K));
  const d = vs.devices[0];
  V.takeEnvelope(d, env({ ...view(13.7, 100.5), demo: true }), 1000);
  assert.equal(V.phoneName(d), 'DEMO: Van');
  assert.equal(V.mapPoints(vs, 1000)[0].name, 'DEMO: Van');
  V.takeEnvelope(d, env({ ...view(13.7, 100.5), demo: 'yes' }), 1000);
  assert.equal(V.phoneName(d), 'Van', 'only the app\'s own mark counts');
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

test('the viewer copies of the app\'s modules are the app\'s files (when the app is checked out beside this repo)', (t) => {
  const app = process.env.BTGNSS_PANELS || new URL('../../bluetooth_gnss/panels/', import.meta.url).pathname;
  if (!fs.existsSync(app)) { t.skip(`no app checkout at ${app}`); return; }
  for (const f of ['view-text.js', 'sky-logic.js']) {
    const mine = fs.readFileSync(new URL(`../public/btgnss/${f}`, import.meta.url), 'utf8');
    const cut = mine.indexOf('\n', mine.indexOf('(everything below this header)')) + 1;
    assert.ok(cut > 0, `${f}: the copy header`);
    assert.equal(mine.slice(cut), fs.readFileSync(`${app}/${f}`, 'utf8'), `${f} differs from the app's: copy the app's file here again`);
  }
});
