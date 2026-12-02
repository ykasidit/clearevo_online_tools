// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F4: a busy encoder turns the frame loop into a 5 ms poll; its wedge clock is the wall clock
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
//
// tickFrame() returns before frameStep() while the encoder's queue is over 2 (and while its state is not
// 'configured'), so the frame clock does not move; frameDelayMs() then says 0 for a slot already due and the loop
// sleeps MIN_SLEEP_MS = 5 ms, about 200 wakes a second for as long as the encoder stays busy (up to BUSY_MS 10 s,
// then a rebuild) - on an old phone, in the moments its encoder is slowest. 0.9.108 slept one frame period there.
// The comment on MIN_SLEEP_MS says "the loop never spins". And the 10 s wedge rule counts Date.now(): a wall clock
// set forward (NTP after a resume) while one frame was skipped reads as a wedged encoder and spends one of the five
// rebuilds an hour (house rule 0.9.86 (7): deadlines never from raw Date.now()).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from '../../public/batray/sync.js';
import { fakePlatform, fakeRelay, handStream } from './fable_r109_lib.mjs';

test('F4 an encoder that stays busy costs a few wakes of the frame loop, not a hundred', async () => {
  const p = fakePlatform(); fakeRelay();
  const s = handStream({ now: () => performance.now() });
  const ac = new AbortController();
  try {
    s.t.tickFrame();                                                        // the first frame: the clock runs
    p.made[0].encodeQueueSize = 3;                                          // the encoder is behind
    let ticks = 0; const real = s.t.tickFrame.bind(s.t); s.t.tickFrame = () => { ticks++; real(); };
    const loop = s.t.frames(ac.signal).catch(() => {});
    await sleep(1500);                                                      // past the first slot: the frame is due and the encoder still busy
    ac.abort(); await loop;
    assert.ok(ticks <= 10, `the frame loop woke ${ticks} times in 1.5 s at 1 frame a second while the encoder was busy`);
  } finally { ac.abort(); await s.t.stop(); p.restore(); }
});

test('F4 a wall clock set forward is not ten seconds of a busy encoder', async () => {
  const p = fakePlatform(); fakeRelay();
  const s = handStream();
  const realNow = Date.now;
  try {
    s.at(0);
    p.made[0].encodeQueueSize = 3;
    s.at(1000);                                                             // busy: this frame is skipped, the wedge clock starts
    Date.now = () => realNow() + 3600e3;                                    // the phone's clock is corrected by an hour
    s.at(1050);                                                             // 50 ms later, still busy
    assert.equal(s.t.encErr, null, `50 ms of a busy encoder was taken for a wedge: ${s.t.encErr && s.t.encErr.message}`);
  } finally { Date.now = realNow; await s.t.stop(); p.restore(); }
});
