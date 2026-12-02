// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F6: the 4 s discovery wait starts after the library loaded, not at the tap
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
// The picker needs the tap's user activation, which Chrome keeps for 5 s (cast-logic.js says so itself and
// castAfterDiscovery answers 'tap-again' without it). The first tap loads Google's library, THEN waits
// CAST_FLIP_WAIT_MS = 4 s for the availability flip that the owner's phone never gives before a request. In his log
// the library took 0.48 s, so the request went out 4.5 s after the tap - half a second inside the limit. A load of
// 1 s or more (mobile data, a cold cache; the flow allows up to 15 s) puts the request past 5 s: the first tap ends
// in "tap again", which is report (3) once more with a different sentence. The wait has to count from the tap
// (cs.since) and leave room for the request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { castState, castFlowStart, castFlowPhase, castTapDecision, castAfterDiscovery, onCastStateEvent } from '../../public/batray/cast-logic.js';

const ACTIVATION_MS = 5000;                                              // Chromium's transient user activation lifetime

for (const loadMs of [480, 1200, 2500]) {
  test(`F6 a first tap whose library load took ${loadMs} ms, on a phone that never flips: the request still goes out inside the tap's activation`, () => {
    const cs = castState(), tap = 1_000_000;
    castFlowStart(cs, tap, 'loading');
    onCastStateEvent(cs, 'NOT_CONNECTED');                                   // the library's initial state, and nothing after it
    const now = tap + loadMs;
    const d = castTapDecision(cs, { loadedBeforeTap: false, hasSession: false, activationActive: true, now });
    if (d.action === 'request') return;                                      // asked at once: fine
    assert.equal(d.action, 'wait-discovery');
    castFlowPhase(cs, 'looking');
    const askAt = now + d.ms;                                                // the wait runs out (no flip), then the flow asks
    const after = castAfterDiscovery(cs, { loadedBeforeTap: false, hasSession: false, activationActive: askAt - tap < ACTIVATION_MS, now: askAt });
    assert.equal(after.action, 'request', `the picker is asked for ${askAt - tap} ms after the tap (activation lasts ${ACTIVATION_MS} ms) -> ${after.action}${after.why ? ' (' + after.why + ')' : ''}`);
  });
}
