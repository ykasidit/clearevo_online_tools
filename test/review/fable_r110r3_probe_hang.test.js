// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): the codec probe in TvStream.begin() takes neither the stop signal nor a timeout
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
// G8 (house rule: "every wait takes the stop signal and a timeout"). begin() awaits VideoEncoder.isConfigSupported()
// bare, once per codec. The POST after it is a select over the stop signal and RELAY_MS; the probe is not. A probe
// that does not answer (the platform codec service hung - the same class as the GATT connect that never settles,
// 0.9.81) leaves start() pending for good:
// - stop() (Cancel on the busy button) does not end it: startTv() and every tvRequest() parked on `await t.start()`
//   (the 'wait' branch) stay pending for the life of the page;
// - on the reader, where nobody is at the phone, a viewer's request leaves `tv` set and not live: every later request
//   is answered 'wait' (never), each viewer falls back to its own stream after 20 s, and the reader can make no TV
//   stream again until someone taps the busy button there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TvStream, RELAY_MS } from '../../public/batray/tv.js';
import { sleep } from '../../public/batray/sync.js';
import { fakePlatform, fakeRelay } from './fable_r109_lib.mjs';

const track = (p) => { const r = { done: false, how: '' }; p.then(() => { r.done = true; r.how = 'resolved'; }, (e) => { r.done = true; r.how = `rejected: ${e && e.message}`; }); return r; };

test('G8 stop() ends a start() that is waiting for the codec probe', async () => {
  const p = fakePlatform(); fakeRelay();
  globalThis.VideoEncoder.isConfigSupported = () => new Promise(() => {});   // the platform never answers
  const t = new TvStream({ log: () => {}, width: 320, height: 180 });
  try {
    const r = track(t.start());
    await sleep(200);
    assert.equal(r.done, false, 'setup: the start is waiting for the probe');
    await t.stop(); await sleep(200);
    assert.ok(r.done, 'start() is still pending after stop(): whoever awaits it (startTv, a viewer request on "wait") never continues');
  } finally { p.restore(); }
});

test('G8 a codec probe that never answers ends the start within the relay budget, not never', { timeout: RELAY_MS + 15000 }, async () => {
  const p = fakePlatform(); fakeRelay();
  globalThis.VideoEncoder.isConfigSupported = () => new Promise(() => {});
  const t = new TvStream({ log: () => {}, width: 320, height: 180 });
  try {
    const r = track(t.start());
    await sleep(RELAY_MS + 5000);                                            // 20 s: longer than any other wait in begin()
    assert.ok(r.done, `start() is still pending ${(RELAY_MS + 5000) / 1000} s after it began - on an unattended reader the stream stays "starting" for good`);
  } finally { t.stopped = true; p.restore(); }
});
