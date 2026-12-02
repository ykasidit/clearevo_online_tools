// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): one dropped segment and the card says "slow upload" for the rest of the stream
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
// G7 (truthful text). tvUplinkNote: "queue >= 2 || dropped > 0" -> T.tvSlow: "slow upload: 0 segments waiting, N
// dropped (the newest picture goes first)". `dropped` is the count since the stream began and never goes back, so
// after one held-back segment (one history chunk burst on the share socket is enough, see G3) the reader's card and
// every viewer's card say "slow upload" for as long as the stream runs - hours later, with every segment going out
// at once. The words describe the present; the number describes the past.
// Here: 4.5 s of a busy share socket (segments dropped), then 70 s of clean uploads and 15 min on the page's clock.
import { connect, FAKE_RELAY, openReader, sleep } from './fable_r110_lib.mjs';

const CLOCK = `(() => { const real = performance.now.bind(performance); let off = 0; performance.now = () => real() + off; window.__skip = (ms) => { off += ms; }; })();`;
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await c.onNewDocument(CLOCK);
await openReader(c, '&n=slowforever');
const T = 'window.__batrayTest';
await c.evalJs(`${T}.startTv({ res: '1280x720' }).catch(() => {}); 1`);
for (let i = 0; i < 40 && !(await c.evalJs(`!!(${T}.tvState() && ${T}.tvState().segs >= 3)`)); i++) await sleep(500);
await c.evalJs(`window.__sock(/role=pub/).bufferedAmount = 200 * 1024; 1`); await sleep(4500);
await c.evalJs(`window.__sock(/role=pub/).bufferedAmount = 0; 1`); await sleep(2500);
const s0 = await c.evalJs(`({ st: ${T}.tvState(), stat: document.getElementById('tvStat').textContent })`);
c.check('setup: a busy share socket made the stream drop a segment, and the card says so', s0.st && s0.st.dropped >= 1 && /slow upload/.test(s0.stat), s0);
await sleep(70000);
await c.evalJs(`window.__skip(15 * 60000); 1`); await sleep(8000);
const s1 = await c.evalJs(`({ st: ${T}.tvState(), stat: document.getElementById('tvStat').textContent })`);
c.check('setup: nothing was dropped since and nothing waits', s1.st.dropped === s0.st.dropped && s1.st.uploading <= 1 && s1.st.segs > s0.st.segs + 60, s1.st);
c.check('70 s of clean uploads (15 min on the clock) later, the reader\'s card no longer says "slow upload"', !/slow upload/.test(s1.stat), s1.stat);
await c.evalJs(`${T}.stopTv('test'); 1`); await sleep(800);
c.done('fable r110r3 slow-forever test');
