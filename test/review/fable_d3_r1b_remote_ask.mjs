// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): one "Build 3D" on a streamed CD lets every later build download without asking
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
// WHAT IS WRONG: on a remote CD (#load=, HTTP Range) the panel asks first: "The 3D view reads N slices of this
// scan from the server (about X MB). [Build 3D]". The answer is stored as v3.confirmed = true for the whole CD.
// After that ONE yes (for N slices, X MB of one series):
//   - choosing "All series" downloads every series that joins, with no question - on the 1.2 GB demo CD that is
//     1667 slices of 10 series where the question had been about 714 slices of one;
//   - every series switch, and switching 3D off and on, downloads the series again, no question.
// The numbers the person agreed to are no longer the numbers being downloaded.
// WHO IT HURTS: the patient on mobile data (the reason the question exists).
// EXPECTED: a build that needs more from the server than the person agreed to asks again with its own numbers
// (at the least "All series").
// Needs the Range server of fable_d3_r1b_run.sh (fable_d3_r1b_serve.py: /__data/r1b_vol.zip, /__stats).
import { connect, H, built, BASE, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const stats = async () => (await fetch(`${BASE}/__stats`)).json();
const box = () => c.evalJs(`(() => ({ msg: document.getElementById('vMsg').hidden ? null : document.getElementById('vMsgTxt').textContent, go: !document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden,
  plan: ${H}.v3.plan.length, done: ${H}.v3.done, set: ${H}.v3.set.length, job: !!${H}.v3.job }))()`);
await c.load(1440, 900, false, {}, '#load=/__data/r1b_vol.zip');
await c.until(`${H}.series().length === 3 && !document.getElementById('slice').disabled`, 30000);
await c.pickSeries('VOL sagittal');
await c.until(`!document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden`, 10000);
const ask = await box();
c.check('setup: a streamed CD asks before the first build, naming the slice count', ask.go && /30 slices/.test(ask.msg || ''), JSON.stringify(ask));
await c.evalJs(`document.getElementById('vGo').click()`);
await c.until(built, 30000);
await sleep(500);
const s0 = await stats();
// now "All series": 90 slices of three series where the person agreed to 30 of one
await c.evalJs(`(() => { const s = document.getElementById('vSrc'); s.value = 'all'; s.dispatchEvent(new Event('change')); return 1; })()`);
await c.until(`${H}.v3.plan.length > 30 || (!document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden)`, 10000);
await sleep(2500);
const all = await box(), s1 = await stats();
c.check('"All series" (3x the slices agreed to) asks again before it downloads', all.go && all.done === 0, JSON.stringify(all));
c.check('no slice of the other series left the server before a second yes', s1.bytes - s0.bytes < 100000, `${s1.bytes - s0.bytes} bytes in ${s1.ranges - s0.ranges} range requests after choosing All series`);
c.finish();
