// ClearEvo.com DICOM Viewer - review round 9 (geometry): a one-kind series numbered out of position order loses taps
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
// WHAT IS WRONG. image_kinds (rust/dicom3d/src/lib.rs) calls a "pass" every run of the file order between two jumps
// back against the series' direction, and slice_pick (round 8) then sends a tap to the nearest image of the current
// pass within 1.5 gaps. In a series with ONE image per position whose instance numbers do not follow the position
// (numbered in the order the slices were acquired, odd slices then even, an interleaved 2D acquisition), the two runs
// are no two kinds of image - every position holds one image - but they are taken for two: from an even slice, a tap
// on an odd slice lands on the even slice next to it (often the one already shown: the tap does nothing). Before
// round 8 the same tap answered the slice under the finger (no image of the kind AT the position: the rank rule).
// WHO IT HURTS. Anyone who taps through such a series in 3D: half the slices cannot be reached by a tap.
// EXPECTED. Kinds count only where a position holds several images; with one image per position a tap answers the
// slice under the finger, whatever the file order.
// Setup: 12 positions 4 mm apart, one image each, instances 1-12 at positions 0, 2, 4, ..., 10, 1, 3, ..., 11; with
// and without the instance numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
const order = [0, 2, 4, 6, 8, 10, 1, 3, 5, 7, 9, 11];
const ipps = order.map((k) => [-47, -47, zOf(k)]);
const n = order.length;

for (const insts of [order.map((_, i) => i + 1), null]) {
  test(`one image per position, odd-even file order (${insts ? 'with' : 'without'} instance numbers): a tap answers the slice under it`, () => {
    const st = withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps, insts);
    assert.ok(st && st.pos, 'setup: the stack has its positions');
    const first = order[slicePick([st], 0, [0, 0, zOf(1)], null, 0, 0).i];
    assert.equal(first, 1, `on the slice at position 0, a tap at position 1 answered position ${first}`);
    const wrong = [];
    for (let c = 0; c < n; c++)
      for (let k = 0; k < 12; k++) {
        const got = order[slicePick([st], 0, [0, 0, zOf(k)], null, 0, c).i];
        if (got !== k)
          wrong.push(`${order[c]} -> tap ${k} -> ${got}`);
      }
    assert.equal(wrong.length, 0, `${wrong.length} of ${n * 12} taps missed: ${wrong.slice(0, 4).join(', ')}`);
  });
}
