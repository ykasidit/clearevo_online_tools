// ClearEvo.com DICOM Viewer - review round 8 (geometry): a tap into the next station of a DWI scan lands on b0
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
// WHAT IS WRONG. "All series" joins the stations of one scan (same frame of reference, modality and orientation,
// new ground: merge_set), so a two-station diffusion scan (each station its own series, b0 then b1000 at every
// position) is one volume. slice_pick (rust/dicom3d/src/lib.rs) keeps the kind of image being read (image_kinds) only
// while the tap stays in the current series (`pick.s == current`); a tap that lands in the other station answers that
// series' "used" image - the first at the position, b0 - and from there every tap stays on b0.
// WHO IT HURTS. A reader of a multi-station (whole-body or spine) DWI scan in "All series", on b1000: a tap on the 3D
// below the first station's ground opens the second station on b0, where the finding does not show.
// EXPECTED. The tap into the other station keeps the kind (the same pass and place at a position there, as within
// one series).
// Setup: two series of one MR scan, 12 positions 4 mm apart each (station A z 0..44, station B z 48..92), b0 at every
// position first (instances 1-12), then b1000 (13-24); the slice view on station A's b1000 image at z 24; taps at
// z 28 (station A) and z 60, 80 (station B).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, slicePick, mergeSet } from '../../public/dicom/vol-logic.js';

const head = (o) => ({ cols: 48, rows: 48, spacing: { r: 2, c: 2 }, thickness: 4, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'MR', ...o });
const station = (z0) => [0, 1000].flatMap((b) => [...Array(12).keys()].map((k) => ({ z: z0 + 4 * k, b })));
function stack(images) {
  const ipps = images.map((im) => [-47, -47, im.z]);
  const n = images.length;
  return withPositions(stackInfo(head({ ipp: ipps[0] }), head({ ipp: ipps[n - 1] }), n, head({ ipp: ipps[1] }), head({ ipp: ipps[n - 2] })), ipps);
}
const A = station(0), B = station(48);
const stacks = [stack(A), stack(B)];

test('a tap from b1000 into the other station of the scan stays on b1000', () => {
  assert.deepEqual(mergeSet(stacks, 0, false), [0, 1], 'setup: "All series" joins the two stations');
  const cur = 18;
  assert.deepEqual(A[cur], { z: 24, b: 1000 }, 'setup: the slice view is on station A\'s b1000 image at z 24');
  const got = [28, 60, 80].map((z) => {
    const p = slicePick(stacks, 0, [0, 0, z], null, 0, cur), im = (p.s ? B : A)[p.i];
    return `${z}: ${p.s ? 'B' : 'A'} b${im.b} at ${im.z}`;
  });
  assert.deepEqual(got, ['28: A b1000 at 28', '60: B b1000 at 60', '80: B b1000 at 80'], 'from station A b1000 the taps answered');
});
