// BatRay by ClearEvo.com - review test (Fable, round 9 of 0.9.110): valid requests that alternate start / stop each get a log line and an answer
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
// R2. Round 2 (F4) capped what a socket WITHOUT the room key can do to the reader's log: 5 requests per sender per
// 10 s are read, undecryptable ones are counted, not logged. A request that decrypts - from anyone holding the share
// link, and the how-to and the empty card publish the owner's own live link - goes on to tvRequest(), where the
// only spacing is tvReqDecision's "a repeat of the SAME act within 2 s is ignored". Alternating start, stop, start,
// stop is never a repeat, so every admitted request is handled: one log line ("tv: a viewer asked to start the TV
// stream -> refuse (off)") and one `tv` answer broadcast to the whole room, each. The gate is per sender and a
// sender is a socket: every new socket has a fresh 5, up to 64 senders per 10 s window = 32 handled requests a
// second. With the reader's box "Viewers may start the TV stream" switched OFF (the owner said no) that is still
// 32 log lines and 32 room messages a second: the 4,000-line log is gone in two minutes and the stored debug log
// (uploaded every 15 min) grows by the same lines - "never a line per message on an attacker-reachable path".
// Here: the box is off, 12 senders send 5 valid requests each (start / stop alternating) within about a second.
// Control SENDERS=1 (5 requests, as a person tapping might make) passes.
import { connect, FAKE_RELAY, openReader, sleep } from './fable_r110_lib.mjs';

const SENDERS = +(process.env.SENDERS || 12), MAX_LINES = 20;
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openReader(c, `&n=r9flood&run=${Date.now()}`);
await c.evalJs(`(() => { const b = document.getElementById('tvViewers'); if (b.checked) b.click(); return 1; })()`); await sleep(200);
const off = await c.evalJs(`localStorage.getItem('batray_tv_viewers')`);
c.check('setup: the reader has switched viewer requests off', off === '0', off);
const before = (await c.logs('/tv: a viewer asked/')).length, ansBefore = (await c.evalJs(`window.__tvAnswers()`)).length;
await c.evalJs(`(async () => {
  const s = window.__sock(/role=pub/);
  for (let n = 0; n < ${SENDERS}; n++) for (let i = 0; i < 5; i++) {
    const v = { act: i % 2 ? 'stop' : 'start', nonce: 'n' + n + 'x' + i, ...(i % 2 ? { of: 'n' + n + 'x' + (i - 1) } : {}) };
    s.push({ type: 'req', from: 'viewer' + n, b: await window.__enc({ k: 'tv-req', p: { id: '*', name: '*' }, t: Date.now(), v }) });
  }
  return 1; })()`);
await sleep(2500);
const lines = (await c.logs('/tv: a viewer asked/')).length - before, answers = (await c.evalJs(`window.__tvAnswers()`)).length - ansBefore;
const total = SENDERS * 5;
c.check(`${total} valid start / stop requests in a second, viewer requests switched off: at most ${MAX_LINES} log lines (the first few, then a count)`, lines <= MAX_LINES, { lines, answers, total });
c.check(`... and at most ${MAX_LINES} answers broadcast to the room`, answers <= MAX_LINES, { lines, answers, total });
c.check('no TV stream was started', (await c.evalJs(`window.__tvPosts`)) === 0, await c.evalJs(`window.__tvPosts`));
await c.evalJs(`localStorage.removeItem('batray_tv_viewers'); 1`);
c.done('fable r110r9 req-alternate-flood test');
