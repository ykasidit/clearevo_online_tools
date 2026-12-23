// Bluetooth GNSS live viewer - review_share2: the viewer's pure logic (tests that show a defect)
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
import * as V from '../public/btgnss/viewer-logic.js';
import { FRESH_MS } from '../public/batray/live-logic.js';

const ROOM = 'aAaAaAaAaAaAaAaAaAaAa1', KEY = 'AAECAwQFBgcICQoLDA0ODw';
const env = (t, lat) => ({ k: 'gnss', p: { id: 'gnss', name: 'Van' }, t, v: { view_v: 1, position_live: true, pos: { marker: [lat, 100] }, params: { lat, lon: 100 }, send: { state: 'sending' }, track: { n: 0, last: null }, x: { link: 'connected' } } });

test('review_share2: a backlog that arrives at one state a second (a weak link after a tunnel) is not "Live"', () => {
  const d = V.deviceState(ROOM, KEY), T0 = 1_000_000;           // both clocks the same
  for (let i = 0; i < 10; i++) V.takeEnvelope(d, env(T0 + i * 1000, i), T0 + i * 1000 + 100);
  assert.equal(V.deviceStatus(d, T0 + 9100)[0], 'live', 'premise');
  // the phone's messages stood for 25 s in its send buffer; the link is back and carries as much as is sent
  const late = 25000, seen = [];
  for (let i = 10; i < 20; i++) {
    const now = T0 + i * 1000 + late;
    V.takeEnvelope(d, env(T0 + i * 1000, i), now);
    seen.push(V.deviceStatus(d, now)[0]);
  }
  assert.ok(late > FRESH_MS);
  assert.deepEqual(seen, Array(10).fill('old'), 'each was 25 s old when it came');
});

test('review_share2: the viewer\'s own clock set back does not stop its screen', () => {
  const d = V.deviceState(ROOM, KEY), T0 = 100_000_000, back = 3600000;
  V.takeEnvelope(d, env(T0, 1), T0);
  V.takeEnvelope(d, env(T0 + 1000, 2), T0 + 1000);
  const got = [];
  for (let i = 2; i < 62; i++) got.push(V.takeEnvelope(d, env(T0 + i * 1000, i), T0 + i * 1000 - back));   // this computer's time was corrected by an hour
  const now = T0 + 61000 - back;
  assert.equal(d.view.params.lat, 61, `the screen says ${V.deviceStatus(d, now)[0]} over the state of a minute before; ${got.filter((x) => x === 'ignored').length} of 60 states ignored`);
});
