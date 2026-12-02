// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F9: a throw while rebuilding the encoder ends the frame loop and the stream stays "live"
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
// frames() guards tickFrame() but not recover(): makeEncoder() (new VideoEncoder + configure, which throws
// synchronously on a codec the platform has just taken away, and the Muxer constructor) runs bare. start() only
// attaches `.catch(died('frame'))`, which logs and sets state.error - state.live stays true, the status poll and the
// uploader go on, no frame is ever drawn again and nothing restarts the loop or stops the stream. That is the
// "sitting live on a frozen picture" REBUILD_MAX was written against, and house rule 0.9.86 (6): every lifecycle
// loop is supervised (a throw restarts it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TvStream } from '../../public/batray/tv.js';
import { sleep } from '../../public/batray/sync.js';
import { fakePlatform, fakeRelay } from './fable_r109_lib.mjs';

test('F9 one failed encoder rebuild does not leave a stream that says live and draws nothing', async () => {
  const p = fakePlatform(); fakeRelay();
  const lines = [];
  const t = new TvStream({ log: (l) => lines.push(l), width: 320, height: 180, fps: 20 });
  try {
    await t.start();
    await sleep(200);
    const frames0 = p.made.reduce((n, e) => n + e.encoded.length, 0);
    assert.ok(frames0 >= 2, `frames are drawn: ${frames0}`);
    const make = t.makeEncoder.bind(t); let failed = false;
    t.makeEncoder = () => { if (!failed) { failed = true; throw new Error('configure: the codec is gone'); } make(); };   // the platform refuses once
    t.encErr = new Error('codec reclaimed');
    await sleep(600);
    const frames1 = p.made.reduce((n, e) => n + e.encoded.length, 0);
    assert.ok(failed, 'the rebuild was tried');
    assert.ok(frames1 > frames0 + 2 || t.state.live === false, `after the failed rebuild: live=${t.state.live}, frames ${frames0} -> ${frames1}, error=${t.state.error}`);
  } finally { await t.stop(); p.restore(); }
});
