// ClearEvo.com DICOM Viewer - review round 11 (geometry): a lost FIRST b0 file puts a b1000 slice into the b0 volume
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
// WHAT IS WRONG. Round 10 (e5ca6f6) ends a kind stored kind after kind "where one of its positions comes again"
// (kinds_from, rust/dicom3d/src/lib.rs). The next kind's FIRST image is only seen as a new kind when its position is
// one the kind before it holds. Where the file the next kind starts with is the one the kind before it lost (b0 of
// the first position lost, b1000 starting at that position, as every b-value pass starts), the b1000 image joins the
// b0 kind: with_positions builds it into the b0 volume ("never the other kind", says its own comment) and slice_pick
// takes it for b0. Round 9 (opus_d3_r9_mixed_volume) lost b0 of a middle position, which the rule handles.
// WHO IT HURTS. Anyone who opens the 3D of a DWI series (b0 then b1000) whose first b0 file is lost: the end slab of
// the volume is b1000 (far lower signal) among b0 - a dark slab at the top or bottom of the head, which the scan does
// not show; a reader on that b1000 image who taps the 3D lands on b0.
// EXPECTED. The build keeps one kind: no b1000 image among the used ones (position 0 a gap, as in round 9), and that
// b1000 image is of the b1000 kind for a tap.
// Setup: 12 positions 4 mm apart; b0 of positions 1-11 (position 0 lost), then b1000 of positions 0-11; instance
// numbers 2-12 and 13-24 as the page gives them, and without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
const images = [];
for (let b = 0; b < 2; b++)
  for (let k = 0; k < 12; k++)
    if (!(b === 0 && k === 0))
      images.push({ k, b: b * 1000, inst: 1 + 12 * b + k });
const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
const n = images.length;
const stack = (insts) => withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps, insts);

for (const insts of [images.map((im) => im.inst), null]) {
  const how = insts ? 'with' : 'without';
  test(`b0 then b1000, the first b0 file lost (${how} instance numbers): the volume holds no b1000 slice`, () => {
    const st = stack(insts);
    assert.ok(st && st.use, 'setup: the stack has its positions');
    const used = images.filter((_, i) => st.use[i]);
    const wrong = used.filter((im) => im.b !== 0).map((im) => `b${im.b} at position ${im.k}`);
    assert.deepEqual(wrong, [], `the b0 volume holds ${wrong.join(', ')}`);
    assert.equal(used.length, 11, 'every b0 image is used');
  });
  test(`b0 then b1000, the first b0 file lost (${how} instance numbers): a tap from b1000 at position 0 stays on b1000`, () => {
    const st = stack(insts);
    const cur = images.findIndex((im) => im.b === 1000 && im.k === 0);
    const wrong = [];
    for (let k = 1; k < 12; k++) {
      const p = slicePick([st], 0, [0, 0, zOf(k)], null, 0, cur);
      const got = p && images[p.i];
      if (!got || got.b !== 1000 || got.k !== k)
        wrong.push(`a tap at ${k} -> ${got ? `b${got.b} at ${got.k}` : 'nothing'}`);
    }
    assert.deepEqual(wrong, [], `from b1000 at position 0, ${wrong.length} of 11 taps leave b1000`);
  });
}
