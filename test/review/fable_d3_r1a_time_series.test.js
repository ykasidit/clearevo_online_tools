// ClearEvo.com DICOM Viewer - review round 1, reviewer A: a time series of ONE slice position is offered as a 3D stack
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
// WHAT IS WRONG. When the first and the last image of a series sit at the same ImagePositionPatient (a perfusion or
// cine series of one slice over time, repeated localizers, a bolus-tracking series), stackInfo() does not refuse the
// series: it invents a stack ("positioned: false") that steps one slice thickness per image along the normal. The
// 3D panel then plans a volume n x thickness deep (here 30 x 5 mm = 150 mm). The build places every image at its
// OWN position (app.js: the decoded slice's ImagePositionPatient wins) - all on the same plane - so the finished
// "volume" is one plate at the end of a mostly empty box: the plane's own slab from whichever time point was placed
// last, thickened to three slices (15 mm) by coarse stand-ins of other time points that nothing overwrites, with
// orientation letters around it, and a tap-to-slice that turns the estimated depth into a time point.
// WHY IT MATTERS. The picture claims a depth the scan does not have (one cross-section drawn 15 mm thick, mixing
// time points), in a frame sized for a 150 mm scan. The page already has the honest answer for such a series:
// "This series is one picture or a clip - the 3D view needs a stack of slices."
// EXPECTED. stackInfo() returns null when the position tags say every image is the same plane.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo } from '../../public/dicom/vol-logic.js';
import { buildVolume } from './fable_d3_r1a_lib.mjs';

const h = { cols: 32, rows: 32, spacing: { r: 1, c: 1 }, thickness: 5, iop: [1, 0, 0, 0, 1, 0], ipp: [-16, -16, 40], frameUID: '1.2.3', modality: 'CT' };

test('30 time points of one slice position are not a 3D stack', () => {
  const st = stackInfo(h, { ...h }, 30);
  if (st !== null) {
    // what the page would then build: 30 images, all at z 40, in a 150 mm deep grid
    const v = buildVolume([st], { pos: () => [-16, -16, 40], px: (s, i) => new Uint16Array(32 * 32).fill(1024 + 40 + i) });
    let filled = 0;
    for (let z = 0; z < v.grid.dims.nz; z++) {
      if (v.buf.vol[(z * v.grid.dims.ny + 16) * v.grid.dims.nx + 16])
        filled++;
    }
    assert.fail(`stackInfo made a ${st.n}-slice stack ${(st.n * st.gap).toFixed(0)} mm deep out of one plane; the build fills ${filled} of ${v.grid.dims.nz} layers from images that all lie at z 40 mm`);
  }
});
