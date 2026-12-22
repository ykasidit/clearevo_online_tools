// ClearEvo.com DICOM Viewer - review round 5 (reviewer S): the move pad on a phone held sideways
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
// WHAT IS WRONG: a phone sideways at 740 x 360 (or 720 x 360) gets the three-column layout (series strip 193 px, 3D panel
// about 270 px, slice view 270 px) and a 3D panel 153 px high. The controls row (62 px) lies over the bottom of the canvas and
// the move pad (two rows of buttons, 128 px wide, 8 px above the controls) fills the rest of the height: 84 of the 91 px
// left, on the right half, over the scan (at 720 the middle of the canvas, where the camera looks, is under a button). The
// picture the panel exists for is covered by its own buttons by over 40 % of the free canvas, and the pad cannot be hidden.
// EXPECTED: the pad covers at most 35 % of the canvas above the controls row (it can be smaller, one row, or step aside).
// WHERE: public/dicom/index.html #vPad{right:8px;bottom:52px;grid 3 x 2} with the 3-column layout above 700 px.
import { session, connect } from './sonnet_d3_r5_lib.mjs';

const c = await connect();
for (const [w, h] of [[740, 360], [720, 360]]) {
  await session(w, h, true, { c });
  const r = await c.evalJs(`(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), cv = R('vcv'), pad = R('vPad'), ctl = R('vCtl');
    const free = cv.width * Math.max(1, Math.min(cv.bottom, ctl.top) - cv.top);
    const ox = Math.max(0, Math.min(pad.right, cv.right) - Math.max(pad.left, cv.left)), oy = Math.max(0, Math.min(pad.bottom, ctl.top, cv.bottom) - Math.max(pad.top, cv.top));
    return { canvas: [cv.width, cv.height].map(Math.round), free: Math.round(free), padOver: Math.round(ox * oy), share: +((ox * oy) / free).toFixed(2) }; })()`);
  c.check(`${w}x${h} phone sideways: the move pad covers at most 35 % of the free canvas`, r.share <= 0.35, JSON.stringify(r));
}
c.finish();
