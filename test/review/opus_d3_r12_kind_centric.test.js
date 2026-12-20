// ClearEvo.com DICOM Viewer - review round 12 (geometry): a lost b0 file of a centre-out series moves a b0 slice into b1000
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
// WHAT IS WRONG. Round 11 (494019a) starts a kind, where one of its positions comes again, back at "the start of the
// run of positions moving one way" (kinds_from, rust/dicom3d/src/lib.rs: mono_start), so a next kind whose first file
// is the one the kind before it lost is caught. That assumes every pass ends going one way and the next starts with a
// jump back. A series numbered centre-out (the slice order 5, 6, 4, 7, 3, 8, ... the scanner acquires a "central"
// order in: every step turns) has no such run: the last turn of the b0 pass is one image before its end (0 -> 11),
// and the step into b1000 (11 -> 5) goes on the same way. Once any b0 file is lost, the repeat that ends b0 comes at
// b1000's second image, and the move back from there reaches the LAST b0 image: b0 at position 11 is taken for b1000.
// On 130e7d3 (before that move) the same series with the same lost file builds right.
// WHO IT HURTS. A reader of the 3D of such a DWI series with one b0 file missing: the volume lacks the end slab at
// position 11 (one more gap than the CD has) and the b1000 kind gets two images at position 11, so taps from b1000
// land on the wrong image and taps from that b0 image leave b0.
// EXPECTED. As for a series stored in one direction (round 11): the volume holds every b0 image there is and no
// b1000 one, and a tap answers the image of the kind being read at the position under the finger.
// Setup: 12 positions 4 mm apart; b0 then b1000, each in the order 5, 6, 4, 7, 3, 8, 2, 9, 1, 10, 0, 11; b0 at
// position 8 lost; instance numbers as the files carry them (1-24 with 9 missing), and without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
const order = [5, 6, 4, 7, 3, 8, 2, 9, 1, 10, 0, 11];
const LOST = 8;
const images = [];
for (let b = 0; b < 2; b++)
  order.forEach((k, j) => {
    if (!(b === 0 && k === LOST)) images.push({ k, b: b * 1000, inst: 1 + 12 * b + j });
  });
const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
const n = images.length;
const stack = (insts) => withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps, insts);

for (const insts of [images.map((im) => im.inst), null]) {
  const how = insts ? 'with' : 'without';
  test(`b0 then b1000 numbered centre-out, one b0 file lost (${how} instance numbers): the volume holds every b0 image`, () => {
    const st = stack(insts);
    assert.ok(st && st.use, 'setup: the stack has its positions');
    const used = images.filter((_, i) => st.use[i]);
    assert.deepEqual(used.filter((im) => im.b !== 0).map((im) => `b${im.b} at ${im.k}`), [], 'the volume is b0 only');
    const got = used.map((im) => im.k).sort((a, b) => a - b);
    const want = order.filter((k) => k !== LOST).sort((a, b) => a - b);
    assert.deepEqual(got, want, `the volume holds b0 at ${got.length} of ${want.length} positions (missing ${want.filter((k) => !got.includes(k)).join(', ')})`);
  });
  test(`b0 then b1000 numbered centre-out, one b0 file lost (${how} instance numbers): a tap stays on the kind being read`, () => {
    const st = stack(insts);
    const wrong = [];
    for (let ci = 0; ci < n; ci++)
      for (let k = 0; k < 12; k++) {
        const want = images.findIndex((im) => im.b === images[ci].b && im.k === k);
        if (want < 0) continue;
        const p = slicePick([st], 0, [0, 0, zOf(k)], null, 0, ci);
        if (!p || p.i !== want)
          wrong.push(`on b${images[ci].b} at ${images[ci].k}, a tap at ${k} -> ${p ? `b${images[p.i].b} at ${images[p.i].k}` : 'nothing'}`);
      }
    assert.deepEqual(wrong.slice(0, 4), [], `${wrong.length} taps go elsewhere`);
  });
}
