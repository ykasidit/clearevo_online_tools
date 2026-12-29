// BatRay by ClearEvo.com - tests (batray_native.test.js): the app's state in the page's own terms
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
import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../public/batray/native-logic.js';
import { connButton, connCard } from '../public/batray/conn-logic.js';
import { I18N } from '../public/batray/i18n.js';
import { checklistSummary } from '../public/batray/setup-logic.js';

test('a battery the service watches reads as the page\'s own connection', () => {
  const c = (p) => N.connOf(p).phase, card = (p) => connCard({ ...N.connOf(p), hasDevice: true }, { gattConnected: p.phase === 'reading', hasData: true });
  assert.equal(c({ phase: 'reading' }), 'connected');
  assert.deepEqual(N.connOf({ phase: 'waiting', next_s: 38 }), { phase: 'countdown', attempt: 0, count: 38 });
  assert.equal(N.connOf({ phase: 'waiting', next_s: 0 }).phase, 'countdown', 'the last second is still a countdown');
  assert.equal(c({ phase: 'waiting', next_s: null }), 'idle', 'it does not reconnect by itself');
  assert.equal(c({ phase: 'stopped' }), 'idle'); assert.equal(c({ phase: 'anything new' }), 'idle');
  assert.equal(N.connOf({ phase: 'connecting' }).attempt, 1);
  assert.equal(card({ phase: 'waiting', next_s: 5 }).reNow, true); assert.equal(connButton(N.connOf({ phase: 'stopped' }), false).label, 'connect');
});
test('taps: Connect takes a battery that was left alone, starts a stopped watch, and tries at once; Cancel leaves it alone', () => {
  assert.deepEqual(N.connCalls('connect', 'a', { off: true }, false), [['pack_on', { id: 'a', on: true }], ['watch', {}], ['now', { id: 'a' }]]);
  assert.deepEqual(N.connCalls('now', 'a', { off: false }, true), [['now', { id: 'a' }]]);
  assert.deepEqual(N.connCalls('cancel', 'a', { off: false }, true), [['pack_on', { id: 'a', on: false }]]);
  assert.deepEqual(N.connCalls('adapter', 'a', undefined, true), []);
});
test('the store\'s answers: a result, an error, a damaged day', () => {
  assert.deepEqual(N.storeAnswer({ ok: { rows: [] } }), { rows: [] }); assert.equal(N.storeAnswer({ ok: null }), null);
  assert.throws(() => N.storeAnswer({ error: 'x' }), /x/); assert.throws(() => N.storeAnswer(null), /no answer/); assert.throws(() => N.storeAnswer({}), /no answer/);
  assert.throws(() => N.storeAnswer({ error: 'malformed', corrupt: '2026-12-29' }), (e) => e.name === 'CorruptError' && e.day === '2026-12-29');
});
test('settings go to the app and come back the same', () => {
  const m = new Map(Object.entries(N.pageKeys({ alerts: { rules: { socLow: { value: 44 } } }, cut: { mode: 'v', pct: 12, v: 50.4 } })));
  const calls = Object.fromEntries(N.settingsCalls((k) => (m.has(k) ? m.get(k) : null)));
  assert.deepEqual(calls.cut, { v: { mode: 'v', pct: 12, v: 50.4 } }); assert.equal(calls.alerts.v.rules.socLow.value, 44);
  assert.deepEqual(Object.fromEntries(N.settingsCalls(() => null)), { alerts: { v: { channels: { chrome: true } } }, cut: { v: { mode: 'pct', pct: 10, v: null } } }, 'nothing kept: the defaults');
  assert.deepEqual(Object.fromEntries(N.settingsCalls((k) => (k === 'batray_alerts' ? '{broken' : null))).alerts, { v: { channels: { chrome: true } } });
});
test('every row of the app\'s checklist has its words and its page in both languages', () => {
  const ids = [...Object.keys(N.FIX), 'app_start'];
  for (const l of Object.values(I18N)) for (const id of ids) assert.ok(l.setupItem[id] && l.setupHow[id], id);
  const rows = N.setupOf([{ id: 'app_near', state: 'ok' }, { id: 'app_lock', state: 'missing' }]);
  assert.deepEqual(rows.map((r) => r.fix), [false, true]); assert.equal(checklistSummary(rows).missing.length, 1); assert.deepEqual(N.setupOf(undefined), []);
});
test('a maker with a switch of its own gets a row the person confirms', () => {
  const list = [{ id: 'app_near', state: 'ok' }], row = (done) => N.setupOf(list, N.makerOf('iQOO'), done).at(-1);
  assert.deepEqual(row([]), { id: 'app_maker', state: 'todo', manual: true, fix: false, maker: 'vivo' }); assert.equal(row(['app_maker']).state, 'done');
  assert.equal(N.makerOf('google'), null); assert.equal(N.makerOf('constructor'), null); assert.equal(N.setupOf(list, null).length, 1);
  for (const b of ['vivo', 'Redmi', 'OPPO', 'realme', 'OnePlus', 'HONOR', 'samsung']) for (const l of Object.values(I18N)) assert.ok(l.app.maker[N.makerOf(b)], b);
});
test('the app\'s words: same keys in both languages, and none that talks of a tab', () => {
  const kind = (v) => (typeof v === 'object' ? Object.keys(v).sort().join() : typeof v === 'function' ? `f${v.length}` : 's');
  for (const [k, v] of Object.entries(I18N.en.app)) {
    assert.equal(kind(I18N.th.app[k]), kind(v), k);
    if (k in I18N.en && typeof v !== 'object') assert.equal(typeof I18N.en[k], typeof v, `${k} stands for the same kind of text`);
    assert.ok(!/this tab|this browser|chooser/i.test(typeof v === 'function' ? v.toString() : JSON.stringify(v)), k);
  }
  assert.deepEqual(Object.keys(I18N.th.app).sort(), Object.keys(I18N.en.app).sort());
});
test('the search: what has an address, its signal as a word', () => {
  assert.deepEqual(N.foundRows([{ name: 'JK', addr: 'AA:BB:CC:DD:EE:01', rssi: -61, jk: true }, { rssi: 1 }, null]), [{ id: 'AA:BB:CC:DD:EE:01', name: 'JK', jk: true, signal: 'strong', last: 'EE:01' }]);
  assert.deepEqual([-65, -66, -80, -81].map(N.signalWord), ['strong', 'fair', 'fair', 'weak']); assert.deepEqual(N.foundRows(null), []);
});
test('the share as the page shows it', () => {
  assert.deepEqual(N.shareOf({ state: 'live', viewers: 3 }).viewers, 3); assert.equal(N.shareOf({ state: 'retry', viewers: 3, why: 'no internet' }).error, 'no internet');
  assert.equal(N.shareOf(undefined).live, false); assert.equal(N.shareOf({ state: 'connecting' }).error, null);
});
test('the TVs the app found, whatever it says', () => {
  assert.deepEqual(N.castOf(null), { list: [], ready: false, why: '', dev: '', player: '', idle: '', t: 0, n: 0 });
  assert.deepEqual(N.castOf({ list: [{ id: 'a', name: 'Hall' }, { id: 'b' }, { name: 'x' }, null], ready: 1, why: 3, dev: 'Hall', player: 'PLAYING', idle: '', t: 4, n: 2 }), { list: [{ id: 'a', name: 'Hall' }, { id: 'b', name: 'TV' }], ready: true, why: '', dev: 'Hall', player: 'PLAYING', idle: '', t: 4, n: 2 });
  assert.deepEqual(N.castOf({ list: 'x', t: 'y', n: 1.5 }).list, []);
});
