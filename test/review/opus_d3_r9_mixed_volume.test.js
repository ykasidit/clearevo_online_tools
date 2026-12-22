// ClearEvo.com DICOM Viewer - review round 9 (geometry): the 3D of a two-kind series with a lost file holds a b1000 slice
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
// WHAT IS WRONG. with_positions (rust/dicom3d/src/lib.rs) builds a series with several images per position from the
// FIRST image at each position ("two images per position would mix two contrasts"). Where that first image's file is
// lost (b0 of one position), the first image there is the other kind - b1000 - and it is marked used: choose_slices
// puts it into the volume, between b0 slices. Round 8 taught the engine which image is which kind (image_kinds, from
// the instance numbers the page now gives), but the build does not ask.
// WHO IT HURTS. Anyone who opens the 3D of a DWI series (b0 + b1000) with one lost b0 file: the volume is b0 except one
// slab of b1000, whose signal is far lower - a dark band across the head (a hole in the surface at the level of the
// looks), something the scan does not show. A single-kind series with a lost file gets an empty gap instead
// (choose_slices' hole rule), which is the truth.
// EXPECTED. The build keeps one kind: no b1000 image among the used ones (position 5 is then a lost file, as in a
// series of one kind).
// Setup: 12 positions 4 mm apart, b0 + b1000 at each; b0 of position 5 lost. Stored kind after kind (instances 1-12
// b0, 13-24 b1000) and interleaved (b0, b1000 per position); the instance numbers given as the page gives them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;

for (const layout of ['kind after kind', 'interleaved']) {
  test(`${layout}: the volume of a series with one lost b0 file holds no b1000 slice`, () => {
    const all = [];
    if (layout === 'interleaved')
      for (let k = 0; k < 12; k++)
        for (const b of [0, 1000])
          all.push({ k, b });
    else
      for (const b of [0, 1000])
        for (let k = 0; k < 12; k++)
          all.push({ k, b });
    all.forEach((im, i) => (im.inst = i + 1));
    const images = all.filter((im) => !(im.k === 5 && im.b === 0));
    const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
    const n = images.length;
    const st = withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps, images.map((im) => im.inst));
    assert.ok(st && st.use, 'setup: the stack has its positions');
    const used = images.filter((_, i) => st.use[i]);
    assert.equal(used.filter((im) => im.b === 0).length, 11, 'setup: every b0 image is in the volume');
    const other = used.filter((im) => im.b !== 0).map((im) => `b${im.b} at position ${im.k}`);
    assert.deepEqual(other, [], `the b0 volume also takes ${other.join(', ')}`);
  });
}
