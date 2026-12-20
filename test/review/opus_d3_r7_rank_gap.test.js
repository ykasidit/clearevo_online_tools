// ClearEvo.com DICOM Viewer - review round 7 (geometry): a DWI image where its b0 is missing sends every tap to b0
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
// WHAT IS WRONG. Round 6 keeps "the kind of image being read" (b0 / b1000) by its RANK among the images at one
// position: slice_pick (rust/dicom3d/src/lib.rs) counts the images before the current one at its position and answers
// the image of the same rank at the picked position. A rank is not a kind when the counts per position differ: where
// one image of a position is missing (a file the CD export lost, a slice the scanner dropped), the b1000 image there is
// the FIRST at its position - rank 0, the rank of b0 everywhere else. A reader on that b1000 image taps the 3D a few
// slices away and lands on b0; from then on every tap stays on b0.
// WHO IT HURTS. The stroke reader of round 6, on a DWI series with one b0 file missing: from the one position whose b0
// is gone, the tap leaves the b1000 images (where the finding shows) for the b0 images (where it does not).
// EXPECTED. From a b1000 image the tap answers the b1000 image at the picked position wherever the series has one (the
// kind is the image's place among its own kind's images, not the count at one position).
// Setup: a DWI-like series as round 6's (12 positions 4 mm apart, b0 images first, then b1000), with the b0 image of
// position 5 missing: 23 images, b0 at indices 0-10, b1000 at 11-22; the slice view on the b1000 image of position 5
// (index 16, the only image there); a tap at position 6.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
// the series in its order: b0 of every position but 5, then b1000 of every position
const images = [];
for (let k = 0; k < 12; k++)
  if (k !== 5)
    images.push({ k, b: 0 });
for (let k = 0; k < 12; k++)
  images.push({ k, b: 1000 });
const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
const n = images.length;
const st0 = stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] }));
const st = withPositions(st0, ipps);

test('a tap from a b1000 image whose b0 is missing stays on b1000', () => {
  const cur = images.findIndex((im) => im.k === 5 && im.b === 1000);
  assert.equal(cur, 16, 'setup: the b1000 image of position 5 is index 16');
  assert.ok(st && st.pos, 'setup: the series is one stack with every position read');
  const ref = slicePick([st], 0, [0, 0, zOf(5)], null, 0, cur);
  assert.deepEqual(ref, { s: 0, i: cur }, 'setup: a tap on its own position keeps the image');
  // a tap at position 6
  const pick = slicePick([st], 0, [0, 0, zOf(6)], null, 0, cur);
  const got = images[pick.i];
  assert.deepEqual({ k: got.k, b: got.b }, { k: 6, b: 1000 },
    `from b1000 at position 5, a tap at position 6 answered index ${pick.i}: b${got.b} at position ${got.k}`);
});
