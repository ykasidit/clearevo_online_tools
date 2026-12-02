// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F1: a frame gap over 30 s makes a segment the relay refuses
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
// The owner's viewer log of 2026-12-02 ends with exactly this: the tab hidden, the page frozen 62 s later, back in front
// 55 s after that (117 s away in all - inside the relay's 120 s, so the stream was still there). 0.9.109 stamps the
// frame after the gap with the real time, so the segment it closes lasts ~56 s and is sent with dur=56.000. The
// relay takes 0.05 .. 30 s and answers 400 "bad duration" (relay src/lib.rs, before it even looks for the init
// segment): the fragment never reaches the TV, whose growing MP4 then jumps 56 s with nothing in between, and the
// HLS window loses a number. A tab throttled to one wake a minute (a desktop viewer hidden for over 5 minutes) has
// every segment refused; nothing "touches" the stream and the relay drops it after 2 minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakePlatform, fakeRelay, handStream, relayDurRange, tfdtOf } from './fable_r109_lib.mjs';

test('F1 a 56 s frame gap (the freeze of the 2026-12-02 log): every segment the stream sends is one the relay takes, and what the TV gets has no hole', async () => {
  const p = fakePlatform(), relay = fakeRelay(), range = relayDurRange();
  const s = handStream();
  try {
    for (const ms of [0, 1000, 2000, 3000, 59000, 60000, 61000]) s.at(ms);   // 1 s frames, 56 s frozen, 1 s frames again
    await s.settle();
    const segs = relay.segs();
    assert.ok(segs.length >= 5, `segments were sent: ${segs.length}`);
    const refused = segs.filter((c) => c.status !== 200);
    assert.deepEqual(refused.map((c) => `${c.path} dur=${c.dur} -> ${c.status}`), [], `the relay (${range.from}: ${range.min}..${range.max} s) refused a segment`);
    assert.ok(!s.lines.some((l) => /upload failed/.test(l)), s.lines.filter((l) => /upload/.test(l)).join(' | '));
    // what the relay fans out to the TV: each fragment starts where the last one ended (57600 units a second)
    const taken = segs.filter((c) => c.status === 200).map((c) => tfdtOf(c.bytes) / 57600);
    for (let i = 1; i < taken.length; i++) assert.ok(taken[i] - taken[i - 1] <= range.max, `the TV's stream jumps ${taken[i] - taken[i - 1]} s between two fragments it was sent`);
  } finally { await s.t.stop(); p.restore(); }
});

test('F1 one wake a minute (the intensive throttling Chrome applies to a tab hidden over 5 min): the relay still takes the segments, so the stream is not dropped as silent', async () => {
  const p = fakePlatform(), relay = fakeRelay();
  const s = handStream();
  try {
    for (let k = 0; k <= 5; k++) s.at(k * 60000 + 400);
    await s.settle();
    const segs = relay.segs();
    assert.equal(segs.length, 5);
    assert.equal(segs.filter((c) => c.status === 200).length, 5, `refused: ${segs.filter((c) => c.status !== 200).map((c) => `${c.path} dur=${c.dur}`).join(', ')}`);
  } finally { await s.t.stop(); p.restore(); }
});
