// BatRay by ClearEvo.com - tests (batray_tv_yield.test.js)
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
// 0.9.110 (owner 2026-12-02: "make sure it doesn't stall the data stream"): on the reader a TV segment waits while the
// share socket has more than TV_YIELD_BYTES queued, at most TV_YIELD_MS, then it is dropped; a dropped segment takes
// no number, so the playlist has no gap. The real TvStream over the review harness's fakes (encoder, canvas, relay).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from '../public/batray/sync.js';
import { TV_YIELD_BYTES, TV_YIELD_MS } from '../public/batray/tv-logic.js';
import { fakePlatform, fakeRelay, handStream } from './review/fable_r109_lib.mjs';

test('a busy share socket holds the TV segments back, drops the old ones after 3 s, and the next one sent is seg/0', async () => {
  const p = fakePlatform(), relay = fakeRelay();
  let backlog = TV_YIELD_BYTES * 4;
  const s = handStream({ yieldTo: () => backlog, queueMax: 10 });
  try {
    for (const ms of [0, 1000, 2000, 3000]) s.at(ms);                       // three closed segments queue behind init
    await sleep(300);
    assert.equal(relay.segs().length, 0, 'no segment went while the live readings needed the uplink');
    s.clock.t += TV_YIELD_MS + 50; await sleep(450);                        // the first one has waited its 3 s: dropped
    assert.ok(s.t.state.dropped >= 1, `dropped ${s.t.state.dropped}`);
    assert.equal(s.lines.filter((l) => /live readings are using the uplink/.test(l)).length, 1, 'one line, not one per segment');
    backlog = 0; s.at(4000); await s.settle(); await sleep(50);
    const paths = relay.segs().map((c) => c.path);
    assert.ok(paths.length >= 1 && paths[0] === 'seg/0', `numbered when sent: ${paths.join(' ')}`);
    assert.ok(paths.every((x, i) => x === `seg/${i}`), paths.join(' '));
  } finally { await s.t.stop(); p.restore(); }
});

test('with the share socket clear, segments go at once (the yield costs nothing)', async () => {
  const p = fakePlatform(), relay = fakeRelay();
  const s = handStream({ yieldTo: () => 0, queueMax: 10 });
  try {
    for (const ms of [0, 1000, 2000, 3000]) s.at(ms);
    await s.settle();
    assert.equal(relay.segs().length, 3);
    assert.equal(s.t.state.dropped, 0);
  } finally { await s.t.stop(); p.restore(); }
});

test('round 3 (G3): while a TV stream runs, a history transfer paces itself below the TV\'s yield line, so neither starves the other', async () => {
  const { xferBacklog, XFER_BACKLOG } = await import('../public/batray/history-logic.js');
  const { tvYieldDecision } = await import('../public/batray/tv-logic.js');
  assert.ok(xferBacklog(true) < TV_YIELD_BYTES, 'the transfer parks the socket where every TV segment yields');
  assert.equal(tvYieldDecision(xferBacklog(true), 0), 'send');
  assert.equal(xferBacklog(false), XFER_BACKLOG, 'without a TV stream the transfer keeps its pace');
});
