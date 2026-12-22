// ClearEvo.com DICOM Viewer - review round 1, reviewer A: a tap in "All series" can jump to a series of another scan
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
// WHAT IS WRONG. When the tapped point is outside the current series, slicePick() takes "the first other stack that
// holds it" - of ALL series on the CD (app.js passes every stack), in series order, without looking at the frame of
// reference or the modality. mergeSet() is careful never to join another scan into the volume, but the tap is not:
// millimetre coordinates of two different scans (an older study on the same CD, the CT of a PET/CT against an MR)
// overlap around the scanner's isocentre, so the earlier-numbered foreign series "holds" the point and wins over
// the series whose slices are actually drawn there.
// WHY IT MATTERS. The user taps a spot on today's scan in the 3D view and the 2D view silently switches to a series
// of ANOTHER scan (other date, other position on the table, other modality) at a slice that has nothing to do with
// the spot - while the 3D panel keeps showing the first scan with a cut plane placed by the foreign series.
// EXPECTED. A tap only ever lands on a series of the same frame of reference (and so of the volume shown): here
// series 2, the section of the same scan that holds the point.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, mergeSet, slicePick } from '../../public/dicom/vol-logic.js';

const h = (frameUID, modality) => ({ cols: 64, rows: 64, spacing: { r: 2, c: 2 }, thickness: 2, iop: [1, 0, 0, 0, 1, 0], frameUID, modality });
const cur = stackInfo({ ...h('1.2.3.A', 'CT'), ipp: [-64, -64, 0] }, { ...h('1.2.3.A', 'CT'), ipp: [-64, -64, 38] }, 20);       // today's scan, lower section
const old = stackInfo({ ...h('1.2.3.B', 'CT'), ipp: [-64, -64, -100] }, { ...h('1.2.3.B', 'CT'), ipp: [-64, -64, 98] }, 100);   // another scan on the CD
const top = stackInfo({ ...h('1.2.3.A', 'CT'), ipp: [-64, -64, 40] }, { ...h('1.2.3.A', 'CT'), ipp: [-64, -64, 78] }, 20);      // today's scan, upper section
const mr = stackInfo({ ...h('1.2.3.A', 'MR'), ipp: [-64, -64, -100] }, { ...h('1.2.3.A', 'MR'), ipp: [-64, -64, 98] }, 100);

test('the volume is the two sections of today\'s scan; the other scan stays out', () => {
  assert.deepEqual(mergeSet([cur, old, top], 0, true), [0, 2]);
});

test('a tap in the upper section goes to the upper section, not to the other scan', () => {
  assert.deepEqual(slicePick([cur, old, top], 0, [0, 0, 60]), { s: 2, i: 10 });
});

test('a tap in the upper section of a CT does not switch to an MR series either', () => {
  assert.deepEqual(mergeSet([cur, mr, top], 0, true), [0, 2]);
  assert.deepEqual(slicePick([cur, mr, top], 0, [0, 0, 60]), { s: 2, i: 10 });
});
