// ClearEvo.com DICOM Viewer - review round 3 (geometry): the see-through tap stops on a layer the shader does not draw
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
// WHAT IS WRONG. The see-through look (the default) draws a half-clear layer at every crossing of the skin and bone
// levels, EXCEPT where the crossing touches a voxel no slice wrote (0, "no data": CT padding outside the scanned
// circle, ground between two series of "All series", slab gaps finishVolume cleared): vol.js, uKind == 3,
// "where the scanned range ends ... there is no boundary of the body" -> `continue` (touchesNoData at the crossing
// and one voxel either side). Its CPU twin, pick_point's "glass" arm (rust/dicom3d/src/lib.rs), has no such rule: it
// returns the first level crossing whatever is beside it. So a tap that crosses no-data ground before it meets
// tissue (looking at a scan's padded rim, at the end of a section in All series, through a hole) goes to the edge
// of the data - a place the picture shows nothing - instead of the first layer the picture does show.
// WHO IT HURTS. A doctor or the owner tapping the skin layer they see: the slice view jumps to where the data
// starts (a padding edge, the end of another series), slices away from the tapped layer.
// EXPECTED. pick_point and the shader stop on the same layer: the crossing next to no data is not a boundary.
// Volume here: along +x, 10 voxels of no data (0), 10 of soft tissue (60: over the skin level, under bone), then
// bone (150). The shader skips the no-data -> tissue crossing (x = 10) and draws the bone layer at x = 20.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickPoint, seeThrough } from '../../public/dicom/vol-logic.js';

test('the see-through pick does not stop where the data starts (the shader draws no layer there)', () => {
  const dims = { nx: 32, ny: 8, nz: 8 };
  const vol = new Uint8Array(32 * 8 * 8);
  for (let z = 0; z < 8; z++)
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 32; x++)
        vol[(z * 8 + y) * 32 + x] = x < 10 ? 0 : x < 20 ? 60 : 150;
  // orthographic: view (0, 0, 2) is texture (0, .5, .5), the ray -z is +x in texture
  const A = Float64Array.from([0, 0, 0.25, 0, 0, 0.25, 0, 0, -0.5, 0, 0, 0, 1, 0.5, 0.5, 1]);
  const gl = seeThrough(true, 64);
  assert.ok(gl.levels[0] * 255 < 60 && gl.levels[1] * 255 > 60 && gl.levels[1] * 255 < 150, 'premise: 60 is soft tissue, 150 bone');
  const p = pickPoint(vol, dims, A, 0, 0, { kind: 'glass', level: gl.levels[0], level2: gl.levels[1], step: 0.7 / 32 });
  assert.ok(p, 'the ray meets the bone layer');
  const x = p[0] * 32;
  assert.ok(x > 19 && x < 21.5, `the tap lands at voxel x = ${x.toFixed(2)}: the no-data edge (x = 10) the shader skips, not the bone layer it draws (x = 20)`);
});
