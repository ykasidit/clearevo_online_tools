// ClearEvo.com DICOM Viewer - review round 6 (geometry): a tap on the slice image of a b1000 (second) image leaves it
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
// WHAT IS WRONG. A series with two (or more) images per position - diffusion b0 + b1000, dual echo, a series with a
// repeat - is one stack built from the FIRST image at each position (with_positions marks only that one "used").
// slice_pick (rust/dicom3d/src/lib.rs, k_of) answers only "used" images, and v3Tap (public/dicom/app.js) never tells
// it which image the person is on. So from a b1000 image every tap goes to a b0 image: even a tap on the slice layer,
// which draws the very b1000 image the person is looking at, switches the slice view to the b0 image at that place.
// WHO IT HURTS. The DWI series a doctor reads for a stroke: the finding is on b1000; a tap on the 3D to move through
// the head lands on b0 (where the stroke does not show) every time, and a tap on the image they see takes it away.
// EXPECTED. A tap on the slice layer keeps the image it draws; a tap elsewhere keeps the kind of image the person is
// on (the same rank among the images at a position: b1000 stays b1000).
// Setup: opus_d3_r6_gen.py "R6 DWI" (12 positions, instances 1-12 b0, 13-24 b1000), This series, see-through,
// both layers at 100 %, the slice view on a b1000 image; a tap where the slice layer is drawn in front.
import { H, load, drop, dataFiles, until, built, evalJs, check, done, tap, setView, sleep } from './opus_d3_r6_lib.mjs';

await load('this');
await drop(dataFiles('r6_dwi_'));
const ok = await until(`!!${H}.cur && ${H}.series().length === 1`) && await until(built, 60000);
check('setup: the DWI-like series opens and its 3D builds', ok);
if (ok) {
  await evalJs(`import('/dicom/vol-logic.js').then((m) => { window.__V = m; return 1; })`, true);
  // a b1000 image near the middle: instance 19 (index 18, position 6 of 12)
  await evalJs(`(() => { const s = document.getElementById('slice'); s.value = '18'; s.dispatchEvent(new Event('input')); return 1; })()`);
  await until(`${H}.idx === 18 && !!${H}.frame && ${H}.frame === ${H}.frame`);
  await sleep(600);
  await setView({ op3: 100, opS: 100 });
  // a screen point whose ray meets the slice image before anything else the 3D draws (the slice layer is in front)
  const c = await evalJs(`(() => { const v3 = ${H}.v3, V = window.__V, cv = document.getElementById('vcv'), r = cv.getBoundingClientRect();
    const st = v3.stacks.get(0), pl = ${H}.plane();
    return { used: Array.from(st.use), x: r.left + r.width / 2, y: r.top + r.height / 2, hasPlane: !!pl, idx: ${H}.idx,
      inst: ${H}.cur.instances[${H}.idx].instance }; })()`);
  check('setup: the stack uses only the first image at each position (b0), the slice view is on a b1000 image',
    c.used.slice(0, 12).every((u) => u === 1) && c.used.slice(12).every((u) => u === 0) && c.idx === 18 && c.hasPlane,
    JSON.stringify({ used: c.used.join(''), idx: c.idx }));
  await tap(c.x, c.y);
  const after = await evalJs(`${H}.idx`);
  check('a tap on the slice layer (the b1000 image the person looks at) keeps that image', after === 18,
    `index 18 (b1000, instance 19) -> ${after} (${after < 12 ? 'a b0 image' : 'b1000'}, instance ${after + 1})`);
}
done();
