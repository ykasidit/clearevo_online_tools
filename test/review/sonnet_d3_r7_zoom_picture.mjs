// ClearEvo.com DICOM Viewer - review round 7 (reviewer S): sonnet_d3_r7_zoom_picture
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
// WHAT IS WRONG: at A+ 140 % on a 360 x 640 phone (and 160 % on 360 x 740) the side-by-side panel is only 57-73 px high
// while its control row (checkboxes, sliders) is 84-95 px and sits on top of the picture: the control row covers the whole
// panel, so there is no 3D picture to see, turn or tap, and no progress box room. (The slice view is as short.)
// EXPECTED: wherever the 3D layer is on, at least ~60 px of picture remain below the control row (the main area scrolls
// or the toolbar gives room) - the 3D panel is never only its controls.
// WHERE: public/dicom/index.html @media (max-width:700px) #main.side.narrow grid rows (auto minmax(0,1fr)): the series
// strip keeps its full 84 px x zoom and the panel gets what is left, with no minimum.
import { session, connect } from './sonnet_d3_r7_lib.mjs';

const c = await connect();
for (const [w, h, z] of [[360, 640, 140], [360, 740, 160]]) {
  await session(w, h, true, { c, zoom: z });
  const r = await c.evalJs(`(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), p = R('vol3d'), k = R('vCtl');
    return { panel: Math.round(p.height), ctl: Math.round(k.height), picture: Math.round(p.bottom - k.bottom) }; })()`);
  c.check(`${w}x${h} at ${z} %: the 3D panel shows at least 60 px of picture under its controls`, r.picture >= 60, JSON.stringify(r));
}
c.finish();
