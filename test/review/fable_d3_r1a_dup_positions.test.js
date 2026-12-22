// ClearEvo.com DICOM Viewer - review round 1, reviewer A: a series with two images per position (DWI b0 + b1000, two echoes) is built with holes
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
// WHAT IS WRONG. stackInfo() takes the slice spacing as (last position - first position) / (files - 1). That is the
// real spacing only when every file is its own position. A brain diffusion series (b0 and b1000 of every slice in ONE
// series), a dual-echo series, a dynamic series: n files over n / 2 (or fewer) positions, so the "gap" is half the
// real one (or less). Everything downstream trusts it: the grid's voxel depth, how many slices to read, and above
// all the slab each slice fills (half = spacing / 2). Each slice is then placed at its own true position but fills
// only half the room to its neighbour. The voxels in between are never written by a final slice: they keep whatever
// a coarse stand-in left (a slice up to several positions away) or stay "no data".
// HERE: 20 positions 5 mm apart, 2 files each (40 files). Estimated gap 2.44 mm instead of 5 mm.
// The same root (spacing from the two ends only) leaves holes in a series with uneven spacing or missing files.
// WHY IT MATTERS. On the commonest MR series a doctor opens for a stroke (DWI), layers of the 3D volume show
// anatomy from a slice more than one spacing away (here 6 of 40 layers, 7 mm off, and one "no data" layer inside
// the scan), between correct layers; with three or more images per position the share grows.
// EXPECTED. Either the series is not offered as a stack, or every layer of the finished volume holds the slice
// nearest to it (here: within one real slice spacing, 5 mm, of the layer's centre) - never "no data" inside the scan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions } from '../../public/dicom/vol-logic.js';
import { buildVolume, head } from './fable_d3_r1a_lib.mjs';

const POSITIONS = 20, GAP = 5;
// instance order as on a scanner CD: all b0 images head to foot, then all b1000 images
const zOf = (i) => (i % POSITIONS) * GAP;
const raw = (i) => 100 + 20 * (i % POSITIONS);   // each position has its own grey; b0 and b1000 the same here, so which one wins is not the point
const slice = (i) => new Uint16Array(32 * 32).fill(raw(i));
const RANGE = { lo: 0, hi: 600 };
const byteOf = (v) => Math.round((v - RANGE.lo) * (255 / (RANGE.hi - RANGE.lo)));

test('20 positions x 2 images: no layer of the finished volume is empty or holds a slice more than one spacing away', () => {
  const h = (i) => head({ modality: 'MR', thickness: 5, ipp: [0, 0, zOf(i)] });
  // the page reads the ends and their neighbours (round-1 fix: stackInfo takes the second and second-to-last header)
  let st = stackInfo(h(0), h(39), 40, h(1), h(38));
  // an uneven stack: the page reads every slice's position first (round-1 fix: withPositions)
  if (st && st.uneven)
    st = withPositions(st, Array.from({ length: 40 }, (_, i) => [0, 0, zOf(i)]));
  if (st === null)
    return;   // refusing the series as a stack is a correct answer too
  const v = buildVolume([st], { isCT: false, range: RANGE, slope: 1, icept: 0, pos: (s, i) => [0, 0, zOf(i)], px: (s, i) => slice(i) });
  const { nx, ny, nz } = v.grid.dims, bad = [];
  for (let z = 0; z < nz; z++) {
    const centre = v.grid.origin[2] + (z + 0.5) * v.grid.vox[2];
    const got = v.buf.vol[(z * ny + 16) * nx + 16];
    const ok = [];   // the greys of the positions within one real spacing of this layer
    for (let p = 0; p < POSITIONS; p++) {
      if (Math.abs(p * GAP - centre) <= GAP)
        ok.push(byteOf(100 + 20 * p));
    }
    if (!ok.includes(got))
      bad.push(`z ${centre.toFixed(1)} mm: ${got === 0 ? 'no data' : `the slice at ${((got / (255 / 600) - 100) / 20 * GAP).toFixed(0)} mm`}`);
  }
  assert.equal(bad.length, 0, `${bad.length} of ${nz} layers (estimated gap ${st.gap.toFixed(2)} mm, real ${GAP} mm): ${bad.slice(0, 6).join('; ')}`);
});
