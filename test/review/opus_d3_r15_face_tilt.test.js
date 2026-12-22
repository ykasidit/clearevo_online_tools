// ClearEvo.com DICOM Viewer - review round 15 (reviewer Opus): a long press on a gantry-tilted axial slice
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
// WHAT IS WRONG. cam_face (rust/dicom3d/src/lib.rs, a2b8d55) decides the picture's up by `w[2].abs() > 0.99` (the
// slice within 8.1 degrees of axial): inside it the yaw comes from the image's up and the eye is NOT turned to face the
// slice - it is off the slice's normal by twice the tilt (16 degrees at 8 degrees); outside it the eye faces the slice,
// but the picture's up is the head's top projected on the slice, which for a near-axial slice is the BACK of the head:
// the slice is drawn upside down against the 2D view (turned 180 degrees from the side the 2D view looks from, flipped
// top to bottom from the other). Between a tilt of 8 and 9 degrees the picture jumps by 180 degrees. Head CT is often
// taken with a gantry tilt of 10-25 degrees (to keep the eyes' lenses out of the beam), and brain MRI axials are often
// laid along the AC-PC line, 10-20 degrees off the scanner's axis: the head scans the owner aims at.
// WHO IT HURTS. The owner and his doctor pressing on the canal in a tilted axial slice: "the 3D faces this slice"
// (T.v3Aimed), but the 3D shows that slice upside down beside the 2D one (face at the bottom), or seen 10-16 degrees
// askew; comparing the two pictures means turning one in the head.
// EXPECTED. For an axial slice tilted 0-25 degrees, seen from either side: the eye looks along the slice's normal (within
// 2 degrees) and the picture's up is the image's up (within 20 degrees), as for an untilted slice.
// WHERE. rust/dicom3d/src/lib.rs cam_face (the yaw / pitch it can give; a pitch past 90 degrees or a roll would be
// needed to face a tilted slice with the image's up on top).
// Setup: a CT stack tilted about the patient's left-right axis (X = [1,0,0], Y = [0, cos t, sin t]), slices stepping
// along z, the eye on each side of the slice; the point pressed is the middle of the middle slice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, planGrid, volumeBudget, camDefault, slicePoint, slicePos, camFace } from '../../public/dicom/vol-logic.js';

// view_rotation's rows (x right, y up, z toward the viewer), as rust/dicom3d/src/lib.rs computes them
const rot = (yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return [[cy, -sy, 0], [sp * sy, sp * cy, cp], [-cp * sy, -cp * cy, sp]]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const deg = (c) => Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;

function tilted(tdeg) {
  const t = tdeg * Math.PI / 180, X = [1, 0, 0], Y = [0, Math.cos(t), Math.sin(t)], n = 40;
  const ipps = [...Array(n).keys()].map((i) => [-95, -95 * Math.cos(t), -60 + i * 3]);
  const h = (ipp) => ({ cols: 128, rows: 128, spacing: { r: 1.5, c: 1.5 }, thickness: 3, iop: [...X, ...Y], ipp, frameUID: '1.2.3', modality: 'CT' });
  const st = stackInfo(h(ipps[0]), h(ipps[n - 1]), n, h(ipps[1]), h(ipps[n - 2]));
  return { st, grid: planGrid([st], volumeBudget(4)) };
}

for (const tdeg of [0, 5, 8, 12, 15, 20, 25]) {
  test(`an axial slice tilted ${tdeg} degrees: the eye faces it with the image's up on top, from either side`, () => {
    const { st, grid } = tilted(tdeg);
    assert.ok(st && st.positioned && st.oriented, 'setup: a positioned, oriented stack');
    const P = slicePoint(slicePos(st, 20), st.X, st.Y, st.dc, st.dr, 64, 64);
    const up = st.Y.map((v) => -v), bad = [];
    for (const pitch of [0.6, -0.6]) {
      const c0 = camDefault(grid, { yaw: -0.5, pitch, zoom: 1 });
      const side = dot(st.N, c0.pos.map((v, i) => v - P[i])) > 0 ? 'the normal\'s side' : 'the other side';
      const c = camFace(grid, c0, P, st.N, up);
      assert.ok(c, 'setup: something to face');
      const r = rot(c.yaw, c.pitch);
      const off = deg(Math.abs(dot(r[2], st.N))), upOff = deg(dot(r[1], up));
      if (off > 2 || upOff > 20) bad.push(`from ${side}: the eye ${off.toFixed(1)} deg off the slice's normal, the picture's up ${upOff.toFixed(1)} deg from the image's up`);
    }
    assert.deepEqual(bad, []);
  });
}
