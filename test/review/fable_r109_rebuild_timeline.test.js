// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F3: a rebuilt encoder sends the TV fragments that start again at time 0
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
// recover() builds a new muxer and a new frame clock ("a new encoder's stream starts at 0, the muxer is strict"), and
// a new init segment goes to the relay. The relay stores that init for NEW pulls only: a TV already on stream.mp4
// is sent media segments alone (relay lib.rs fanout: only the seg PUT fans out). So after an hour of casting the
// TV, still holding the first moov, gets fragments whose decode time (tfdt) falls from ~3600 s back to 0 - frames
// in its past. The app goes on saying "live" and uploading; nothing tells the TV to start over. (What a given TV's
// player does with frames in its past is not proven here; that the bytes say so is.) The HLS window has the same
// break: old and new segments in one playlist, one EXT-X-MAP, no discontinuity mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakePlatform, fakeRelay, handStream, tfdtOf } from './fable_r109_lib.mjs';

test('F3 after the encoder is rebuilt, the segments a casting TV is sent do not go back in time', async () => {
  const p = fakePlatform(), relay = fakeRelay();
  const s = handStream();
  try {
    for (let k = 0; k <= 5; k++) s.at(k * 1000);
    await s.settle();
    const before = relay.segs().map((c) => tfdtOf(c.bytes));
    assert.ok(before.length >= 4 && before[before.length - 1] > 0, `the stream ran: ${before.join(' ')}`);
    s.t.encErr = new Error('codec reclaimed');                               // what the encoder's error callback notes
    s.t.recover();
    assert.equal(p.made.length, 2, 'a new encoder was built');
    for (let k = 6; k <= 9; k++) s.at(k * 1000);
    await s.settle();
    const all = relay.calls.filter((c) => c.method === 'PUT');
    const cut = all.map((c) => c.path).lastIndexOf('init.mp4');
    assert.ok(cut > 0, 'the new init segment went to the relay');
    const after = all.slice(cut + 1).filter((c) => c.path.startsWith('seg/')).map((c) => tfdtOf(c.bytes));
    assert.ok(after.length >= 2, `segments after the rebuild: ${after.length}`);
    assert.ok(after[0] >= before[before.length - 1], `the TV had fragments up to ${before[before.length - 1] / 57600} s and is now sent one that starts at ${after[0] / 57600} s`);
  } finally { await s.t.stop(); p.restore(); }
});
