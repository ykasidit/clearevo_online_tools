// BatRay by ClearEvo.com - review 0.9.110 (Fable, round 10), T1: a network gap under a running TV stream writes log lines for as long as it lasts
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
// tv.js: uploadFailed() logs an error "when it changes" and counts repeats. The stream has two callers on one
// `lastErr`: the uploader (one PUT a second) and the status poll (every 5 s, as `status: <message>`). With the
// network down both fail with the browser's same words, but the poll's line carries the "status: " prefix, so the
// two alternate and every alternation is "a change": per 5 s the log gets "upload failed: status: Failed to fetch",
// "upload failed: Failed to fetch" and "(that upload error repeated N more times)". A reader whose Wi-Fi is away
// for an hour under a TV stream writes ~2,000 lines - half of the 4,000-line log, and the same lines into the stored
// debug log. The 0.9.50 rule ("one line per change + a repeat count", after 10k lines in the owner's log of
// 2026-09-29) is what this defeats. T1b: an HTTP error carries the segment number, so every segment is "a new error":
// a line a second, and (tvInfoDue keys on the error text) a `tv` message a second to every viewer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TvStream } from '../../public/batray/tv.js';
import { tvInfo, tvInfoDue } from '../../public/batray/tv-logic.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `minutes` of a stream whose every request fails with `fail(path)`: one segment a second, the status poll every 5 s. */
async function gap(minutes, fail) {
  const lines = []; let msgs = 0, last = null, clock = 0;
  const t = new TvStream({ log: (l) => lines.push(l), onState: (st) => {                      // app.js tvStateSeen -> publishTv, throttled by tvInfoDue
    const info = tvInfo(st, { by: 'reader', pack: 'm-00' });
    if (tvInfoDue(last, info, clock)) { last = { info, at: clock }; msgs++; }
  } });
  t.id = 'tvid'; t.token = 'tok'; t.initSent = true; t.state.live = true; t.state.id = 'tvid';
  globalThis.fetch = async (/** @type {string} */ url) => fail(String(url).replace(/^.*\/tv\/tvid\/?/, '').replace(/\?.*$/, ''));
  void t.sender();
  const settle = async () => { while (t.state.uploading > 0) await sleep(1); };
  try {
    for (let s = 0; s < minutes * 60; s++) {
      clock = s * 1000;
      t.upload('seg', new Uint8Array([1]), '&dur=1.000'); await settle();
      if (s % 5 === 4) await t.poll();
    }
  } finally { delete globalThis.fetch; t.ac.abort(); }
  return { lines, msgs };
}

test('T1 ten minutes without a network under a TV stream: the log gets a few lines, not three every 5 s', async () => {
  const { lines } = await gap(10, () => { throw new TypeError('Failed to fetch'); });
  const sample = lines.slice(0, 7).join('\n  ');
  assert.ok(lines.length <= 12, `${lines.length} log lines in 10 min of one unchanged failure (an hour = ${lines.length * 6}; the log holds 4,000):\n  ${sample}`);
});

test('T1b ten minutes of the relay answering 503 to every segment (and to the status): a few lines, not one per segment', async () => {
  // the same root from the other side: the message carries the segment's number (`seg/41: 503`), so no two are
  // "the same error" and the repeat count never counts (test/batray_tv.test.js blesses "four different paths = four
  // lines"; over an outage that is a line a second)
  const { lines } = await gap(10, () => ({ ok: false, status: 503, json: async () => ({}) }));
  assert.ok(lines.length <= 12, `${lines.length} log lines in 10 min of one unchanged failure:\n  ${lines.slice(0, 5).join('\n  ')}`);
});

test('T1b the same 503s: the viewers get the 30 s repeats of the tv message, not one a second (round 8 noted it, unproven)', async () => {
  const { msgs } = await gap(10, () => ({ ok: false, status: 503, json: async () => ({}) }));
  assert.ok(msgs <= 24, `${msgs} tv messages in 10 min (retained and sent to every viewer): tvInfoDue's key holds the error text, and the text holds the segment number`);
});

test('T1 control: ten minutes of uploads that work write no error line', async () => {
  const { lines } = await gap(10, (p) => (p === 'status' ? { ok: true, status: 200, json: async () => ({ hits: 0, subs: 0, pullAgeS: null }) } : { ok: true, status: 200 }));
  assert.equal(lines.filter((l) => /failed|repeated/.test(l)).length, 0, lines.slice(0, 5).join('\n'));
});
