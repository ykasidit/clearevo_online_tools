// ClearEvo.com DICOM Viewer - review round 2, reviewer A (3D correctness): an uneven stack whose ends look even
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
// WHAT IS WRONG. stackInfo() decides "uneven" from two steps only: first -> second and second-to-last -> last,
// each against the average step, with a 25 % tolerance. A series whose spacing changes by less than that, or
// changes anywhere but at its two ends, passes as EVEN (round 1's fix reads every slice's position only for a stack
// flagged uneven, so it never runs here). The stack then carries one number for all slices: the average step.
//   1. "4 mm then 5 mm" (20 slices at 4 mm, 20 at 5 mm in one series; average 4.49 mm, both end steps within 25 %):
//      every slice is still placed at its own position, but with a slab of the AVERAGE spacing (2.24 mm half), so
//      the 5 mm part has 0.5 mm of nobody's ground between each pair of slices. finishVolume() clears every voxel
//      layer whose centre falls there: whole empty layers cut through the finished volume (a slit through the head,
//      drawn with two flat faces), and a tap goes by first + k * average step: 4 to 8 mm from the tapped point.
//   2. "ten slices missing in the middle" (slices 0..44 and 55..99 mm at 1 mm: files lost on the CD, or images
//      removed from the series; the ends advance by exactly the 1 mm the average nearly is): the hole stays empty,
//      which is right, but a tap on the first slice above the hole (z = 55 mm) shows the slice at 59 mm.
// The cyan slice marker uses the shown slice's own position, so after such a tap the marker visibly is not where
// the finger was.
// WHO IT HURTS. The owner or a doctor looking at a scan that is not perfectly regular: slits that are not in the
// data, and tap-to-slice (the link between the 3D and the slice view) off by several slices.
// EXPECTED. A stack is treated as even only when it IS even (every slice's position is in the index pass already
// used for a flagged stack; or the decoded positions could correct it): no voxel layer between the first and last
// slice of a gap-free stack is left without data, and a tap on a slice's own plane shows that slice.
// (Note for the fix: sending case 2 through withPositions() as it is would fill the 10 mm hole by stretching the
// two slices beside it - each slab takes half the distance to its neighbour. The hole is empty today; keep it so.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick, volumeBudget, readAllPositions } from '../../public/dicom/vol-logic.js';
import { buildVolume, head } from './fable_d3_r1a_lib.mjs';

// the stack as app.js stackOf() makes it for a file on this device (round-2 fix: readAllPositions - every position
// is read for a local file, not only for a stack flagged uneven)
function stackOfLikeThePage(zs) {
  const n = zs.length, h = (i) => head({ ipp: [0, 0, zs[i]] });
  const st = stackInfo(h(0), h(n - 1), n, h(1), h(n - 2));
  return readAllPositions(st, false) ? withPositions(st, zs.map((z) => [0, 0, z])) : st;
}
const TISSUE = new Int16Array(32 * 32).fill(1024 + 40);   // 40 HU (the lib's intercept is -1024)
const build = (st, zs) => buildVolume([st], { budget: volumeBudget(8), pos: (s, i) => [0, 0, zs[i]], px: () => TISSUE });

const A = [];
for (let i = 0; i < 20; i++)
  A.push(i * 4);
for (let i = 0; i < 20; i++)
  A.push(80 + i * 5);
const B = [];
for (let i = 0; i < 45; i++)
  B.push(i);
for (let i = 55; i < 100; i++)
  B.push(i);

test('4 mm then 5 mm in one series: no empty layer inside the finished volume', () => {
  const st = stackOfLikeThePage(A);
  assert.ok(st, 'a stack');
  const { grid, buf } = build(st, A);
  const { nx, ny, nz } = grid.dims, empty = [];
  for (let z = 0; z < nz; z++) {
    const zc = grid.origin[2] + (z + 0.5) * grid.vox[2];
    if (zc < A[0] || zc > A.at(-1))
      continue;
    let data = 0;
    for (let k = 0; k < nx * ny; k++)
      data += buf.vol[z * nx * ny + k] ? 1 : 0;
    if (!data)
      empty.push(`${zc.toFixed(1)} mm`);
  }
  assert.deepEqual(empty, [], `voxel layers with no data at all, between slices that are 5 mm apart (uneven flag: ${st.uneven}, slab from a ${st.gap.toFixed(2)} mm step)`);
});

test('4 mm then 5 mm in one series: a tap on a slice plane shows that slice', () => {
  const st = stackOfLikeThePage(A);
  const off = A.map((z, i) => ({ i, got: slicePick([st], 0, [5, 5, z]).i })).filter((x) => x.got !== x.i);
  assert.equal(off.length, 0, `${off.length} of ${A.length} slices: e.g. a tap at z = ${A[30]} mm (slice ${30}) shows slice ${slicePick([st], 0, [5, 5, A[30]]).i} at z = ${A[slicePick([st], 0, [5, 5, A[30]]).i]} mm`);
});

test('ten slices missing in the middle: a tap on a slice plane shows that slice', () => {
  const st = stackOfLikeThePage(B);
  const off = B.map((z, i) => ({ i, got: slicePick([st], 0, [5, 5, z]).i })).filter((x) => x.got !== x.i);
  const p = slicePick([st], 0, [5, 5, 55]).i;
  assert.equal(off.length, 0, `${off.length} of ${B.length} slices: e.g. a tap at z = 55 mm (slice 45) shows slice ${p} at z = ${B[p]} mm`);
});
