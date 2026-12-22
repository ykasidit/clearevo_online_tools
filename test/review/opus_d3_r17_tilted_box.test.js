// ClearEvo.com DICOM Viewer - review round 17 (reviewer Opus): Fly down's "outside the box" check misses a tilted box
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
// WHAT IS WRONG. Round 16 (1801e58) refuses Fly down for a chosen point "outside the box on view" (T.v3FlyOutside:
// "The aimed point is outside the box on view - tap Detail here first to build a box around it") with fly_reaches,
// which tests the point against box_span: the AXIS-ALIGNED span of the box's eight corners. The box is on the
// reference stack's own axes (plan_grid_in), so on a gantry-tilted head CT (or any oblique series) it is turned in the
// patient's frame and its span is larger than the box: corner wedges of the span hold no scan. A long press there
// (inside a Detail box: the press can land anywhere on the slice) passes the check; the flight comes down over the
// point, the turning point reaches it, and the shell pauses with "The aimed point is at the centre mark - drag to look
// around it" (after counting "the aimed point: N mm below" all the way) over a point the box on view does not hold:
// the very case round 16 meant to refuse. Here: a stack tilted 15 degrees about the left-right axis, the Detail box
// (80 mm) around the middle of the middle slice, a press on that slice 6 mm beyond the box's front face.
// WHO IT HURTS. The owner on his gantry-tilted head CT (the tilt round 16's opus_d3_r16_turn_past models), in a Detail
// box on the canal, pressing just beyond its front or back edge: he is told he is at the point and to look around it,
// in a box that holds nothing there. A 15 degree tilt makes a 9 mm band past each front / back face; an oblique
// (Poschl / Stenvers style) series a wider one.
// EXPECTED. A point the box on view does not hold is refused like one beside it: fly_reaches answers false for a
// point outside the box itself (in the box's own texture coordinates, as cam_inside does), true inside it.
// WHERE. rust/dicom3d/src/lib.rs fly_reaches (box_span instead of the box); public/dicom/app.js $('vFly').onclick.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, volumeBudget, detailRegion, planGridIn, slicePoint, slicePos, camTop, camMove, camInside, flyReaches } from '../../public/dicom/vol-logic.js';

// an axial stack tilted 15 degrees about the patient's left-right axis (as opus_d3_r16_turn_past.test.js)
const t = 15 * Math.PI / 180, X = [1, 0, 0], Y = [0, Math.cos(t), Math.sin(t)], n = 40;
const ipps = [...Array(n).keys()].map((i) => [-95, -95 * Math.cos(t), -60 + i * 3]);
const h = (ipp) => ({ cols: 128, rows: 128, spacing: { r: 1.5, c: 1.5 }, thickness: 3, iop: [...X, ...Y], ipp, frameUID: '1.2.3', modality: 'CT' });
const st = stackInfo(h(ipps[0]), h(ipps[n - 1]), n, h(ipps[1]), h(ipps[n - 2]));
const budget = volumeBudget(4);
// Detail here around the middle of the middle slice
const C = slicePoint(slicePos(st, 20), st.X, st.Y, st.dc, st.dr, 64, 64);
const grid = planGridIn([st], budget, detailRegion([st], budget, C));
// a point of the scan (the eye at it: cam_inside answers whether the box holds it)
const holds = (p) => camInside(grid, { target: p, dist: 0, yaw: 0, pitch: 0, pos: p });
// the box's edge along the slice's rows, and a press 6 mm (4 rows) beyond it on the same slice
let edge = 64;
while (holds(slicePoint(slicePos(st, 20), st.X, st.Y, st.dc, st.dr, 64, edge + 1))) edge++;
const P = slicePoint(slicePos(st, 20), st.X, st.Y, st.dc, st.dr, 64, edge + 4);

test('premise: a Detail box on the tilted stack, and a pressed point of the slice 6 mm beyond its front face', () => {
  assert.ok(st && st.oriented && grid, 'a Detail grid on the tilted stack');
  assert.ok(holds(C) && !holds(P), JSON.stringify({ C, P, edgeRow: edge }));
});

test('...the flight would come down over that point and pause at it', () => {
  // as v3FlyRun: camTop over the point, forward at a steady pace until the turning point reaches its height
  let cam = camTop(grid, { target: P, dist: 1, yaw: 0, pitch: 0, pos: P }), k = 0;
  while (cam.target[2] > P[2] && k++ < 5000) cam = camMove(grid, cam, 0, 0, 0.002);
  const off = Math.hypot(cam.target[0] - P[0], cam.target[1] - P[1], cam.target[2] - P[2]);
  assert.ok(off < 0.5, `the turning point ends ${off.toFixed(2)} mm from the point`);
});

test('Fly down refuses a chosen point the box on view does not hold (fly_reaches)', () => {
  assert.equal(flyReaches(grid, C), true, 'the box\'s own middle');
  assert.equal(flyReaches(grid, P), false,
    `fly_reaches says the flight reaches a point ${((edge + 4 - edge) * 1.5).toFixed(0)} mm beyond the box's face (${P.map((v) => v.toFixed(1))}): inside the box's axis-aligned span, outside the box`);
});
