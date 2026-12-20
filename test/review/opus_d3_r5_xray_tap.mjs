// ClearEvo.com DICOM Viewer - review round 5 (geometry): over a faint X-ray, a tap on the slice image leaves the slice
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
// WHAT IS WRONG. For a projection (X-ray, Brightest) the slice lies over the 3D, and pick_point (rust/dicom3d/src/
// lib.rs, `slice_wins` with `slice_front`: `as_ >= (1 - as_) * a3`) weighs the projection behind it as if the 3D
// layer drew it at its full layer opacity a3. The shader draws a projection with g x a3 (vol.js kinds 1 / 2: g =
// the brightness or the X-ray's 1 - exp(-mu ...), mostly far under 1: a whole head is a light grey film). With the
// slice layer at 40 % over an X-ray at 100 %, the picture under the finger is mostly the slice image, but 0.4 <
// 0.6 x 1, so the tap goes to the brightest voxel along the ray and the slice view jumps away from the tapped slice.
// WHO IT HURTS. Anyone in X-ray (or Brightest over soft tissue) who turns the slice layer down a little and taps the
// slice image: the slice view moves to the slice of a bone somewhere along the ray.
// EXPECTED. The projection counts with the opacity the shader gives it there (g x a3); where the slice shows more,
// the tap stays on the slice.
// Setup: phantom ball (water, 4 mm bone shell), look X-ray at its default level, 3D layer at 100 %, slice layer at
// 40 %, default camera; the centre of the view, on the current slice (the ball's middle).
import { H, openBall, setView, pixelAt, evalJs, check, done, tap } from './opus_d3_r4_lib.mjs';

if (await openBall()) {
  const BG = [0.027 * 255, 0.059 * 255, 0.094 * 255];
  await setView({ look: 'xray', cut: false, op3: 100, opS: 0 });
  const xr = await pixelAt(0.5, 0.5);
  // the X-ray's own opacity at the centre: its colour (0.96, 0.97, 1) over the background
  const g = (xr[2] - BG[2]) / (255 - BG[2]);
  await setView({ op3: 100, opS: 40 });
  check('setup: at the centre the slice layer (40 %) shows more than the X-ray behind it (60 % of its opacity there)',
    0.4 > 0.6 * g, JSON.stringify({ xr, g: g.toFixed(3) }));
  const s = await evalJs(`(() => { const cv = document.getElementById('vcv').getBoundingClientRect();
    return { idx: ${H}.idx, look: ${H}.v3.looks[${H}.v3.look].key, op3: ${H}.v3.op3, opS: ${H}.v3.opS, x: cv.left + cv.width / 2, y: cv.top + cv.height / 2 }; })()`);
  check('setup: X-ray, 3D layer 100 %, slice layer 40 %', s.look === 'xray' && s.op3 === 1 && Math.abs(s.opS - 0.4) < 1e-9, JSON.stringify(s));
  await tap(s.x, s.y);
  const after = await evalJs(`${H}.idx`);
  check('a tap on the slice image over the faint X-ray stays on that slice', after === s.idx,
    `slice ${s.idx} -> ${after}: the tap went to the brightest voxel behind the slice, the X-ray drawn there at ${Math.round(g * 100)} %`);
}
done();
