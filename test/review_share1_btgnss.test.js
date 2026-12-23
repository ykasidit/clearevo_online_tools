// Bluetooth GNSS live viewer - review_share1: the viewer's pure logic (tests that show a defect)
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
import * as F from '../public/btgnss/app/viewer-logic.js';
import { FRESH_MS } from '../public/batray/live-logic.js';

const ROOM = 'aAaAaAaAaAaAaAaAaAaAa1', KEY = 'AAECAwQFBgcICQoLDA0ODw';
const env = (k, v) => ({ k, p: { id: 'gnss', name: 'Van' }, v, t: 1 });
const view = (track, o = {}) => ({ view_v: 1, position_live: true, pos: { marker: [13, 100] }, params: { lat: 13, lon: 100 }, send: { state: 'sending' }, track, x: { link: 'connected' }, ...o });
const at = (ms, seg = false) => [13, 100, ms, seg];

/** What app.js renderScreen gives a new frame (a tab opened again): the state, then the kept path. */
function newFrame(dev, now) {
  const S = F.viewerState();
  F.viewerTake(S, V.shownView(dev, now));
  if (dev.track) F.viewerTrack(S, dev.track);
  return F.viewerAnswer(S, 'view_track', {}).value.rows.map((r) => r[2]);
}

test('review_share1: a path the phone cleared does not come back when the phone\'s tab is opened again', () => {
  const d = V.deviceState(ROOM, KEY);
  V.takeEnvelope(d, env('gnss', view({ n: 3, segments: 1, last: at(3) })), 1000);
  V.takeEnvelope(d, env('track', [at(1, true), at(2), at(3)]), 1000);
  assert.deepEqual(newFrame(d, 1000), [1, 2, 3], 'premise: the path of this session');
  // a new session (or Clear track): no point yet; the phone sends no path then (share_logic.track_for_share is null)
  V.takeEnvelope(d, env('gnss', view({ n: 0, segments: 0, last: null })), 2000);
  assert.deepEqual(newFrame(d, 2000), [], 'the phone\'s map has no track');
  V.takeEnvelope(d, env('gnss', view({ n: 1, segments: 1, last: at(500, true) })), 3000);
  assert.deepEqual(newFrame(d, 3000), [500], 'only the new session\'s point');
});

test('review_share1: a phone last seen an hour ago is not said to be sharing "now"', () => {
  const d = V.deviceState(ROOM, KEY);
  V.takeEnvelope(d, env('gnss', view({ n: 0, last: null }, { x: { link: 'idle' } })), 1000);
  assert.ok(/not connected to a receiver now/.test(V.panelOf(d, 1000)), 'premise: true while it is live');
  const now = 1000 + 3600000;
  assert.equal(V.deviceStatus(d, now)[0], 'old');
  assert.doesNotMatch(V.panelOf(d, now), /is sharing|now/);
});

test('review_share1: the receiver\'s rate is not shown once nothing arrives (the app\'s own screen clears it after 5 s)', () => {
  const d = V.deviceState(ROOM, KEY);
  V.takeEnvelope(d, env('gnss', view({ n: 0, last: null }, { params: { lat: 13, lon: 100, rx_rate_hz: 1.0, rx_bytes_per_s: 640 } })), 1000);
  const p = V.shownView(d, 1000 + FRESH_MS + 60000).params;
  assert.equal(p.lat, 13, 'the last position stays, as last known');
  for (const k of ['rx_rate_hz', 'rx_bytes_per_s']) assert.ok(p[k] === undefined || p[k] === null || p[k] === '', `${k} = ${p[k]} beside "Last seen 75 s ago"`);
});
