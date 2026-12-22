// ClearEvo.com DICOM Viewer - review round 9 (geometry): one lost file of a two-kind series puts b0 and b1000 in one kind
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
// WHAT IS WRONG. image_kinds (rust/dicom3d/src/lib.rs), the slot rule of round 8 for a series stored kind after kind:
// the pass length is the MODE of the passes' lengths. A series of two kinds with one lost file has two passes of
// different lengths (P and P - 1): a tie, and the tie goes to the SHORTER one. With P - 1 as the pass length the slots
// are cut into kinds at the wrong places: here b0 of the last position falls into the kind of the b1000 images, and
// b1000 of the last two positions into a third kind. The page always gives the instance numbers (app.js stackOf), so
// this is the path every such series takes; without them (file order) the same series is read right.
// WHO IT HURTS. The stroke reader of rounds 6-8, on a DWI series stored b0 then b1000 with one b0 file lost: on b0 at
// the top slice, a tap anywhere in the 3D switches the slice view to b1000; on b1000 at the bottom slice, a tap at the
// top switches it to b0. Two kinds, one lost file is the commonest case round 8 was written for.
// EXPECTED. The kind follows the slot and the series' layout: P positions per pass (here 12), as with no lost file.
// Setup: 12 positions 4 mm apart; instances 1-12 b0, 13-24 b1000; instance 6 (b0 of position 5) lost: 23 images, the
// instance numbers given as the page gives them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const zOf = (k) => -22 + 4 * k;
const images = [];
for (let b = 0; b < 2; b++)
  for (let k = 0; k < 12; k++)
    if (!(b === 0 && k === 5))
      images.push({ k, b: b * 1000, inst: 1 + 12 * b + k });
const ipps = images.map((im) => [-47, -47, zOf(im.k)]);
const n = images.length;
const st = withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps, images.map((im) => im.inst));
const at = (k, b) => images.findIndex((im) => im.k === k && im.b === b);
const tap = (from, k) => images[slicePick([st], 0, [0, 0, zOf(k)], null, 0, from).i];

test('one lost b0 file: every tap keeps the kind being read', () => {
  assert.ok(st && st.inst, 'setup: the stack carries the instance numbers');
  const a = tap(at(11, 0), 3);
  assert.deepEqual({ k: a.k, b: a.b }, { k: 3, b: 0 }, `on b0 at position 11, a tap at position 3 answered b${a.b} at position ${a.k}`);
  const c = tap(at(0, 1000), 11);
  assert.deepEqual({ k: c.k, b: c.b }, { k: 11, b: 1000 }, `on b1000 at position 0, a tap at position 11 answered b${c.b} at position ${c.k}`);
  // every image, every position that holds its kind: the tap lands there
  const wrong = [];
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 12; k++) {
      if (at(k, images[i].b) < 0)
        continue;
      const r = tap(i, k);
      if (r.k !== k || r.b !== images[i].b)
        wrong.push(`b${images[i].b}@${images[i].k} -> tap ${k} -> b${r.b}@${r.k}`);
    }
  assert.deepEqual(wrong, [], `${wrong.length} taps left the kind or the position`);
});
