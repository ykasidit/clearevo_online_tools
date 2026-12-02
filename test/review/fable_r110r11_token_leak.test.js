// BatRay by ClearEvo.com - review 0.9.110 (Fable, round 11), U1: a failed status check puts the stream's upload token into the log, the card and the `tv` message every viewer gets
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
// tv.js: the status poll calls j(`tv/<id>/status?token=<token>`), and j() names its whole path - query included - in
// the error of an HTTP failure. poll() hands that to uploadFailed(), which logs it and makes it state.error; app.js
// publishTv() sends tvInfo(state) - its `error` is state.error - to every viewer (retained in the room's tv slot) and
// renderTv() prints it on the card. The token is what the relay asks for on PUT init.mp4 / seg and on DELETE: whoever
// reads it can end the stream or put its own picture on the TV. 0.9.110's rule is that a viewer cannot stop a stream
// started on the reader, or another viewer's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TvStream } from '../../public/batray/tv.js';
import { tvInfo } from '../../public/batray/tv-logic.js';

const TOKEN = 'S3cretUploadTokenAbCdEf0123456789';

/** A live stream whose status check gets `res` from the relay; returns what left the stream object. */
async function statusAnswer(res) {
  const lines = []; let state = null;
  const t = new TvStream({ log: (l) => lines.push(l), onState: (st) => { state = st; } });
  t.id = 'tvid0000000000000000AB'; t.token = TOKEN; t.initSent = true; t.state.live = true; t.state.id = t.id;
  globalThis.fetch = async () => res;
  try { await t.poll(); t.emit(); } finally { delete globalThis.fetch; t.ac.abort(); }
  return { lines, state, info: tvInfo(state, { by: 'reader', pack: 'm-00' }) };
}
const http = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });

test('U1 the relay answers 503 to the status check: the tv message for the viewers does not carry the upload token', async () => {
  const { info } = await statusAnswer(http(503));
  assert.ok(info.on, 'setup: the stream is on');
  assert.ok(info.error, 'setup: the viewers are told of an error');
  assert.ok(!info.error.includes(TOKEN), `the tv message every viewer gets (retained in the room) says: ${JSON.stringify(info.error)}`);
});

test('U1 the same failure: the log line (stored, and uploaded every 15 min while the debug log is on) does not carry the token', async () => {
  const { lines } = await statusAnswer(http(429, { error: 'too many' }));
  assert.ok(lines.length >= 1, 'setup: the failure is logged');
  assert.ok(!lines.join('\n').includes(TOKEN), `log: ${lines.join(' | ')}`);
});

test('U1 the same failure: the error on the card (state.error) does not carry the token', async () => {
  const { state } = await statusAnswer(http(500));
  assert.ok(state.error, 'setup: an error is shown');
  assert.ok(!state.error.includes(TOKEN), `card: ${state.error}`);
});

test('U1 control: a status check that works says nothing; a network failure names no token', async () => {
  const ok = await statusAnswer(http(200, { hits: 0, subs: 0, pullAgeS: null }));
  assert.equal(ok.state.error, null); assert.equal(ok.lines.length, 0);
  const lines = []; let state = null;
  const t = new TvStream({ log: (l) => lines.push(l), onState: (st) => { state = st; } });
  t.id = 'tvid'; t.token = TOKEN; t.state.live = true; t.state.id = 'tvid';
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  try { await t.poll(); t.emit(); } finally { delete globalThis.fetch; t.ac.abort(); }
  assert.ok(state.error && !state.error.includes(TOKEN) && !lines.join('\n').includes(TOKEN));
});
