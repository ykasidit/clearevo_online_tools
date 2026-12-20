// ClearEvo.com DICOM Viewer - review round 4 (geometry): a tap in a series' hole goes to that series, not to the one drawn there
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
// WHAT IS WRONG. slice_pick (rust/dicom3d/src/lib.rs) takes a point as "within the current stack" when the nearest
// used slice is no farther than the stack's WIDEST gap (`bd <= st.max_gap`). For a stack with a hole (files missing
// from the CD, round 2), max_gap is the hole itself, so every point in the hole counts as the current series', and
// slice_pick never looks at the other series of the volume. But the build keeps the hole empty for this series
// (choose_slices gives each side of a hole only the usual half gap): in "All series" what is drawn in the hole comes
// from another series. A tap there shows the current series' slice at the edge of the hole, up to half the hole
// away from the tapped point, instead of the slice of the series that holds the point.
// WHO IT HURTS. "All series" on a scan where one series lacks some slices and another covers them: taps in that
// stretch land on the wrong series, several millimetres off.
// EXPECTED. A point the current stack does not cover (farther from its slices than the half gap its own build
// gives them) goes to the other series that holds it, as any point outside the current stack does.
// Setup: series A (the current one): slices at 0..44 and 55..99 mm, 1 mm apart (ten missing); series B of the same
// scan: 30..70 mm at 2 mm; one "All series" volume of both, built as the page does (fable_d3_r1a_lib).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick, volumeBudget, readAllPositions } from '../../public/dicom/vol-logic.js';
import { buildVolume, head, voxelAt } from './fable_d3_r1a_lib.mjs';

function stackOfLikeThePage(zs, extra) {
  const n = zs.length, h = (i) => head({ ipp: [0, 0, zs[i]], ...extra });
  const st = stackInfo(h(0), h(n - 1), n, h(1), h(n - 2));
  return readAllPositions(st, false) ? withPositions(st, zs.map((z) => [0, 0, z])) : st;
}
const ZA = [], ZB = [];
for (let z = 0; z < 100; z++)
  if (z < 45 || z >= 55)
    ZA.push(z);
for (let z = 30; z <= 70; z += 2)
  ZB.push(z);
const px = (hu) => new Int16Array(32 * 32).fill(1024 + hu);   // the lib's intercept is -1024

test('a tap in the current series\' hole goes to the series whose slice is drawn there', () => {
  const A = stackOfLikeThePage(ZA), B = stackOfLikeThePage(ZB, { thickness: 2 });
  assert.ok(A && B, 'two stacks');
  const zs = [ZA, ZB], hu = [40, 500];
  const { grid, buf, range } = buildVolume([A, B], { budget: volumeBudget(8), pos: (s, i) => [0, 0, zs[s][i]], px: (s) => px(hu[s]) });
  const P = [15, 15, 50];
  const v = buf.vol[voxelAt(grid, P)], want = Math.round((500 - range.lo) * 255 / (range.hi - range.lo));
  assert.ok(Math.abs(v - want) <= 1, `setup: the volume at z 50 holds series B's value (${v}, B's ${want})`);
  const pick = slicePick([A, B], 0, P);
  const z = pick && zs[pick.s][pick.i];
  assert.deepEqual({ s: pick.s, z }, { s: 1, z: 50 },
    `the tap went to series ${pick.s === 0 ? 'A' : 'B'}'s slice at ${z} mm, ${Math.abs(z - 50)} mm from the tapped point; series B, drawn there, holds a slice at 50 mm`);
});
