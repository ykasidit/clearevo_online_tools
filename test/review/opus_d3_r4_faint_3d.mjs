// ClearEvo.com DICOM Viewer - review round 4 (geometry): a faint 3D layer in front still takes the tap from the slice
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
// WHAT IS WRONG. The two layers' opacities are not weighed alike by the tap. The slice layer's opacity counts
// (pick_point lets it answer only from SLICE_HIDES, 50 %), the 3D layer's does not: app.js v3Tap passes no 3D
// opacity to pick_point (it only refuses a tap at exactly 0 %), and pick_point returns the 3D surface whenever it
// lies in front of the slice image (`s <= t` false), however faint that surface is drawn. With the 3D layer turned
// down to 20 % (to see the slice inside the head through the skin), the picture under the finger is the slice image
// (the skin is a light veil over it, vol.js addLayer(c3, uA3)), but a tap jumps to the slice of the skin in front.
// WHO IT HURTS. Anyone who lowers the 3D layer to look at the slice inside the body and taps the slice image: the
// slice view jumps to the edge of the body.
// EXPECTED. As for the slice layer: a 3D layer drawn under 50 % does not hide the opaque slice image behind it, so a
// tap there stays on the slice (the image under the finger).
// Setup: phantom ball, look Skin, cut off, 3D layer at 20 %, slice layer at 100 %, default camera; the centre of
// the view meets the ball's skin first, then the current slice (the ball's middle).
import { H, openBall, setView, pixelAt, diff, evalJs, check, done, tap } from './opus_d3_r4_lib.mjs';

if (await openBall()) {
  await setView({ look: 'skin', cut: false, op3: 0, opS: 100 });
  const slice = await pixelAt(0.5, 0.5);
  await setView({ op3: 100, opS: 0 });
  const skin = await pixelAt(0.5, 0.5);
  await setView({ op3: 20, opS: 100 });
  const both = await pixelAt(0.5, 0.5);
  check('setup: with the 3D layer at 20 % the centre is mostly the slice image (nearer the slice alone than the skin alone)',
    diff(both, slice) * 2 < diff(both, skin), JSON.stringify({ slice, skin, both }));
  const g = await evalJs(`(() => { const cv = document.getElementById('vcv').getBoundingClientRect();
    return { idx: ${H}.idx, x: cv.left + cv.width / 2, y: cv.top + cv.height / 2 }; })()`);
  await tap(g.x, g.y);
  const after = await evalJs(`${H}.idx`);
  check('a tap on the slice image seen through the faint 3D layer stays on that slice', after === g.idx,
    `slice ${g.idx} -> ${after}: the tap went to the skin drawn at 20 % in front of the opaque slice image`);
}
done();
