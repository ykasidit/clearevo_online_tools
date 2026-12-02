// BatRay by ClearEvo.com - review test (Fable, round 10 of 0.9.110): a viewer request the reader answered is logged as "ignored (too many, or not readable with the room key)"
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
// S1. Round 9 (R2) summarises the log lines of requests the reader refuses or answers without changing anything
// (tvRequest: `reqDropLog(tvReqAnsLog, ...)`, with " - ignored" cut off the first three lines). reqDropLog is the
// helper for requests that were DROPPED: after its first three lines its summary reads
//   "tv: N more viewer requests ignored in the last M min (too many, or not readable with the room key)".
// For this caller that sentence is false: the request was read, decrypted, valid, and ANSWERED (the asker got its
// "off" and made the stream on its own phone). A reader with "Viewers may start the TV stream" unticked - one page
// load runs for weeks - writes its first three refusals truthfully and every later one as "ignored ... too many, or
// not readable with the room key". The log is what the owner debugs from: it then says honest viewers were dropped
// as a flood or held a wrong key, when each was answered.
// Here: the box is off; three viewers ask (three true lines); 61 s later a fourth asks. It is answered - and logged
// as ignored. Control FOURTH=0 (no fourth request) passes. Takes ~70 s (the summary's own minute).
import { connect, FAKE_RELAY, openReader, sleep } from './fable_r110_lib.mjs';

const FOURTH = process.env.FOURTH !== '0';
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openReader(c, `&n=r10anslog&run=${Date.now()}`);
await c.evalJs(`(() => { const b = document.getElementById('tvViewers'); if (b.checked) b.click(); return 1; })()`); await sleep(200);
c.check('setup: the reader has switched viewer requests off', (await c.evalJs(`localStorage.getItem('batray_tv_viewers')`)) === '0');
const ask = (n) => c.evalJs(`(async () => { window.__sock(/role=pub/).push({ type: 'req', from: 'viewer${n}', b: await window.__enc({ k: 'tv-req', p: { id: '*', name: '*' }, t: Date.now(), v: { act: 'start', nonce: 'r10n${n}' } }) }); return 1; })()`);
const answerTo = (n) => c.evalJs(`(async () => { const m = window.__wsSent.filter((x) => x.type === 'd' && x.to === 'viewer${n}'); if (!m.length) return null; return (await window.__dec(m[m.length - 1].b)).v; })()`);
for (let n = 1; n <= 3; n++) { await ask(n); await sleep(300); }
await sleep(500);
const first = await c.logs('/^.*tv: a viewer request to start the TV stream -> refuse \\(off\\)$/');
c.check('setup: the first three refusals are logged as what they were', first.length === 3, await c.logs('/tv: .*viewer request/'));
if (FOURTH) {
  await sleep(61000);                                                        // an hour or a week later on a real reader; the summary needs its minute
  await ask(4); await sleep(800);
  const a = await answerTo(4);
  c.check('setup: the fourth viewer was answered ("off": viewers may not start it there)', !!a && a.nonce === 'r10n4' && a.why === 'off' && a.on === false, a);
}
const ignored = await c.logs('/tv: .*viewer requests? .*ignored/');
c.check('a request the reader answered is not logged as "ignored (too many, or not readable with the room key)"', ignored.length === 0, ignored.map((l) => l.slice(13)));
await c.evalJs(`localStorage.removeItem('batray_tv_viewers'); 1`);
c.done('fable r110r10 answered-logged-ignored test');
