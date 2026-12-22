// ClearEvo.com DICOM Viewer - review round 2 (reviewer B) of the 3D panel: slices lost to a network blip are final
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
// WHAT IS WRONG: v3Decode() turns a failed read into null and the build loop marks that slice placed. When the
// connection drops in the middle of a streamed build, every remaining slice fails in a moment, the build ends
// as if complete and the panel shows a head with a slab missing under "N slices could not be read". The slices
// count as done, so nothing ever reads them again: no Continue / retry is offered, and when the network is back
// the only way is to know that 3D off / on (or a series switch) rebuilds - which downloads the WHOLE series
// again, the slices that had arrived included.
// WHO IT HURTS: the patient on a phone (a tunnel, a lift, Wi-Fi to mobile hand-over) half-way through a build
// of tens to hundreds of MB; the megabytes already paid for are thrown away to get the missing slices.
// EXPECTED: a slice that failed to READ (as opposed to one that cannot be decoded) stays unplaced; the panel
// says how many are missing and offers to try again (the Continue path already reads only what is not placed).
// Needs fable_d3_r2b_run.sh (fable_d3_r2b_serve.py: /__data/r2b_even.zip, /__set?delay=&fail=).
import { connect, H, BASE, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const set = async (q) => (await fetch(`${BASE}/__set?${q}`)).json();
const box = async () => JSON.parse(await c.evalJs(`JSON.stringify({ msg: document.getElementById('vMsg').hidden ? null : document.getElementById('vMsgTxt').textContent, go: !document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden,
  info: document.getElementById('vInfo').textContent.replace(/\\n/g, ' | '), plan: ${H}.v3.plan.length, done: ${H}.v3.done, skipped: ${H}.v3.skipped, job: !!${H}.v3.job })`));
await set('delay=0&fail=0');
await c.load(1440, 900, false, {}, '#load=/__data/r2b_even.zip');
await c.until(`${H}.series().length === 1 && !document.getElementById('slice').disabled`, 30000);
await c.until(`!document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden`, 10000);
await sleep(3000);
await set('delay=60');
await c.evalJs(`document.getElementById('vGo').click()`);
await c.until(`${H}.v3.done >= 10`, 30000);
await set('fail=1');   // the network goes: every range read answers 503
await c.until(`!${H}.v3.job`, 30000);
await sleep(500);
const lost = await box();
await set('delay=0&fail=0');   // and comes back
await sleep(1000);
const back = await box();
// (round-2 fix: a failed read is no longer counted as done/skipped - it stays to be read again)
c.check('setup: the connection dropped mid-build and slices were lost', (lost.skipped > 0 || lost.done < lost.plan) && lost.done > 0, JSON.stringify(lost));
c.check('the panel offers a way to read the missing slices (a retry / Continue button)', back.go, JSON.stringify(back));
if (back.go) {
  await c.evalJs(`document.getElementById('vGo').click()`);
  await c.until(`!${H}.v3.job`, 30000);
}
const end = await box();
c.check('after the retry no slice is missing', end.skipped === 0 && !/could not be read/.test(end.info), JSON.stringify(end));
await set('delay=0&fail=0');
c.finish();
