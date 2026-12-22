// ClearEvo.com DICOM Viewer - review round 3 (geometry): swimming in at the reach limit moves the eye sideways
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
// WHAT IS WRONG. cam_move (rust/dicom3d/src/lib.rs) keeps the point the camera turns around within
// CAM_TARGET_REACH (1.5 x the scan's radius) of the scan's centre by pulling it back along the line to the centre
// (`t = center + off * reach / |off|`), and puts the eye CAM_NEAR behind it again. Once that point has been pushed
// to the limit (swim in far enough, or move sideways, then swim), every further "in" step adds a forward move and
// the pull-back takes most of it away - but not along the view axis: along the radius. What is left is a sideways
// slide. Holding "+" / the pad's in button / spreading two fingers then drifts the whole picture across the screen,
// further with every step (here 160 mm across the view in 120 presses), instead of the eye stopping
// (or going straight on).
// WHO IT HURTS. Anyone who swims through the head and out the other side: "in" turns into "sideways", the view
// slides off the scan, and nothing on screen says why.
// EXPECTED. "Swim in" never moves the eye across its own view: at the limit it stops (or goes on straight), so the
// part of each step across the view (right / up of the eye) stays ~0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, planGrid, volumeBudget, camDefault, camMove, viewRotation, DEFAULT_VIEW } from '../../public/dicom/vol-logic.js';

const hdr = (z) => ({ iop: [1, 0, 0, 0, 1, 0], ipp: [-100, -100, z], spacing: { r: 1, c: 1 }, cols: 200, rows: 200, modality: 'CT' });

test('swimming straight in, past the reach limit, does not slide the eye sideways', () => {
  const g = planGrid([stackInfo(hdr(0), hdr(199), 200)], volumeBudget(8));
  // the patient moved a scan's radius to the side (pad / Shift+arrow), then the eye swims straight in
  let c = camMove(g, camDefault(g, DEFAULT_VIEW), 1.0, 0, 0);
  const [rx, ry] = viewRotation(c.yaw, c.pitch);
  const p0 = c.pos;
  let worst = 0, along = 0;
  for (let i = 0; i < 120; i++) {
    const prev = c.pos;
    c = camMove(g, c, 0, 0, 0.06);   // 0.06 = one "+" key press (V3_MOVE in app.js)
    const d = c.pos.map((v, k) => v - prev[k]);
    const side = Math.hypot(d[0] * rx[0] + d[1] * rx[1] + d[2] * rx[2], d[0] * ry[0] + d[1] * ry[1] + d[2] * ry[2]);
    worst = Math.max(worst, side);
    along = Math.hypot(...c.pos.map((v, k) => v - p0[k]));
  }
  const total = c.pos.map((v, k) => v - p0[k]);
  const sideTotal = Math.hypot(total[0] * rx[0] + total[1] * rx[1] + total[2] * rx[2], total[0] * ry[0] + total[1] * ry[1] + total[2] * ry[2]);
  assert.ok(sideTotal < 1 && worst < 0.5,
    `after 120 "+" presses the eye moved ${sideTotal.toFixed(1)} mm across its own view (worst step ${worst.toFixed(1)} mm, ${along.toFixed(0)} mm in all): the picture slides sideways`);
});
