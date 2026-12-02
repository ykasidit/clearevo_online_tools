// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F2: a late frame makes a segment longer than the playlist says any segment is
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
// start() tells the relay `target: segS + 1` (2 s), which the relay writes as EXT-X-TARGETDURATION. Since 0.9.109 a
// segment lasts as long as the gap between two frames: a wake 3 s late is EXTINF:4.000 under TARGETDURATION:2. The
// HLS rule (RFC 8216 4.3.3.1) is that no EXTINF, rounded, exceeds the target; players size their reload timer and
// their buffer by it, and strict ones (AVPlayer, hls.js in a TV browser) stop on a longer segment. This playlist is
// what the phone's own preview, a TV browser and VLC play (Cast takes the MP4). The real start() runs here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TvStream } from '../../public/batray/tv.js';
import { sleep } from '../../public/batray/sync.js';
import { fakePlatform, fakeRelay } from './fable_r109_lib.mjs';

test('F2 no segment is sent with a duration above the target duration the stream itself gave the relay', async () => {
  const p = fakePlatform(), relay = fakeRelay();
  const clock = { t: 5000 }, lines = [];
  const t = new TvStream({ log: (l) => lines.push(l), now: () => clock.t, width: 320, height: 180 });
  try {
    await t.start();                                                      // the frame loop runs too; a slot gets one frame whoever ticks
    const target = relay.target();
    assert.equal(typeof target, 'number', 'start() told the relay a target duration');
    for (const ms of [0, 1000, 2000, 6000, 7000, 8000]) { clock.t = 5000 + ms; t.tickFrame(); }   // one wake 3 s late (a busy phone, a hidden tab)
    for (let i = 0; i < 200 && relay.segs().length < 5; i++) await sleep(5);
    const durs = relay.segs().map((c) => c.dur);
    assert.ok(durs.length >= 5, `segments were sent: ${durs.join(' ')}`);
    assert.ok(Math.max(...durs.map(Math.round)) <= target, `EXT-X-TARGETDURATION is ${target}, the segments last ${durs.join(', ')} s`);
  } finally { await t.stop(); p.restore(); }
});
