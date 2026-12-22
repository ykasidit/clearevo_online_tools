// ClearEvo.com DICOM Viewer - review round 8 (reviewer S): series_strip_zoom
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
// WHAT IS WRONG: in the narrow side-by-side phone layout (#main.side.narrow, a CSS grid whose 2nd row is
// minmax(170px,1fr)) the series strip is the grid's first row ('auto'). When #main is shorter than strip + 170 px - A+
// zoom 130 % or more on a 360x640 phone, 175 % on a 412x915 - the strip, an overflow:hidden flex item with no min
// height, is squeezed to 10-19 CSS px instead of its 84 px, and the series chips (the only way to switch series, and
// to see which one is open) are unreadable and untappable; with the 3D panel on, 'main' scrolls but the strip is the
// only thing left to grab. At 125 % the strip is still 66 px high, so the break is a cliff, not a gradual shrink.
// EXPECTED: the strip keeps a tappable height (>= 44 CSS px; it is 84 px at 100 %) and the main area scrolls for the rest.
// WHERE: public/dicom/index.html #main.side.narrow{grid-template-rows:auto minmax(170px,1fr)} with #serieslist.
import { session, connect } from './sonnet_d3_r7_lib.mjs';

const c = await connect();
const M = `(() => ({ strip: document.getElementById('serieslist').clientHeight, main: document.getElementById('main').clientHeight, cls: document.getElementById('main').className }))()`;
for (const [w, h, zoom] of [[360, 640, 125], [360, 640, 140], [360, 640, 150], [412, 915, 175]]) {
  await session(w, h, true, { c, zoom });
  const r = await c.evalJs(M);
  c.check(`${w}x${h} A+ ${zoom} %: the series strip stays tappable (>= 44 CSS px)`, r.strip >= 44, JSON.stringify(r));
}
c.finish();
