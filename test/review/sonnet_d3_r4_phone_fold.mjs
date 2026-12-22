// ClearEvo.com DICOM Viewer - review round 4 (reviewer S): on a common phone viewport the 3D panel opens below the fold, its layer ticks out of sight, with nothing to say so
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
// WHAT IS WRONG: on a phone the 3D panel sits BELOW the slice view (series strip 92 + slice view >= 200 + panel 230 px under
// a three-row toolbar) inside #main, which scrolls. Chrome on a 360 x 800 phone gives the page about 360 x 680-700 with
// its address bar. There the 3D canvas is 138 px visible of 230 and the two layer ticks and their sliders (the first
// controls of the panel's row, the heart of the one view) are under the fold; at 360 x 640 only 78 px of the canvas show.
// 3D is ON by default, so the patient who opens the CD sees a slice view and a strip of black. The only things that
// scroll #main are the series strip and the control row: the slice view and the 3D canvas have touch-action:none (a
// swipe there turns the scan or scrolls slices), phone scrollbars are overlays that are not drawn at rest, and nothing
// in the page hints that more is below.
// EXPECTED: with the default view the two layer ticks and their sliders are inside the visible part of #main at 360 x 700
// (e.g. the panel shares the height with the slice view instead of getting the leftover).
// WHERE: public/dicom/index.html @media (max-width:700px): #viewport{flex:1 0 200px;min-height:200px}, #vol3d{flex:1 0 230px},
// #main{overflow-y:auto}.
import { session, connect } from './sonnet_d3_r4_lib.mjs';

const c = await connect();
for (const [w, h] of [[360, 700], [390, 700]]) {
  await session(w, h, true, { c });
  const r = await c.evalJs(`(() => { const m = document.getElementById('main').getBoundingClientRect(), o = { mainBottom: Math.round(m.bottom), scrolls: document.getElementById('main').scrollHeight > document.getElementById('main').clientHeight + 1 };
    for (const id of ['v3On', 'vOp3', 'vSlOn', 'vOpS']) o[id] = Math.round(document.getElementById(id).getBoundingClientRect().bottom); return o; })()`);
  const seen = ['v3On', 'vOp3', 'vSlOn', 'vOpS'].every((id) => r[id] <= r.mainBottom);
  c.check(`${w}x${h} phone: the 3D and Slice ticks and sliders are visible without scrolling the page`, seen, JSON.stringify(r));
}
c.finish();
