// ClearEvo.com DICOM Viewer - review round 6 (reviewer S): the 3D panel with A+ text size on a phone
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
// WHAT IS WRONG: the A+ button (body zoom, +10 % a tap, up to 200 %) is what a patient with poor eyesight presses first.
// Round 5 put the layer controls above the fold only at the default size. At 130 % on a 360 x 640 phone (and 150 % on a
// 360 x 740 one) the toolbar, series strip and footer grow, #main shrinks to about 245 px and the whole 3D panel - canvas,
// ticks, sliders, move pad - lies below #main's bottom edge. 3D is on by default and cannot be seen or reached.
// EXPECTED: at 130 % on 360 x 640 and 150 % on 360 x 740 the 3D and Slice ticks and sliders are visible without scrolling.
// WHERE: public/dicom/index.html @media (max-width:700px) min-heights (#serieslist 84, #viewport 140, #vol3d 200) do not
// scale down; #main overflow-y:auto hides the panel instead.
import { session, connect } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
for (const [w, h, z] of [[360, 640, 130], [360, 740, 150]]) {
  await session(w, h, true, { c, zoom: z });
  const r = await c.evalJs(`(() => { const m = document.getElementById('main').getBoundingClientRect(), o = { zoom: document.body.style.zoom, main: [Math.round(m.top), Math.round(m.bottom)] };
    for (const id of ['v3On', 'vOp3', 'vSlOn', 'vOpS']) o[id] = Math.round(document.getElementById(id).getBoundingClientRect().bottom); return o; })()`);
  const seen = ['v3On', 'vOp3', 'vSlOn', 'vOpS'].every((id) => r[id] <= r.main[1]);
  c.check(`${w}x${h} at ${z} %: the 3D and Slice ticks and sliders are visible without scrolling`, seen, JSON.stringify(r));
}
c.finish();
