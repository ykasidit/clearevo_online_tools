// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F10: a short segment the muxer does not cut shifts every later duration by one (not the shipped 1 fps / 1 s setting)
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
// frameStep() decides where a segment ends (a key frame whenever the slot crosses a multiple of fps x segS) and
// tickFrame() queues that segment's duration in pendingDurs. The muxer decides on its own: it cuts at a key frame
// only when the fragment is at least minFragmentDuration (segS - 0.5 s) long. After a late wake the two disagree:
// at 2 fps / 2 s segments (the setting of test/browser/batray_tv.mjs; the app ships 1 fps / 1 s, where a slot is
// never shorter than the minimum) frames at slots 0, 7, 8 make keys at 7 and 8, half a second apart - the muxer
// keeps them in one fragment, pendingDurs has one entry too many, and from then on every segment is sent with its
// predecessor's duration. Latent: it bites the day fps or segS change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakePlatform, fakeRelay, handStream, tfdtOf } from './fable_r109_lib.mjs';

test('F10 2 fps / 2 s segments with one late wake: each segment is sent with its own length', async () => {
  const p = fakePlatform(), relay = fakeRelay();
  const s = handStream({ fps: 2, segS: 2 });
  try {
    for (const slot of [0, 1, 2, 3, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 24]) s.at(slot * 500 + 10);
    await s.settle();
    const segs = relay.segs().filter((c) => c.status === 200);
    assert.ok(segs.length >= 4, `segments: ${segs.length}`);
    const starts = segs.map((c) => tfdtOf(c.bytes) / 57600);
    const real = starts.slice(1).map((t, i) => t - starts[i]), said = segs.slice(0, -1).map((c) => c.dur);
    assert.deepEqual(said, real, `durations sent ${said.join(', ')} - the segments really last ${real.join(', ')} s`);
  } finally { await s.t.stop(); p.restore(); }
});
