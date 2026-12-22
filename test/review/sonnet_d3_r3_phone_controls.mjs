// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): on a phone the 3D / Slice ticks and their opacity sliders are off screen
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
// WHAT IS WRONG: below 700 px the 3D panel is always "tight" (it is only 230-310 px tall in portrait), and the tight mode puts
// every control into ONE row that scrolls sideways (#vol3d.tight #vCtl{flex-wrap:nowrap;overflow-x:auto}). That row is 930 px
// wide (880 in Thai), so on a 360 or 390 px phone the "3D" and "Slice" ticks with their opacity sliders - the controls the
// owner made the heart of the one view ("tick = 0 % or back, a slider under it, so the user knows intuitively") - and Cut /
// Reset / Save are all beyond the right edge. Nothing says the row scrolls (no scrollbar on a phone). The first thing a
// patient sees is "This series | See-through | Layers", and the two layers are simply not there.
// EXPECTED: the two ticks and their sliders are visible without scrolling a row sideways (e.g. two rows, or the 3D / Slice
// pair first).
// WHERE: public/dicom/index.html: #vol3d.tight #vCtl (line 87); app.js v3Fit (threshold clientHeight < 330).
import { session, connect } from './sonnet_d3_r3_lib.mjs';

const c = await connect();
for (const [w, h] of [[390, 844], [360, 740]]) {
  await session(w, h, true, { c });
  const r = await c.evalJs(`(() => { const p = document.getElementById('vol3d').getBoundingClientRect(), o = { panelRight: Math.round(p.right) };
    for (const id of ['v3On', 'vOp3', 'vSlOn', 'vOpS']) { const b = document.getElementById(id).getBoundingClientRect(); o[id] = [Math.round(b.left), Math.round(b.right)]; }
    o.rowScroll = document.getElementById('vCtl').scrollWidth; return o; })()`);
  const inside = ['v3On', 'vOp3', 'vSlOn', 'vOpS'].every((id) => r[id][1] <= r.panelRight + 1);
  c.check(`${w}x${h} phone: the 3D and Slice ticks and sliders are on screen without scrolling the control row`, inside, JSON.stringify(r));
}
c.finish();
