// ClearEvo.com DICOM Viewer - review round 5 (geometry): in "See-through" a tap on the bone goes to the faint skin over it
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
// WHAT IS WRONG. The tap goes to "the layer that shows more there" (round 4), but inside the 3D layer the See-through
// look (the default) is itself a stack of layers: the shader (vol.js kind 3) draws every boundary it crosses with its
// own opacity, skin 0.16 and bone 0.5 at the slider's middle (see_through / glass_alpha), front to back. pick_t's
// "glass" branch (rust/dicom3d/src/lib.rs) returns the FIRST boundary crossed, whatever its opacity: over a skull the
// skin is a 16 % veil and the bone behind it shows 0.84 x 0.5 = 42 %, but the tap goes to the skin.
// WHO IT HURTS. Everyone at the defaults: See-through, a tap on the skull (or any bone under soft tissue) seen through
// the skin moves the slice view to the slice at the skin over it - on a head from above, the scalp's thickness away
// (10 to 30 slices of a 0.3-0.6 mm series), not the bone that was tapped.
// EXPECTED. As between the two layers: the boundary that shows most on the ray (each crossing's opacity times what the
// crossings in front of it let through) takes the tap.
// Setup: a synthetic CT, soft tissue ball r 36 mm with a bone shell at r 20..26 mm (the skin 10 mm over the bone),
// 1 mm slices, built as the page does (fable_d3_r1a_lib); a ray straight down through the centre, See-through at its
// default level, no slice layer: skin at z 76 mm, bone at z 66 mm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, withPositions, readAllPositions, pickPoint, seeThrough, glassAlpha, texToPatient } from '../../public/dicom/vol-logic.js';
import { buildVolume, head } from './fable_d3_r1a_lib.mjs';

const N = 64, Z = [];
for (let z = 0; z <= 80; z++)
  Z.push(z);
function stackOfLikeThePage() {
  const n = Z.length, h = (i) => head({ cols: N, rows: N, ipp: [0, 0, Z[i]] });
  const st = stackInfo(h(0), h(n - 1), n, h(1), h(n - 2));
  return readAllPositions(st, false) ? withPositions(st, Z.map((z) => [0, 0, z])) : st;
}
// HU + 1024 (the lib's intercept is -1024)
function slice(z) {
  const px = new Int16Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x - 31.5, y - 31.5, z - 40);
      px[y * N + x] = 1024 + (r < 20 ? 40 : r < 26 ? 1000 : r < 36 ? 40 : -1000);
    }
  return px;
}

test('See-through: a tap where the bone shows through the faint skin goes to the bone', () => {
  const A = stackOfLikeThePage();
  const { grid, buf } = buildVolume([A], { pos: (s, i) => [0, 0, Z[i]], px: (s, i) => slice(Z[i]) });
  const g = seeThrough(true, 128);
  const al = g.alphas.map((a) => glassAlpha(a, 0.5));
  assert.ok(Math.abs(al[0] - 0.16) < 1e-9 && Math.abs(al[1] - 0.5) < 1e-9, `setup: skin 0.16, bone 0.5 (${al})`);
  assert.ok((1 - al[0]) * al[1] > 2 * al[0], 'setup: the bone behind the skin shows over twice as much as the skin');
  // parallel rays straight down the grid's z axis (texture space), from above the box
  const M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.5, 0.5, -0.9, 1];
  const p = pickPoint(buf.vol, grid.dims, M, 0, 0, {
    kind: 'glass', level: g.levels[0], level2: g.levels[1], persp: 0, step: (grid.voxel / grid.radius) * 0.7,
    cut: false, slice: null, a3: 1, plane: null, faceLevel: 0,
    alphas: g.alphas.map((a) => glassAlpha(a, 0.5)),   // (round 5 fix: the page passes each layer's opacity as drawn)
  });
  assert.ok(p, 'the ray meets the scan');
  const z = texToPatient(grid, p)[2];
  assert.ok(Math.abs(z - 66) <= 1.5, `the tap went to z ${z.toFixed(1)} mm (the skin is at 76, drawn at 16 %); the bone at 66 mm shows 42 %`);
});
