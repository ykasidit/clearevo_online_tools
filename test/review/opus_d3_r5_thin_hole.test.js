// ClearEvo.com DICOM Viewer - review round 5 (geometry): a tap on a thin-slice series' own ground goes to another series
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
// WHAT IS WRONG. Round 4 made slice_pick (rust/dicom3d/src/lib.rs, k_of) count a point as inside a stack "only where
// the build drew it", but it works that out from EVERY used slice (the usual gap = the median of all used gaps, the
// neighbour = the next used slice), while the build (choose_slices) works from the CHOSEN slices: a stack finer than
// the voxel is thinned (one slice per voxel along it), and its usual gap and holes are judged on that thinned list.
// One missing file between two slices the build skips anyway is no hole for the build (the chosen gaps stay even,
// the neighbours cover it half way each), but slice_pick sees a gap of twice the usual one, calls it a hole and
// takes the point as outside the stack (more than 1.5 x the usual half from the slice beside a "hole"). In "All
// series" the tap then goes to the first other series that holds the point, though the current series is drawn there.
// WHO IT HURTS. "All series" on a scan whose thin-slice series (0.3-0.6 mm, thinned to the voxel) lacks one file and
// another series of the scan covers the same ground (the owner's head CT has 0.3 mm and 2 mm axial series over the
// same range): a tap on the thin series' own picture switches the slice view to the other series.
// EXPECTED. A point the build drew from the current series stays with it: the hole rule judged as choose_slices
// judges it (on the chosen slices, their usual gap and their neighbours).
// Setup: series A (the current one): 0.5 mm slices over 0..120 mm, the file at 60.5 mm missing; series B of the same
// scan: 2 mm slices at 41..79 mm; one "All series" volume of both on a 2 GB phone's budget (A is thinned to 1 mm),
// built as the page does (fable_d3_r1a_lib).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick, volumeBudget, readAllPositions, chooseSlices } from '../../public/dicom/vol-logic.js';
import { buildVolume, head, voxelAt } from './fable_d3_r1a_lib.mjs';

function stackOfLikeThePage(zs, extra) {
  const n = zs.length, h = (i) => head({ ipp: [0, 0, zs[i]], ...extra });
  const st = stackInfo(h(0), h(n - 1), n, h(1), h(n - 2));
  return readAllPositions(st, false) ? withPositions(st, zs.map((z) => [0, 0, z])) : st;
}
const ZA = [], ZB = [];
for (let k = 0; k <= 240; k++)
  if (k !== 121)
    ZA.push(k / 2);
for (let z = 41; z <= 79; z += 2)
  ZB.push(z);
const px = (hu) => new Int16Array(32 * 32).fill(1024 + hu);   // the lib's intercept is -1024

test('a tap where the thinned current series is drawn stays on that series, beside one missing file', () => {
  const A = stackOfLikeThePage(ZA, { thickness: 0.5 }), B = stackOfLikeThePage(ZB, { thickness: 2 });
  assert.ok(A && B, 'two stacks');
  const zs = [ZA, ZB], hu = [40, 500];
  const { grid, buf, range, chosen } = buildVolume([A, B], { budget: volumeBudget(2), pos: (s, i) => [0, 0, zs[s][i]], px: (s) => px(hu[s]) });
  const ch = chosen[0].list.map((i) => ZA[i]);
  assert.ok(ch.includes(60) && ch.includes(61) && !ch.includes(59.5), `setup: the build thins A to 1 mm (chosen ${ch.slice(115, 125)})`);
  assert.deepEqual(chooseSlices(grid, A).sides[ch.indexOf(60)], chooseSlices(grid, A).sides[ch.indexOf(30)],
    'setup: for the build the missing file is no hole (slice 60 covers as much as any other)');
  const P = [15, 15, 60.45];
  const v = buf.vol[voxelAt(grid, P)], want = Math.round((40 - range.lo) * 255 / (range.hi - range.lo));
  assert.ok(Math.abs(v - want) <= 1, `setup: the volume at z 60.45 holds series A's value (${v}, A's ${want})`);
  // (round 5 fix: the page passes the build's chosen slices and half a voxel, as here)
  const pick = slicePick([A, B], 0, P, chosen, grid.voxel / 2);
  const z = pick && zs[pick.s][pick.i];
  assert.deepEqual({ s: pick.s, z }, { s: 0, z: 60 },
    `the tap went to series ${pick.s === 0 ? 'A' : 'B'}'s slice at ${z} mm; series A, drawn there, holds a slice at 60 mm`);
});
