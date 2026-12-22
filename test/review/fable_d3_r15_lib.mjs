// ClearEvo.com DICOM Viewer - review round 15 (reviewer F): shared steps of the fable_d3_r15_*.mjs checks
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
// Runner: test/review/fable_d3_r15_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { H, evalJs, send, sleep } from './fable_d3_r11_lib.mjs';

// the screen point of an image pixel (col, row) on the slice view (zoom 100 %, not turned)
export const imgAt = (col, row) => evalJs(`(() => { const vp = document.getElementById('viewport'), r = vp.getBoundingClientRect(), f = ${H}.frame;
  const base = Math.min(vp.clientWidth / f.cols, vp.clientHeight / f.rows);
  return [r.left + vp.clientWidth / 2 + (${col} - f.cols / 2) * base, r.top + vp.clientHeight / 2 + (${row} - f.rows / 2) * base]; })()`);
// press and hold on the slice view, as a person does (longer than the app's 550 ms)
export async function hold(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(800);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(300);
}
// the pressed point, while the app still holds it for this eye (null: no aim)
export const aimed = () => evalJs(`(${H}.v3.aimP && ${H}.v3.aimP.cam === ${H}.v3.cam ? ${H}.v3.aimP.p : null)`);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
