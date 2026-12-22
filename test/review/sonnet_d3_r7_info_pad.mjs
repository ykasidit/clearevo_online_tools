// ClearEvo.com DICOM Viewer - review round 7 (reviewer S): sonnet_d3_r7_info_pad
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
// WHAT IS WRONG: in the side-by-side phone layout the A+ zoom widens the compact move pad (115 px at 120 %) while the
// panel stays 180 px: the picture info (series name, size, voxel) at the top-left and the pad at the bottom right are
// in the same place - at 120 % on 360 x 640 the info lines (y 366-403) run into the top row of the pad (y 396-471).
// The pad is in front, so part of the series line is unreadable while nothing is being said.
// EXPECTED: in an idle panel the picture info does not overlap the move pad.
// WHERE: public/dicom/index.html #vol3d.tight #vInfo (top ctlh + 6) versus #vPad (bottom 8px) in a short panel.
import { session, connect } from './sonnet_d3_r7_lib.mjs';

const c = await connect();
for (const [w, h, z] of [[360, 640, 120]]) {
  await session(w, h, true, { c, zoom: z });
  const r = await c.evalJs(`(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), a = R('vInfo'), b = R('vPad');
    return { over: a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, info: [a.left, a.top, a.right, a.bottom].map(Math.round), pad: [b.left, b.top, b.right, b.bottom].map(Math.round) }; })()`);
  c.check(`${w}x${h} at ${z} %: the picture info is clear of the move pad`, !r.over, JSON.stringify(r));
}
c.finish();
