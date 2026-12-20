// ClearEvo.com DICOM Viewer - review round 1, reviewer A: "All series" extrudes a section's end slice into ground nobody scanned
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

// WHAT IS WRONG. The coarse pass places a few slices of every stack with a thick slab ("reach": the slice stands in
// for its neighbours until they arrive). The slab of a stack's FIRST slice (always in the coarse pass; the last one
// too when its index falls on the coarse stride) also reaches outward, past the end of the stack, where that series has no slice at all. In "This series" the grid ends half a slice past the
// stack, so nothing shows. In "All series" the grid is larger than each section, and nothing ever overwrites those
// voxels: no nearer slice exists. The finished volume keeps a copy of the end slice, extruded by up to
// reach * spacing / 2 millimetres.
// MEASURED on the owner's demo head CT (series 4 axial 318 x 0.3 mm joined with the 2 mm axial, coronal and sagittal
// series, 256-wide grid): 739,070 voxels at skin level or above in 28 layers (8.4 mm) BELOW the lowest axial slice
// (z -621.5 mm), where a build without stand-ins leaves "no data". The top end is hidden there only because the
// coronal series happens to cover it.
// WHY IT MATTERS. The 3D view shows anatomy that was never scanned: a patient sees a longer neck stump, a doctor a
// flat-extruded slab that looks like tissue. A finished volume must hold only what a slice within half a slice
// spacing says.
// EXPECTED. After the build has placed every slice, a voxel farther than half a slice spacing (plus half a voxel)
// from every slice of every joined stack is "no data" (0) - the same volume as when every slice is placed with
// reach 1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, mergeSet } from '../../public/dicom/vol-logic.js';
import { buildVolume, voxelAt, head } from './fable_d3_r1a_lib.mjs';

// two sections of one CT scan, scanned in turn with a 16 mm gap between them: z 0..63 and z 80..143 (1 mm slices)
const A = stackInfo(head({ ipp: [0, 0, 0] }), head({ ipp: [0, 0, 63] }), 64);
const B = stackInfo(head({ ipp: [0, 0, 80] }), head({ ipp: [0, 0, 143] }), 64);
const TISSUE = new Uint16Array(32 * 32).fill(1064);   // 40 HU everywhere

test('All series: nothing is drawn in the gap between two sections (no slice within 6 mm)', () => {
  const stacks = [A, B];
  assert.deepEqual(mergeSet(stacks, 0, true), [0, 1], 'both sections join');
  const run = (order) => buildVolume(stacks, { pos: (s, i) => [0, 0, (s ? 80 : 0) + i], px: () => TISSUE, order });
  const v = run();
  // the voxel centred at z 77 mm: 3 mm below section B's first slice (80), 14 mm above section A's last (63)
  const at = voxelAt(v.grid, [16, 16, 76.6]);
  assert.ok(at >= 0);
  assert.equal(v.buf.vol[at], 0, `the voxel at z 77 mm holds ${v.buf.vol[at]} (tissue) though the nearest slice is 3 mm away and slices are 1 mm apart`);
});

test('All series: the finished volume does not depend on the coarse stand-ins', () => {
  const stacks = [A, B];
  const opt = { pos: (s, i) => [0, 0, (s ? 80 : 0) + i], px: () => TISSUE };
  const coarse = buildVolume(stacks, opt);
  const direct = buildVolume(stacks, { ...opt, order: (plan) => plan.map((e) => ({ ...e, reach: 1 })) });
  let differ = 0;
  for (let i = 0; i < coarse.buf.vol.length; i++) {
    if (coarse.buf.vol[i] !== direct.buf.vol[i])
      differ++;
  }
  assert.equal(differ, 0, `${differ} voxels of the finished volume hold a stand-in's value that no final slice wrote`);
});
