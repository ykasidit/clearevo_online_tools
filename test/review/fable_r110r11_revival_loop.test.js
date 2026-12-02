// BatRay by ClearEvo.com - review 0.9.110 (Fable, round 11), U2: a stream the relay will not take back is "revived" once per segment for as long as it runs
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
// tv.js: a segment answered 404 / 409 calls revive(): one log line ("the relay dropped the stream (seg/N: 404) -
// sending the init segment again, same link (revival K)"), `episodes++`, and the init segment queued again. Nothing
// looks at how the init PUT went. When the relay does not take it (the stream is gone for good there: deleted with
// its token - which U1 hands to every viewer - or purged; or the relay answers an error to init.mp4), the next
// segment is answered 404 / 409 again and revive() runs again: a log line a second and, because tvInfoDue's key holds
// `episodes`, a retained `tv` message a second to every viewer, for as long as the stream runs - one started on the
// reader runs until someone stops it. Round 10's dedupe (T1) does not see these lines: they are not uploadFailed().
// This is the 0.9.50 report again (10k lines of 404 in the owner's reader log) by another door.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TvStream } from '../../public/batray/tv.js';
import { tvInfo, tvInfoDue } from '../../public/batray/tv-logic.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `minutes` of a live stream, one segment a second, the status check every 5 s; relay(path, method) answers. */
async function run(minutes, relay) {
  const lines = []; let msgs = 0, last = null, clock = 0;
  const t = new TvStream({ log: (l) => lines.push(l), onState: (st) => {                      // app.js tvStateSeen -> publishTv, throttled by tvInfoDue
    const info = tvInfo(st, { by: 'reader', pack: 'm-00' });
    if (tvInfoDue(last, info, clock)) { last = { info, at: clock }; msgs++; }
  } });
  t.id = 'tvid'; t.token = 'tok'; t.initSent = true; t.initBytes = new Uint8Array([1, 2, 3, 4]); t.state.live = true; t.state.id = 'tvid';
  globalThis.fetch = async (/** @type {string} */ url, init = {}) => relay(String(url).replace(/^.*\/tv\/tvid\/?/, '').replace(/\?.*$/, ''), init.method || 'GET');
  void t.sender();
  const settle = async () => { while (t.state.uploading > 0) await sleep(1); };
  try {
    for (let s = 0; s < minutes * 60 && t.state.live; s++) {
      clock = s * 1000;
      t.upload('seg', new Uint8Array([1]), '&dur=1.000'); await settle();
      if (s % 5 === 4) await t.poll();
    }
  } finally { delete globalThis.fetch; t.ac.abort(); }
  return { lines, msgs, episodes: t.state.episodes, live: t.state.live };
}
const http = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });
const STATUS = { hits: 0, subs: 0, pullAgeS: null };

test('U2 the relay no longer knows the stream (404 to segments and to the init segment): a few log lines in 10 min, not one per segment', async () => {
  const { lines } = await run(10, (p) => (p === 'status' ? http(200, STATUS) : http(404, { error: 'no such stream' })));
  assert.ok(lines.length <= 20, `${lines.length} log lines in 10 min (an hour = ${lines.length * 6}; the log holds 4,000):\n  ${lines.slice(0, 6).join('\n  ')}`);
});

test('U2 the same: the viewers are not sent a tv message per segment', async () => {
  const { msgs, episodes } = await run(10, (p) => (p === 'status' ? http(200, STATUS) : http(404, { error: 'no such stream' })));
  assert.ok(msgs <= 30, `${msgs} tv messages in 10 min (retained, to every viewer; 20 are the 30 s repeats) - ${episodes} "revivals"`);
});

test('U2 the relay asks for the init segment (409) and answers 500 to it: the same, no line per segment', async () => {
  const { lines } = await run(10, (p) => (p === 'status' ? http(200, STATUS) : p === 'init.mp4' ? http(500) : http(409, { error: 'need init' })));
  assert.ok(lines.length <= 20, `${lines.length} log lines in 10 min:\n  ${lines.slice(0, 6).join('\n  ')}`);
});

test('U2 control: one expiry (409 until the init segment is in) is one revival, one line, and the stream goes on', async () => {
  let init = false;
  const { lines, episodes, live } = await run(2, (p) => { if (p === 'status') return http(200, STATUS); if (p === 'init.mp4') { init = true; return http(200); } return init ? http(200) : http(409, { error: 'need init' }); });
  assert.equal(episodes, 1); assert.ok(live);
  assert.equal(lines.filter((l) => /the relay dropped the stream/.test(l)).length, 1, lines.join('\n'));
});
