// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): the TV request and repeat rules break when the reader's wall clock is set back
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
// F12. House rule (0.9.86, rule 7): deadlines use sync.js deadline() (wall clock capped by the monotonic one),
// never raw Date.now() sums. app.js feeds `now: Date.now()` into tvReqDecision (`now - rs.lastAt < TV_REQ_MIN_MS`)
// and tvInfoDue (`now - last.at >= TV_INFO_EVERY_MS`). A reader runs 24/7 on an old phone: when its clock is set
// back by X (a manual correction, a network time fix after a long drift), `now - lastAt` is negative for X, so
// EVERY viewer request is ignored as "too soon" for that long (the viewer waits 20 s and encodes on its own phone
// again), and the 30 s repeat of the `tv` message stops for X - a viewer that takes a silent reader for gone
// (TV_INFO_STALE_MS, the rule F2 asks for) then drops a stream that is running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tvReqState, tvReqDecision, tvInfo, tvInfoDue, TV_INFO_EVERY_MS } from '../../public/batray/tv-logic.js';

const HOUR = 3600e3;
test('F12a: a viewer\'s request is handled after the reader\'s clock was set back an hour (2 s spacing, not an hour of "too soon")', () => {
  const rs = tvReqState(); const t0 = 1_800_000_000_000;
  assert.equal(tvReqDecision(rs, { v: { act: 'start', nonce: 'a1' }, allowed: false, running: false, canEncode: true, now: t0 }).act, 'refuse');
  const back = t0 - HOUR;                                                   // the clock is corrected
  const acts = [];
  for (let s = 10; s <= 600; s += 10) acts.push(tvReqDecision(rs, { v: { act: 'start', nonce: `b${s}` }, allowed: false, running: false, canEncode: true, now: back + s * 1000 }).act);
  assert.ok(acts.includes('refuse'), `60 requests in the ten minutes after the correction, 10 s apart: ${acts.filter((a) => a === 'ignore').length} ignored as "too soon"`);
});
test('F12b: the reader keeps repeating its TV message every 30 s after its clock was set back an hour', () => {
  const st = { live: true, id: 'tvid', segs: 10, uploading: 0, dropped: 0, episodes: 0, error: null };
  const t0 = 1_800_000_000_000; let last = { info: tvInfo(st, { by: 'reader' }), at: t0 };
  let sent = 0;
  for (let s = 1; s <= 600; s++) { const now = t0 - HOUR + s * 1000, info = tvInfo(st, { by: 'reader' }); if (tvInfoDue(last, info, now)) { sent++; last = { info, at: now }; } }
  assert.ok(sent >= 600000 / TV_INFO_EVERY_MS - 2, `${sent} repeats in the ten minutes after the correction (expected about ${600000 / TV_INFO_EVERY_MS})`);
});
