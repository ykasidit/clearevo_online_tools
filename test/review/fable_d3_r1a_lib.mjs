// ClearEvo.com DICOM Viewer - review round 1, reviewer A (3D geometry): the build loop of the page, as a pure function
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

// The same steps as app.js v3Run / v3Fill (grid, chosen slices, coarse-to-fine plan, each slice placed at its OWN
// position with slabFor(spacing, reach), finishVolume at the end), without the browser. px(s, i) gives slice i of stack s.
// (Round-1 fix: the lib follows the page's build loop as it is now.)
import { planGrid, chooseSlices, buildPlan, volumeBuffers, storeRange, placeSlice, slabFor, finishVolume, CT_PAD } from '../../public/dicom/vol-logic.js';

export const BIG = { maxXY: 4096, maxZ: 4096 };

/** @param {object[]} stacks the set, reference first; opt: { budget, isCT, pos(s, i), px(s, i), slope, icept, range, order } */
export function buildVolume(stacks, opt) {
  const grid = planGrid(stacks, opt.budget || BIG);
  const chosen = stacks.map((st) => chooseSlices(grid, st));
  let plan = buildPlan(chosen.map((c) => c.list));
  if (opt.order)
    plan = opt.order(plan);
  const buf = volumeBuffers(grid.dims);
  const isCT = opt.isCT !== false;
  const range = opt.range || storeRange(isCT, 128, 256);
  for (const e of plan) {
    const st = stacks[e.s];
    const c = chosen[e.s], slab = slabFor(c.spacings ? c.spacings[e.j] : c.spacing, e.reach, grid.voxel);
    placeSlice(grid, buf, st, opt.pos(e.s, e.i), opt.px(e.s, e.i), opt.slope ?? 1, opt.icept ?? -1024, range, slab.half, isCT ? CT_PAD : -Infinity, slab.final);
  }
  if (!opt.unfinished)
    finishVolume(buf);
  return { grid, chosen, plan, buf, range };
}

// the voxel holding patient point P (grid axes X, Y, N), or -1 outside
export function voxelAt(grid, P) {
  const q = [P[0] - grid.origin[0], P[1] - grid.origin[1], P[2] - grid.origin[2]];
  const d = (a) => q[0] * a[0] + q[1] * a[1] + q[2] * a[2];
  const x = Math.floor(d(grid.X) / grid.vox[0]), y = Math.floor(d(grid.Y) / grid.vox[1]), z = Math.floor(d(grid.N) / grid.vox[2]);
  const { nx, ny, nz } = grid.dims;
  return x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? -1 : (z * ny + y) * nx + x;
}

export const head = (o) => ({ cols: 32, rows: 32, spacing: { r: 1, c: 1 }, thickness: 1, iop: [1, 0, 0, 0, 1, 0], frameUID: '1.2.3', modality: 'CT', ...o });
