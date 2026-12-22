// ClearEvo.com DICOM Viewer - review round 13 (geometry): instance numbers that do not start at 1 put a kind's image
// into the other kind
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
// WHAT IS WRONG. a5b39d7 decides the kind of a series stored kind after kind (diffusion b0 then b1000) from the
// instance numbers where they "fit" (kinds_by_number, rust/dicom3d/src/lib.rs): kind = (number - base) / positions,
// and base is 1 when the lowest number present is at most the number of positions, else the lowest number present.
// That takes the lowest number present for the series' first number, which is false exactly when the first file is
// the one lost:
//  (a) a series whose numbers do not start at 1 (numbers that run on from an earlier series of the study, or count
//      from 0) and whose first file is lost: base is the second file's number, every number is one too low, and the
//      first image of b1000 (at the very position b0 lost) is taken for b0;
//  (b) a series numbered from 2 (the counting starts at 2) whose LAST file is lost: base becomes 1, every number one
//      too high, and the last b0 image is taken for b1000.
// The numbers pass every check (they rise, span the series with one hole, no kind gets two images at one position),
// so they override the positions, which tell both cases right (the same series without numbers builds right).
// WHO IT HURTS. A reader of such a series' 3D: (a) the b0 volume's end slab is a b1000 image (another contrast in the
// volume) and a tap there while reading b0 opens b1000; (b) the b0 volume lacks its end slab (one more gap than the
// CD has) and a tap there while reading b0 opens b1000.
// EXPECTED. As without the numbers: the volume holds every b0 image there is and no b1000 one.
// Setup: 12 positions 4 mm apart, b0 then b1000, each from the lowest position up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const P = 12;
const zOf = (k) => -22 + 4 * k;

function series(first, lost) {
  const images = [];
  for (let b = 0; b < 2; b++)
    for (let k = 0; k < P; k++) {
      const j = b * P + k;
      if (j !== lost) images.push({ k, b: b * 1000, inst: first + j });
    }
  const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
  const n = images.length;
  const st0 = stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] }));
  return { images, n, stack: (insts) => withPositions(st0, ipps, insts) };
}

const cases = [
  { name: 'numbered from 13, the first file lost', first: 13, lost: 0 },
  { name: 'numbered from 0, the first file lost', first: 0, lost: 0 },
  { name: 'numbered from 2, the last file lost', first: 2, lost: 2 * P - 1 },
];
for (const c of cases) {
  const { images, n, stack } = series(c.first, c.lost);
  for (const withNums of [false, true]) {
    const how = withNums ? 'with' : 'without';
    test(`b0 then b1000 ${c.name} (${how} instance numbers): the volume holds every b0 image and no b1000 one`, () => {
      const st = stack(withNums ? images.map((im) => im.inst) : null);
      assert.ok(st && st.use, 'setup: the stack has its positions');
      const used = images.filter((_, i) => st.use[i]);
      assert.deepEqual(used.filter((im) => im.b !== 0).map((im) => `b${im.b} at ${im.k}`), [], 'the volume is b0 only');
      const got = used.map((im) => im.k).sort((a, b) => a - b);
      const want = images.filter((im) => im.b === 0).map((im) => im.k).sort((a, b) => a - b);
      assert.deepEqual(got, want, `the volume holds b0 at ${got.length} of ${want.length} positions`);
    });
    test(`b0 then b1000 ${c.name} (${how} instance numbers): a tap stays on the kind being read`, () => {
      const st = stack(withNums ? images.map((im) => im.inst) : null);
      const wrong = [];
      for (let ci = 0; ci < n; ci++)
        for (let k = 0; k < P; k++) {
          const want = images.findIndex((im) => im.b === images[ci].b && im.k === k);
          if (want < 0) continue;
          const p = slicePick([st], 0, [0, 0, zOf(k)], null, 0, ci);
          if (!p || p.i !== want)
            wrong.push(`on b${images[ci].b} at ${images[ci].k}, a tap at ${k} -> ${p ? `b${images[p.i].b} at ${images[p.i].k}` : 'nothing'}`);
        }
      assert.deepEqual(wrong.slice(0, 4), [], `${wrong.length} taps go elsewhere`);
    });
  }
}
