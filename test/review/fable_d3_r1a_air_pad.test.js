// ClearEvo.com DICOM Viewer - review round 1, reviewer A: real air stored as -1024 HU keeps a stand-in's tissue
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
// WHAT IS WRONG. placeSlice() treats every pixel at or below -1024 HU as padding and does not touch the voxel. But
// -1024 is also what REAL air reads on most CT scanners: stored values are unsigned with intercept -1024, air is
// about -1000 HU with noise, and everything below -1024 is clipped to exactly -1024. On the owner's demo head CT
// 13 % of ALL pixels of the main axial series (series 4, sharp kernel) are exactly -1024 - scattered through the
// air around the head, not a padding border. Such a voxel is skipped by its own (nearest) slice, so it keeps what
// a coarse stand-in wrote there earlier - a slice up to reach * spacing / 2 away. Where the stand-in had tissue
// (the head's outline differs between slices) the finished volume shows tissue in air.
// MEASURED on the demo CT, "This series", 256-wide grid: 171,878 voxels of the finished volume hold a stand-in's
// value instead of their own slice's; 736 of them are at skin level or above where the own slice says air. With a
// 2 x 2 pixel average per voxel the effect is small there; it is 1 : 1 when a voxel is one pixel (256 matrix, small
// field of view) as in this test. The result also depends on the order the slices arrive in.
// WHY IT MATTERS. Specks of "skin" outside the head and a finished volume that is not what its slices say.
// EXPECTED. Once a slice is placed with reach 1, a voxel it covers no longer shows a farther slice's value: where
// the nearest slice reads air (or padding), the voxel is not tissue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, toNorm, storeRange } from '../../public/dicom/vol-logic.js';
import { buildVolume, voxelAt, head } from './fable_d3_r1a_lib.mjs';

const st = stackInfo(head({ ipp: [0, 0, 0] }), head({ ipp: [0, 0, 63] }), 64);
const TISSUE = new Uint16Array(32 * 32).fill(1064);                                   // 40 HU
const AIR = Uint16Array.from({ length: 32 * 32 }, (_, k) => ((k + (k >> 5)) & 1 ? 0 : 30));   // noisy air, clipped: -1024 / -994 HU in a checkerboard

test('slice 3 is air: no voxel on it shows the tissue of slice 0 once the build has finished', () => {
  const v = buildVolume([st], { pos: (s, i) => [0, 0, i], px: (s, i) => (i === 3 ? AIR : TISSUE) });
  const skin = 255 * toNorm(-300, storeRange(true));
  let tissue = 0;
  for (let r = 0; r < 32; r++) {
    for (let c = 0; c < 32; c++) {
      if (v.buf.vol[voxelAt(v.grid, [c, r, 3])] >= skin)
        tissue++;
    }
  }
  assert.equal(tissue, 0, `${tissue} of 1024 voxels on the air slice (z 3 mm) hold tissue copied from the stand-in slice 3 mm away`);
});
