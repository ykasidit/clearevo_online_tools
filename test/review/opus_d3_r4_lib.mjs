// ClearEvo.com DICOM Viewer - review round 4 (geometry): helpers of the opus_d3_r4_*.mjs browser checks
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
// On top of opus_d3_r3_lib.mjs (CDP / PORT from the environment: opus_d3_r4_run.sh sets 9490 / 8490).
export * from './opus_d3_r3_lib.mjs';
import { send, sleep } from './opus_d3_r3_lib.mjs';

// a mouse tap at page point (x, y), then the 350 ms double-tap wait and the slice's decode
export async function tap(x, y) {
  x = Math.round(x); y = Math.round(y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  await sleep(1200);
}
