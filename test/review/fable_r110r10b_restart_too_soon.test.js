// BatRay by ClearEvo.com - review 0.9.110 (Fable, round 10), T3: Start, Stop, Start by the owner tab inside 2 s - the second Start is dropped without an answer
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
// tv-logic.js tvReqDecision, round 9 (R2): one handled request per viewer per 2 s whatever the act; the owner's own
// stop is let through and leaves the viewer's mark where the Start put it. So the next Start of the same viewer is
// measured from the FIRST Start: Start, Stop (passes), Start again within 2 s of the first is "too soon" - ignored,
// no answer. The viewer then shows "asking the reader phone (up to 20 s)" for the full 20 s, makes the stream on
// its own phone and says "the reader phone cannot make the TV stream (no answer in 20 s)", which is not what
// happened: the reader was there and chose not to answer. Rounds 5 and 6 had run exactly this sequence ("start-stop-
// start within 2 s") and it worked; round 9's spacing took it away. Seen on the real pages in this round (two tabs
// over the node bridge): reader log "tv: a viewer request to start the TV stream (too soon) - ignored" 0.6 s after
// the first Start. Needs three taps inside 2 s and a reader that starts its stream quickly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tvReqState, tvReqDecision } from '../../public/batray/tv-logic.js';

const base = { allowed: true, canEncode: true, from: 'viewerA' };

test('T3 the tab that started the stream stops it and starts again inside 2 s: the second Start is handled', () => {
  const rs = tvReqState();
  let d = tvReqDecision(rs, { ...base, v: { act: 'start', nonce: 'a1' }, running: false, starting: false, now: 10000 });
  assert.equal(d.act, 'start'); rs.by = 'viewer'; rs.startNonce = 'a1';                       // what app.js tvRequest does
  d = tvReqDecision(rs, { ...base, v: { act: 'stop', nonce: 'a2', of: 'a1' }, running: true, starting: false, now: 10300 });
  assert.equal(d.act, 'stop', 'the owner stops its own stream at once (F6)');
  d = tvReqDecision(rs, { ...base, v: { act: 'start', nonce: 'a3' }, running: false, starting: false, now: 10600 });
  assert.equal(d.act, 'start', `the same person's next Start, 0.6 s after the first: ${JSON.stringify(d)} (ignored = no answer, the viewer waits 20 s and encodes on its own phone)`);
});

test('T3 control: round 9 still holds - plain alternation from one sender is spaced, and many senders are capped', () => {
  const rs = tvReqState(); let handled = 0;
  for (let i = 0; i < 20; i++) {                                                             // box off: start (refuse), stop (answer), ... every 100 ms
    const d = tvReqDecision(rs, { ...base, allowed: false, v: i % 2 ? { act: 'stop', nonce: `s${i}`, of: `s${i - 1}` } : { act: 'start', nonce: `s${i}` }, running: false, starting: false, now: 50000 + i * 100 });
    if (d.act !== 'ignore') handled++;
  }
  assert.ok(handled <= 3, `${handled} of 20 alternating requests in 2 s were handled (a small burst per viewer is fine, a line per request is not)`);
  const rs2 = tvReqState(); handled = 0;
  for (let i = 0; i < 60; i++) if (tvReqDecision(rs2, { ...base, allowed: false, from: `v${i}`, v: { act: 'start', nonce: `m${i}` }, running: false, starting: false, now: 90000 + i * 10 }).act !== 'ignore') handled++;
  assert.ok(handled <= 10, `${handled} of 60 requests from 60 senders in a second were handled`);
});
