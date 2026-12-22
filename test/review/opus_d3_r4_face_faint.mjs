// ClearEvo.com DICOM Viewer - review round 4 (geometry): with the slice layer faint, a tap on the cut stays on the slice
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
// WHAT IS WRONG. With the cut on, the shader (vol.js, uKind 0) draws the cut face itself (the volume's own values,
// tinted) only while the slice layer is OFF: `if (viaFace && uSliceA <= 0.0 && v0 >= uFace)`. With the slice layer on
// at any opacity it marches on from the face to the look's surface. Its twin, the tap's pick_t (rust/dicom3d/src/
// lib.rs), applies the face rule whatever the slice layer's opacity (`if r.via_face && at(..) >= face`), and
// pick_point only lets the slice layer answer from SLICE_HIDES (50 %). So between 0 and 50 % the picture shows the
// Bone (or any surface whose level is above the face level, -500 HU) surface BEHIND the cut, through the faint slice
// image, while the tap answers "the cut face": slice_pick returns the current slice and nothing happens.
// WHO IT HURTS. The Bone look with the cut (on by default) and the slice layer turned down to see the bone behind
// it: a tap on the bone the user sees does not go to that bone's slice.
// EXPECTED. The tap answers with what the picture shows: the bone surface behind the cut, and its slice.
// Setup: phantom ball (water inside a bone shell), look Bone, cut on, slice layer at 30 %, default camera; the
// centre of the view is the water of the cut face, the bone shell's inner side lies behind it.
import { H, openBall, setView, pixelAt, diff, evalJs, check, done, tap } from './opus_d3_r4_lib.mjs';

if (await openBall()) {
  const g0 = await evalJs(`(() => { const V = window.__V, v3 = ${H}.v3, g = v3.grid, st = v3.stacks.get(0);
    const bone = v3.looks.find((l) => l.key === 'bone'), pl = ${H}.plane(), A = V.camMatrix(g, v3.cam);
    // the march with no face rule (a face level above every voxel): where the shader's march from the face ends
    const p = V.pickPoint(v3.buf.vol, g.dims, A, 0, 0, { kind: 'surface', level: bone.level, step: (g.voxel / g.radius) * 0.7,
      cut: true, plane: pl, persp: V.SWIM_PERSP, faceLevel: 2 });
    const k = p && V.slicePick([st], 0, V.texToPatient(g, p));
    const cv = document.getElementById('vcv').getBoundingClientRect();
    return { idx: ${H}.idx, behind: k && k.i, x: cv.left + cv.width / 2, y: cv.top + cv.height / 2 }; })()`);
  check('setup: behind the cut face at the centre lies the bone of another slice', g0.behind !== null && g0.behind !== g0.idx, JSON.stringify(g0));
  // the picture: with the slice layer off the face is drawn; at 30 % what the 3D layer adds is the bone, not the face
  await setView({ look: 'bone', cut: true, opS: 0, op3: 100 });
  const face = await pixelAt(0.5, 0.5);
  await setView({ opS: 30, op3: 100 });
  const on = await pixelAt(0.5, 0.5);
  await setView({ op3: 0 });
  const off = await pixelAt(0.5, 0.5);
  const bg = [7, 15, 24], drawn = on.map((v, k) => Math.round((v - off[k]) / 0.7 + bg[k]));
  check('setup: at 30 % the 3D layer at the centre is not the cut face (it is the surface behind it)', diff(drawn, face) > 60,
    JSON.stringify({ face, drawn3d: drawn }));
  await setView({ op3: 100 });
  // the centre where it is now (the control row can wrap anew when the look changes, and the canvas with it)
  const mid = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await tap(mid[0], mid[1]);
  const after = await evalJs(`${H}.idx`);
  check('a tap there goes to the slice of the bone the picture shows', after === g0.behind,
    `slice ${g0.idx} -> ${after}, the bone drawn there is on slice ${g0.behind}: pick_t answered the cut face the shader does not draw`);
  // control: the same tap with the cut off lands on the shell's near side, another slice (taps do reach the view)
  await setView({ cut: false });
  await tap(mid[0], mid[1]);
  const ctl = await evalJs(`${H}.idx`);
  check('control: with the cut off the same tap moves to another slice', ctl !== after, `${after} -> ${ctl}`);
}
done();
