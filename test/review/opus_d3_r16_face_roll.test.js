// ClearEvo.com DICOM Viewer - review round 16 (reviewer Opus): a long press on a near-axial slice that leans sideways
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
// WHAT IS WRONG. Since 9b70250, cam_face (rust/dicom3d/src/lib.rs) looks exactly along the slice's normal whenever the
// normal has any horizontal part at all (`h > 1e-9`), and the camera has no roll: looking along a direction that is not
// straight down, its yaw is FIXED by that horizontal part (y0 or y0 + pi); the picture's up can only be the better of
// those two. For an axial slice tilted about the patient's left-right axis (a gantry tilt: the round 15 test) that is
// right. For one that leans about the front-back axis - a patient's head a little rolled in the coil, the axial
// planned along the midline, or only float noise in Image Orientation (Patient), e.g. a normal of (0.0004, 0, 1) - the
// horizontal part points left or right and both poses put the patient's LEFT or RIGHT at the top of the picture: the 3D
// is drawn turned 90 degrees against the slice view, for a lean of a hundredth of a degree. Noise in both x and y gives
// any angle up to 90 depending on the digits. Before 9b70250 (`w[2].abs() > 0.99`: the image's up) it was upright.
// WHO IT HURTS. Anyone pressing on a brain / inner-ear MRI axial (they are rarely exactly 1\0\0\0\1\0) or a reformatted
// CT axial: "Aimed: the 3D faces this slice" and the 3D shows it a quarter turn round from the 2D view beside it; the
// owner and his doctor comparing the canal in the two pictures turn one of them in the head.
// EXPECTED. For a near-axial slice whose normal leans by up to 2 degrees in any direction: the picture's up within 20
// degrees of the image's up (as for an exact axial and for a gantry tilt), the eye within 2 degrees of the normal (a
// lean this small is invisible; looking straight down with the image's up is within it; 1e-6 deg of float slack).
// WHERE. rust/dicom3d/src/lib.rs cam_face: the two-pose branch is taken for any h > 1e-9; when neither pose's up is
// near the image's up (a lean the camera cannot follow without a roll) it should look straight along the head's axis
// with the image's up, as the h == 0 branch does.
// Setup: a CT-like stack of 40 slices, rows along the patient's back (Y = [0,1,0] leaned), columns along the left
// (X leaned), stepping along the normal; pressed at the middle of the middle slice, the eye above and below it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, planGrid, volumeBudget, camDefault, slicePoint, slicePos, camFace } from '../../public/dicom/vol-logic.js';

// view_rotation's rows (x right, y up, z toward the viewer), as rust/dicom3d/src/lib.rs computes them
const rot = (yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return [[cy, -sy, 0], [sp * sy, sp * cy, cp], [-cp * sy, -cp * cy, sp]]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const deg = (c) => Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;

function stack(X, Y) {
  const N = cross(X, Y), n = 40;
  const ipps = [...Array(n).keys()].map((i) => [-95 + N[0] * i * 3, -95 + N[1] * i * 3, -60 + N[2] * i * 3]);
  const h = (ipp) => ({ cols: 128, rows: 128, spacing: { r: 1.5, c: 1.5 }, thickness: 3, iop: [...X, ...Y], ipp, frameUID: '1.2.3', modality: 'MR' });
  const st = stackInfo(h(ipps[0]), h(ipps[n - 1]), n, h(ipps[1]), h(ipps[n - 2]));
  return { st, grid: planGrid([st], volumeBudget(4)) };
}
const r = (d) => d * Math.PI / 180;
const cases = [
  // rolled about the front-back axis (the columns lean toward the head)
  ['rolled 0.01 deg', [Math.cos(r(0.01)), 0, Math.sin(r(0.01))], [0, 1, 0]],
  ['rolled 0.5 deg', [Math.cos(r(0.5)), 0, Math.sin(r(0.5))], [0, 1, 0]],
  ['rolled 2 deg the other way', [Math.cos(r(2)), 0, -Math.sin(r(2))], [0, 1, 0]],
  // float noise in both directions, as Image Orientation (Patient) carries it
  ['noise 0.0003 / 0.0003', unit([1, 0, 0.0003]), unit([0, 1, 0.0003])],
  // a gantry-like lean with a little roll: the round 15 case plus a degree
  ['tilted 1 deg and rolled 1 deg', unit([Math.cos(r(1)), 0, Math.sin(r(1))]), unit([0, Math.cos(r(1)), Math.sin(r(1))])],
];
for (const [name, X0, Y0] of cases) {
  test(`a near-axial slice ${name}: the 3D faces it with the image's up on top`, () => {
    const X = unit(X0), Y = unit(cross(cross(X, Y0), X));
    const { st, grid } = stack(X, Y);
    assert.ok(st && st.positioned && st.oriented, 'setup: a positioned, oriented stack');
    const P = slicePoint(slicePos(st, 20), st.X, st.Y, st.dc, st.dr, 64, 64);
    const up = st.Y.map((v) => -v), bad = [];
    for (const pitch of [0.6, -0.6]) {
      const c0 = camDefault(grid, { yaw: -0.5, pitch, zoom: 1 });
      const c = camFace(grid, c0, P, st.N, up);
      assert.ok(c, 'setup: something to face');
      const R = rot(c.yaw, c.pitch);
      const off = deg(Math.abs(dot(R[2], st.N))), upOff = deg(dot(R[1], up));
      if (off > 2 + 1e-6 || upOff > 20) bad.push(`from ${pitch > 0 ? 'above' : 'below'}: the eye ${off.toFixed(2)} deg off the normal, the picture's up ${upOff.toFixed(1)} deg from the image's up (yaw ${c.yaw.toFixed(3)}, pitch ${c.pitch.toFixed(4)})`);
    }
    assert.deepEqual(bad, []);
  });
}
// the premise: the exact axial and the round 15 gantry tilt are upright (this file's cases are the rest)
test('premise: an exact axial and a 15 degree gantry tilt are faced upright', () => {
  for (const Y of [[0, 1, 0], [0, Math.cos(r(15)), Math.sin(r(15))]]) {
    const { st, grid } = stack([1, 0, 0], Y);
    const P = slicePoint(slicePos(st, 20), st.X, st.Y, st.dc, st.dr, 64, 64), up = st.Y.map((v) => -v);
    const c = camFace(grid, camDefault(grid, { yaw: -0.5, pitch: 0.6, zoom: 1 }), P, st.N, up);
    assert.ok(deg(dot(rot(c.yaw, c.pitch)[1], up)) < 1);
  }
});
