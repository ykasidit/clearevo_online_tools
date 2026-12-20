// ClearEvo.com DICOM Viewer - review round 10 (geometry): a two-kind series numbered in acquisition order loses half its slices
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
// WHAT IS WRONG. Round 9 made a series with one image per position one kind whatever its file order (an interleaved
// 2D acquisition numbered in acquisition order: odd slices, then even slices). The same numbering in a series of two
// kinds stored kind after kind (b0 odd, b0 even, b1000 odd, b1000 even - the order such a scanner acquires a DWI
// series in) still breaks: kinds_from (rust/dicom3d/src/lib.rs) takes the kind to be the PASS, and a pass ends at every
// jump back against the series' direction, so the series has four passes for its two kinds. with_positions then
// builds the volume from pass 0 only - the odd b0 slices - and slice_pick sends a tap to the nearest image of the
// current pass: from an odd b0 slice an even one can never be reached (the tap answers the odd slice beside it, often
// the one already shown).
// WHO IT HURTS. A reader of such a DWI series in 3D: the volume holds every other slice (half the resolution the
// scan has, though every file is there) and half the slices of the kind being read cannot be reached by a tap.
// EXPECTED. As with one kind: the number of kinds is the number of images per position (here 2), the volume holds
// every b0 position, and a tap answers the image of the kind being read at the position under the finger.
// Setup: 12 positions 4 mm apart, b0 then b1000, each in the order 0, 2, ..., 10, 1, 3, ..., 11; instances 1-24 in
// that order, given as the page gives them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
const order = [0, 2, 4, 6, 8, 10, 1, 3, 5, 7, 9, 11];
const images = [0, 1000].flatMap((b) => order.map((k) => ({ k, b })));
images.forEach((im, i) => (im.inst = i + 1));
const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
const n = images.length;
const stack = () => withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps, images.map((im) => im.inst));

test('two kinds, numbered odd then even slices: the volume holds every b0 position', () => {
  const st = stack();
  assert.ok(st && st.use, 'setup: the stack has its positions');
  const used = images.filter((_, i) => st.use[i]);
  assert.deepEqual(used.filter((im) => im.b !== 0).map((im) => im.k), [], 'setup: the volume is b0 only');
  const got = used.map((im) => im.k).sort((a, b) => a - b);
  assert.deepEqual(got, [...Array(12).keys()], `the volume holds b0 at positions ${got.join(', ')} only`);
});

test('two kinds, numbered odd then even slices: a tap answers the image of the kind being read under the finger', () => {
  const st = stack();
  const wrong = [];
  for (let ci = 0; ci < n; ci++)
    for (let k = 0; k < 12; k++) {
      const want = images.findIndex((im) => im.b === images[ci].b && im.k === k);
      const p = slicePick([st], 0, [0, 0, zOf(k)], null, 0, ci);
      if (!p || p.i !== want)
        wrong.push(`on b${images[ci].b} at ${images[ci].k}, a tap at ${k} -> ${p ? `b${images[p.i].b} at ${images[p.i].k}` : 'nothing'}`);
    }
  assert.deepEqual(wrong.slice(0, 6), [], `${wrong.length} of ${n * 12} taps go elsewhere`);
});
