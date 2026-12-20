// ClearEvo.com DICOM Viewer - review round 8 (geometry): a tap where the b1000 file is missing leaves b1000 for good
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
// WHAT IS WRONG. slice_pick (rust/dicom3d/src/lib.rs) keeps the kind of image (image_kinds: pass, place at a
// position) only among the images AT the picked position; where that position has no image of the kind being read (a
// missing b1000 file), it falls back to the rank and answers the other kind - b0 - and the kind is then b0 for every
// later tap. A series with one image per position answers the nearest slice when a tap falls on a missing one; a
// series with two kinds gives up the kind instead of the position, and does it for good.
// WHO IT HURTS. The stroke reader of rounds 6-7 on a DWI series (b0 then b1000) whose b1000 file of position 5 is
// missing: one tap near position 5 puts the slice view on b0, and every tap after it stays on b0.
// EXPECTED. The tap keeps the kind: the b1000 image nearest the picked point (position 4 or 6, one slice away), as a
// series with one image per position answers its nearest slice.
// Setup: 12 positions 4 mm apart, b0 of every position (instances 1-12), then b1000 of every position but 5: 23
// images; the slice view on the b1000 image of position 4 (index 16); a tap at position 5, then from where it landed a
// tap at position 8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
const images = [];
for (let k = 0; k < 12; k++)
  images.push({ k, b: 0 });
for (let k = 0; k < 12; k++)
  if (k !== 5)
    images.push({ k, b: 1000 });
const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
const n = images.length;
const st = withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps);

test('a tap where the b1000 image is missing keeps b1000', () => {
  const cur = images.findIndex((im) => im.k === 4 && im.b === 1000);
  assert.equal(cur, 16, 'setup: the b1000 image of position 4 is index 16');
  const first = slicePick([st], 0, [0, 0, zOf(5)], null, 0, cur), a = images[first.i];
  const second = slicePick([st], 0, [0, 0, zOf(8)], null, 0, first.i), b = images[second.i];
  assert.equal(a.b, 1000, `from b1000 at position 4, a tap at position 5 answered b${a.b} at position ${a.k}`);
  assert.ok(Math.abs(a.k - 5) <= 1, `the tap at position 5 answered position ${a.k}`);
  assert.deepEqual({ k: b.k, b: b.b }, { k: 8, b: 1000 }, `the next tap, at position 8, answered b${b.b} at position ${b.k}`);
});
