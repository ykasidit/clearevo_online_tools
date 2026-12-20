// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): the 3D wheel ignores deltaMode: a Firefox wheel notch moves 1/30 of a Chrome one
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
// WHAT IS WRONG: the 3D view swims by the MAGNITUDE of the wheel delta (`v3Swim(0, 0, -e.deltaY * 0.0012)`) and never reads
// e.deltaMode. Chrome sends one mouse notch as 100 pixels; Firefox (Windows / Linux mouse wheel) sends 3 LINES. So a notch
// swims 0.12 of the scan's radius in Chrome and 0.0036 in Firefox: on Firefox the wheel is practically dead (about 0.4 mm
// per notch on a head), while the same wheel steps the 2D slices fine (that one uses only the sign).
// EXPECTED: a notch of 3 lines moves about as far as a notch of 100 px (at least a third of it).
// WHERE: app.js: $('vcv').addEventListener('wheel', ...).
import { session, H } from './sonnet_d3_r3_lib.mjs';

const c = await session(1440, 900, false);
const dist = () => c.evalJs(`(() => { const p = ${H}.v3.cam.pos, g = ${H}.v3.grid.center; return Math.hypot(p[0] - g[0], p[1] - g[1], p[2] - g[2]) / ${H}.v3.grid.radius; })()`);
const notch = async (mode, dy) => {
  await c.evalJs(`document.getElementById('vReset').click()`);
  const a = await dist();
  await c.evalJs(`document.getElementById('vcv').dispatchEvent(new WheelEvent('wheel', { deltaY: ${dy}, deltaMode: ${mode}, bubbles: true, cancelable: true }))`);
  return a - (await dist());
};
const px = await notch(0, -100), line = await notch(1, -3);
c.check('premise: a pixel-mode notch swims in', px > 0.05, px.toFixed(4));
c.check('a line-mode notch (3 lines, Firefox) swims at least a third as far as a 100 px notch', line >= px / 3, `pixel ${px.toFixed(4)}, line ${line.toFixed(4)}`);
c.finish();
