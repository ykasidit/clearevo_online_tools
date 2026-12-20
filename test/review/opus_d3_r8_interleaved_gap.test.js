// ClearEvo.com DICOM Viewer - review round 8 (geometry): an interleaved DWI image whose b0 is missing sends every tap to b0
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
// WHAT IS WRONG. Round 7 made an image's kind its pass and its place in the run of images at one position
// (image_kinds, rust/dicom3d/src/lib.rs). That survives a missing file in a series stored kind after kind, but not in
// one stored interleaved (b0, b1000 at each position, the order of the instance numbers): where the b0 file of a
// position is missing, the b1000 image there is alone, its place in the run is 0 - the place of b0 everywhere else -
// and slice_pick answers b0 for every tap from it. From positions alone the lone image's kind cannot be told (the run
// could have lost either image); the page knows each file's instance number (logic.js groupSeries sorts by it), and in
// an interleaved series the gap in the instance numbers says which image is missing. The engine is never given it.
// WHO IT HURTS. The stroke reader of rounds 6-7, on an interleaved DWI series with one b0 file missing (a file the CD
// export lost): on the b1000 image of that position, a tap anywhere on the 3D lands on b0 (where the stroke does not
// show), and every later tap stays on b0.
// EXPECTED. From that b1000 image a tap keeps b1000 at the picked position.
// Setup: 12 positions 4 mm apart, stored b0, b1000 at each position (instances 1-24), instance 11 (b0 of position 5)
// missing: 23 images; the slice view on the b1000 image of position 5 (index 10, instance 12, the only image there);
// taps at positions 0, 4, 6 and 11.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
const images = [];
for (let k = 0; k < 12; k++)
  for (const b of [0, 1000])
    if (!(k === 5 && b === 0))
      images.push({ k, b, instance: 2 * k + (b ? 2 : 1) });
const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
const n = images.length;
const st0 = stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] }));
const st = withPositions(st0, ipps, images.map((im) => im.instance));   // the page passes each file's instance number

test('a tap from an interleaved b1000 image whose b0 is missing stays on b1000', () => {
  const cur = images.findIndex((im) => im.k === 5 && im.b === 1000);
  assert.equal(cur, 10, 'setup: the b1000 image of position 5 is index 10');
  assert.equal(images[cur].instance, 12, 'setup: its instance number is 12 (11 is the missing b0)');
  assert.ok(st && st.pos, 'setup: the series is one stack with every position read');
  assert.deepEqual(slicePick([st], 0, [0, 0, zOf(5)], null, 0, cur), { s: 0, i: cur }, 'setup: a tap on its own position keeps the image');
  const got = [0, 4, 6, 11].map((k) => {
    const im = images[slicePick([st], 0, [0, 0, zOf(k)], null, 0, cur).i];
    return `${k}: b${im.b} at ${im.k}`;
  });
  assert.deepEqual(got, ['0: b1000 at 0', '4: b1000 at 4', '6: b1000 at 6', '11: b1000 at 11'],
    'from b1000 at position 5 the taps answered');
});
