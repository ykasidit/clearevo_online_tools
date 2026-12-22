// ClearEvo.com DICOM Viewer - review round 1, reviewer A: tap-to-slice picks the wrong slice on a gantry-tilted (sheared) stack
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
// WHAT IS WRONG. slicePick() finds the slice index of a patient point by projecting it on the stack's STEP direction
// (dot(P - first, dir) / gap). That is only right when the slices are stepped along their own normal. A CT scanned
// with gantry tilt (routine for head CT on many scanners: the gantry is tilted to spare the eyes) has tilted slices
// stepped along the table axis: the step is not the slice normal. A point that lies exactly ON slice 20, 60 mm down
// the image from its first row, projects 20 mm off along the step and is reported as slice 13; farther down the
// image the index leaves the stack and the tap falls back to slice 0 (or jumps to another series in "All series").
// placeSlice() and slicePlane() use the slice normal, so the 3D picture itself is right - only the tap is wrong.
// WHY IT MATTERS. "Tap the 3D view to go to that slice" is the feature; on a tilted head CT the 2D view jumps to a
// slice centimetres away from the spot under the finger, and the cyan frame confirms the wrong place.
// EXPECTED. A point on slice i (anywhere in its image) picks slice i: the index is the distance along the slice
// NORMAL divided by the step's length along that normal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, slicePos, slicePick } from '../../public/dicom/vol-logic.js';

// head CT, gantry tilt 20 degrees: rows run toward the back and DOWN (tilted), the table steps 3 mm along z
const T = (20 * Math.PI) / 180;
const h = { cols: 256, rows: 256, spacing: { r: 1, c: 1 }, thickness: 3, iop: [1, 0, 0, 0, Math.cos(T), -Math.sin(T)], frameUID: '1.2.3', modality: 'CT' };
const st = stackInfo({ ...h, ipp: [-128, -128, 0] }, { ...h, ipp: [-128, -128, 117] }, 40);
const onSlice = (i, c, r) => { const p = slicePos(st, i); return [p[0] + c * st.X[0] + r * st.Y[0], p[1] + c * st.X[1] + r * st.Y[1], p[2] + c * st.X[2] + r * st.Y[2]]; };

test('the tilted stack is a positioned stack whose step is not its normal', () => {
  assert.ok(st && st.positioned && st.oriented);
  assert.ok(Math.abs(st.dir[0] * st.N[0] + st.dir[1] * st.N[1] + st.dir[2] * st.N[2] - Math.cos(T)) < 1e-9);
});

test('a point on slice 20, 60 rows down the image, picks slice 20', () => {
  assert.deepEqual(slicePick([st], 0, onSlice(20, 128, 60)), { s: 0, i: 20 });
});

test('a point on slice 20 near the bottom of the image picks slice 20', () => {
  assert.deepEqual(slicePick([st], 0, onSlice(20, 128, 250)), { s: 0, i: 20 });
});
