// ClearEvo.com DICOM Viewer - review round 5 (reviewer S): the layer controls on the common 360 x 640 / 360 x 600 phone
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
// WHAT IS WRONG: round 4 made the slice view and the 3D panel share the height so the two layer ticks and sliders are above
// the fold, but only checked 360 x 700 and 390 x 700. The column is series strip + slice view (min 140) + 3D panel (min
// 200) under a three-row toolbar, so on the other very common phone viewports (360 x 640, 360 x 600: Chrome with its address
// bar) the minimums add up to more than #main and the ticks / sliders (the heart of the one view, first in the row) are
// below the fold again. The slice view and the 3D canvas swallow swipes (touch-action none) and nothing says there is more.
// EXPECTED: at 360 x 640 and 360 x 600 the 3D and Slice ticks and sliders are inside the visible part of #main by default.
// WHERE: public/dicom/index.html @media (max-width:700px): #serieslist flex 84 (measures 95), #viewport min-height:140px,
// #vol3d min-height:200px.
import { session, connect } from './sonnet_d3_r5_lib.mjs';

const c = await connect();
for (const [w, h] of [[360, 640], [360, 600]]) {
  await session(w, h, true, { c });
  const r = await c.evalJs(`(() => { const m = document.getElementById('main').getBoundingClientRect(), o = { mainBottom: Math.round(m.bottom) };
    for (const id of ['v3On', 'vOp3', 'vSlOn', 'vOpS']) o[id] = Math.round(document.getElementById(id).getBoundingClientRect().bottom); return o; })()`);
  const seen = ['v3On', 'vOp3', 'vSlOn', 'vOpS'].every((id) => r[id] <= r.mainBottom);
  c.check(`${w}x${h} phone: the 3D and Slice ticks and sliders are visible without scrolling`, seen, JSON.stringify(r));
}
c.finish();
