// ClearEvo.com DICOM Viewer - review round 6 (reviewer S): the 3D panel on a phone sideways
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
// WHAT IS WRONG: below 700 px wide the column layout stacks series strip + slice view + 3D panel with min heights
// (84 + 140 + 200) under the three-row toolbar. A phone sideways at 667 x 375 or 640 x 360 (very common) leaves #main
// 178 / 163 px high: the 3D panel starts below its bottom edge, so the 3D layer, its tick and slider (the heart of the
// one view) are not in sight at all; the slice view swallows swipes (touch-action none), nothing says there is more.
// EXPECTED: at 667 x 375 and 640 x 360 the 3D and Slice ticks and sliders are inside the visible part of #main.
// WHERE: public/dicom/index.html @media (max-width:700px): #serieslist flex 0 0 84px, #viewport min-height 140px,
// #vol3d min-height 200px, #main overflow-y:auto.
import { session, connect } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
for (const [w, h] of [[667, 375], [640, 360]]) {
  await session(w, h, true, { c });
  const r = await c.evalJs(`(() => { const m = document.getElementById('main').getBoundingClientRect(), o = { main: [Math.round(m.top), Math.round(m.bottom)] };
    for (const id of ['v3On', 'vOp3', 'vSlOn', 'vOpS']) o[id] = Math.round(document.getElementById(id).getBoundingClientRect().bottom); return o; })()`);
  const seen = ['v3On', 'vOp3', 'vSlOn', 'vOpS'].every((id) => r[id] <= r.main[1]);
  c.check(`${w}x${h} phone sideways: the 3D and Slice ticks and sliders are visible without scrolling`, seen, JSON.stringify(r));
}
c.finish();
