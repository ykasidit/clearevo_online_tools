// ClearEvo.com DICOM Viewer - review round 14 (geometry): instance numbers no longer tell the kinds of a centre-out
// series whose first or last file is lost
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
// WHAT IS WRONG. 30c77da makes kinds_by_number (rust/dicom3d/src/lib.rs) try every first number the lost files allow
// and keep the one scored best by (slots agreeing across kinds, fewest turns, agreement with the positions). With one
// file lost at either end of the series, the true first number and the one shifted by one always TIE on the slots
// (the shift moves every kind alike, and loses one slot in the first kind where the truth loses it in the last), so
// the turns decide. That holds for a kind stored one way. In a centre-out order (5, 6, 4, 7, 3, 8, ... : every step
// turns, the order round 12 made the positions handle) the shifted reading moves one end image to the head or tail
// of the next kind, and where that step goes on the way the step after it goes, it REMOVES a turn: the wrong first
// number has fewer turns and wins. On 05ba541 (base 1 for numbers that start within the positions) both cases below
// built right.
//  (a) numbered 1.., b0's first file lost: number 2 is taken for the first, b1000's first image goes into b0 (the
//      positions alone cannot tell this one: the numbers were what told it);
//  (b) numbered 1.., an odd number of positions, the last file lost: 0 is taken for the first, b0's last image goes
//      into b1000.
// WHO IT HURTS. A reader of the 3D of such a DWI series with one file missing at an end: (a) the b0 volume holds a
// b1000 image (another contrast) at the centre position, (b) the b0 volume lacks its end slab and a b1000 reader's
// end slab is a b0 image; taps there go to the other kind.
// EXPECTED. As on 05ba541: the b0 volume holds every b0 image and no b1000 one; a tap stays on the kind being read.
// Setup: 12 or 13 positions 4 mm apart, b0 then b1000, each centre-out, instance numbers 1.. as the files carry them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
// centre out: m, m+1, m-1, m+2, ... (the last step reaches one end)
const centreOut = (p) => { const m = Math.floor((p - 1) / 2), o = [m]; for (let d = 1; o.length < p; d++) { if (m + d < p) o.push(m + d); if (o.length < p && m - d >= 0) o.push(m - d); } return o; };

function series(p, lost) {
  const order = centreOut(p), images = [];
  for (let b = 0; b < 2; b++)
    order.forEach((k, q) => { const j = b * p + q; if (j !== lost) images.push({ k, b: b * 1000, inst: 1 + j }); });
  const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
  const n = images.length;
  const st0 = stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] }));
  return { images, n, p, st: withPositions(st0, ipps, images.map((im) => im.inst)) };
}

const cases = [
  { name: '12 positions, b0\'s first file lost', p: 12, lost: 0 },
  { name: '13 positions, the last file lost', p: 13, lost: 25 },
];
for (const c of cases) {
  const { images, n, p, st } = series(c.p, c.lost);
  test(`b0 then b1000 centre-out, ${c.name}: the volume holds every b0 image and no b1000 one`, () => {
    assert.ok(st && st.use, 'setup: the stack has its positions');
    const used = images.filter((_, i) => st.use[i]);
    assert.deepEqual(used.filter((im) => im.b !== 0).map((im) => `b${im.b} at ${im.k}`), [], 'the volume is b0 only');
    const got = used.map((im) => im.k).sort((a, b) => a - b);
    const want = images.filter((im) => im.b === 0).map((im) => im.k).sort((a, b) => a - b);
    assert.deepEqual(got, want, `the volume holds b0 at ${got.length} of ${want.length} positions`);
  });
  test(`b0 then b1000 centre-out, ${c.name}: a tap stays on the kind being read`, () => {
    const wrong = [];
    for (let ci = 0; ci < n; ci++)
      for (let k = 0; k < p; k++) {
        const want = images.findIndex((im) => im.b === images[ci].b && im.k === k);
        if (want < 0) continue;
        const r = slicePick([st], 0, [0, 0, zOf(k)], null, 0, ci);
        if (!r || r.i !== want)
          wrong.push(`on b${images[ci].b} at ${images[ci].k}, a tap at ${k} -> ${r ? `b${images[r.i].b} at ${images[r.i].k}` : 'nothing'}`);
      }
    assert.deepEqual(wrong.slice(0, 4), [], `${wrong.length} taps go elsewhere`);
  });
}
