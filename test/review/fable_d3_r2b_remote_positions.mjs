// ClearEvo.com DICOM Viewer - review round 2 (reviewer B) of the 3D panel: a streamed uneven series is read before the question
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
// WHAT IS WRONG: on a remote CD (#load=, HTTP Range) the panel promises to ask before it reads ("The 3D view reads
// N slices of this scan from the server (about X MB). [Build 3D]"). For a series whose slices are not evenly
// spaced (the two-thickness head protocol), stackOf() first reads the header of EVERY slice - zipData() takes
// 128 KB per header - under "Reading slice positions: d of n", and only then asks. On the phantom (60 slices of
// 512x512, 31 MB) that is 60 x 128 KB = 7.9 MB from the server before the question; on a 300-slice head CT it
// would be about 39 MB. The question then names 30 MB as if nothing had been read yet.
// WHO IT HURTS: the patient on mobile data (the reason the question exists): megabytes leave the server for a
// 3D view nobody has agreed to yet, and the figure in the question is not the whole cost.
// EXPECTED: over HTTP the per-slice position read waits for the same yes (or the question comes first and
// counts it); before the yes the 3D panel costs no more than the few headers an even series needs (~0.5 MB).
// Needs fable_d3_r2b_run.sh (fable_d3_r2b_serve.py: /__data/r2b_gap.zip, r2b_even.zip, /__stats, /__reset).
import { connect, H, BASE, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const stats = async () => (await fetch(`${BASE}/__stats`)).json();
await fetch(`${BASE}/__set?delay=0&fail=0`);
// bytes the page pulls for one open, up to the moment the panel asks (3D on) or the viewer is idle (3D off)
async function opened(zip, on) {
  await fetch(`${BASE}/__reset`);
  await c.load(1440, 900, false, { ce_3d: on }, `#load=/__data/${zip}`);
  await c.until(`${H}.series().length === 1 && !document.getElementById('slice').disabled`, 60000);
  if (on === '1')
    await c.until(`!document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden`, 60000);
  await sleep(4000);
  const msg = await c.evalJs(`document.getElementById('vMsg').hidden ? '' : document.getElementById('vMsgTxt').textContent`);
  return { bytes: (await stats()).bytes, msg, done: await c.evalJs(`${H}.v3.done`) };
}
const evenOff = await opened('r2b_even.zip', '0'), evenOn = await opened('r2b_even.zip', '1');
const gapOff = await opened('r2b_gap.zip', '0'), gapOn = await opened('r2b_gap.zip', '1');
const mb = (b) => (b / 1048576).toFixed(2);
// (round-2 fix: the first question is about the 60 files' headers, the slices are asked about after)
c.check('setup: the uneven streamed series ends at the question, nothing built', /60 (slices|files)/.test(gapOn.msg) && gapOn.done === 0, JSON.stringify(gapOn));
c.check('setup: an evenly spaced streamed series costs under 1 MB for 3D before the question', evenOn.bytes - evenOff.bytes < 1048576,
  `${mb(evenOn.bytes - evenOff.bytes)} MB more than with 3D off`);
c.check('an UNEVEN streamed series costs under 1 MB for 3D before the question', gapOn.bytes - gapOff.bytes < 1048576,
  `${mb(gapOn.bytes - gapOff.bytes)} MB more than with 3D off were read from the server before "Build 3D" was offered; the question says "${gapOn.msg}"`);
c.finish();
