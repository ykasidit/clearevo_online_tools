// ClearEvo.com DICOM Viewer - review round 5 (geometry): in "See-through" a tap on the slice seen through the skin leaves it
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
// WHAT IS WRONG. Round 4 made the tap weigh the two layers as the shader blends them, but it weighs the 3D layer in
// front of the slice with the LAYER's opacity (PickOpt.a3) for every look. In "See-through" (the default look) the
// shader draws each boundary with glass_alpha(...) x a3 (vol.js kind 3: skin 0.16, bone 0.5 at the slider's middle),
// so at the default 100 % / 100 % the skin in front of the slice lets 84 % of the slice image through. pick_point
// (rust/dicom3d/src/lib.rs, the `slice_wins` test for a slice behind the 3D: `(1 - a3) * as_ > a3`) reads that skin as
// opaque (a3 = 1 -> 0 > 1, never true) and the tap goes to the skin crossing: the slice view jumps to the slice at the
// skin, the image under the finger was the current slice.
// WHO IT HURTS. Everyone in the default look with both layers at 100 %: where the slice shows through the skin (a
// ray that meets no bone first: the face, the neck; or anywhere once the "Layers" slider is turned down to see
// inside), a tap on the slice image moves the slice view to the slice at the skin.
// EXPECTED. The front layer counts with the opacity the shader gives it in that look (for See-through: what the
// boundaries crossed before the slice add up to, times a3); here the slice shows more, so the tap stays on it.
// Setup: phantom ball (water, 4 mm bone shell), look See-through with its "Layers" slider at 20 % (skin 0.05, bone
// 0.15: the slice gets about 65 % through), cut off, both layers at 100 %, default camera; the centre of the view
// meets the skin, the bone shell, then the current slice (the ball's middle). The same weighing hits the default
// level wherever only the skin lies in front of the slice.
import { H, openBall, setView, pixelAt, diff, evalJs, check, done, tap } from './opus_d3_r4_lib.mjs';

// the slice view's window by preset (the slice layer is windowed like it)
const preset = (j) => evalJs(`(() => { const p = document.getElementById('preset'); p.value = '${j}'; p.dispatchEvent(new Event('change')); return 1; })()`);

if (await openBall()) {
  await setView({ look: 'glass', cut: false, op3: 100, opS: 100 });
  await evalJs(`(() => { const r = document.getElementById('vLevel'); r.value = '200'; r.dispatchEvent(new Event('input')); return 1; })()`);
  // how much of the slice image reaches the eye at the centre: the water there drawn light (Lung window) and dark
  // (Angio window), everything else alike
  await preset(2); await setView({});
  const light = await pixelAt(0.5, 0.5);
  await preset(7); await setView({});
  const dark = await pixelAt(0.5, 0.5);
  const sl = (40 + 600 + 750) / 1500 - (40 - 300 + 300) / 600, through = diff(light, dark) / 3 / 255 / sl;
  check('setup: with the layers at 20 % most of the slice image shows through the 3D in front of it (over 60 %)',
    through > 0.6, JSON.stringify({ light, dark, through: through.toFixed(2) }));
  await preset(1); await setView({});
  const g = await evalJs(`(() => { const cv = document.getElementById('vcv').getBoundingClientRect();
    return { idx: ${H}.idx, look: ${H}.v3.looks[${H}.v3.look].key, level: ${H}.v3.level, op3: ${H}.v3.op3, opS: ${H}.v3.opS, x: cv.left + cv.width / 2, y: cv.top + cv.height / 2 }; })()`);
  check('setup: See-through, layers 20 %, both layers at 100 %', g.look === 'glass' && Math.abs(g.level - 0.2) < 0.01 && g.op3 === 1 && g.opS === 1, JSON.stringify(g));
  await tap(g.x, g.y);
  const after = await evalJs(`${H}.idx`);
  check('a tap on the slice image seen through the see-through skin stays on that slice', after === g.idx,
    `slice ${g.idx} -> ${after}: the tap went to the first see-through boundary (skin 5 %, bone 15 % at this slider), in front of the slice image that shows 64 %`);
}
done();
