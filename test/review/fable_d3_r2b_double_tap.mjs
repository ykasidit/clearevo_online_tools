// ClearEvo.com DICOM Viewer - review round 2 (reviewer B) of the 3D panel: the double tap that resets the view also jumps the slice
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
// WHAT IS WRONG: the hint says "tap to go to that slice · double-tap to reset". v3Up() fires the tap action
// (v3Tap -> show(slice)) on the FIRST tap at once, and the second tap within 350 ms then resets the view. So a
// double tap / double click on the head does both: the view is reset AND the slice view has jumped to whatever
// slice lay under the finger (in "All series" it can switch the series too).
// WHO IT HURTS: the doctor or patient who turned the 3D to look around and double-taps to get the first view
// back: the slice being read (and its measurement, which show() clears) is gone.
// EXPECTED: a double tap only resets the view; the slice (and series) stay. (The single tap waits out the
// double-tap window, or the double tap restores the slice.)
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
await c.load(1440, 900, false);
await c.drop(DATA, vol);
await c.until(`${H}.series().length === 3`);
await c.until(built);
await c.pickSeries('VOL axial');
await c.until(built);
await sleep(400);
// turn the view a little (a drag), then look for a point on the head whose single tap changes the slice
const r = JSON.parse(await c.evalJs(`JSON.stringify(document.getElementById('vcv').getBoundingClientRect())`));
const mouse = (type, x, y, n = 1) => c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: n });
const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
await mouse('mousePressed', cx, cy);
await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + 60, y: cy + 25, button: 'left', buttons: 1 });
await mouse('mouseReleased', cx + 60, cy + 25);
await sleep(500);
const idx = () => c.evalJs(`${H}.idx`);
const start = await idx();
let spot = null;
for (const dy of [-0.18, 0.18, -0.1, 0.1, -0.25, 0.25]) {
  const y = cy + dy * r.height;
  await mouse('mousePressed', cx, y);
  await mouse('mouseReleased', cx, y);
  await sleep(700);   // past the double-tap window
  if ((await idx()) !== start) {
    spot = y;
    break;
  }
}
c.check('setup: a single tap on the head goes to another slice', spot !== null, `started at slice ${start + 1}`);
// (round 3: the view is the camera, v3.cam, since the owner's one-view decision)
// back to the slice under study; a turned view; then the double tap at that same spot
await c.evalJs(`(() => { const s = document.getElementById('slice'); s.value = '${start}'; s.dispatchEvent(new Event('input')); return 1; })()`);
await sleep(500);
const turned = JSON.parse(await c.evalJs(`JSON.stringify(${H}.v3.cam)`));
const before = await idx();
await mouse('mousePressed', cx, spot, 1);
await mouse('mouseReleased', cx, spot, 1);
await sleep(120);
await mouse('mousePressed', cx, spot, 2);
await mouse('mouseReleased', cx, spot, 2);
await sleep(700);
const view = JSON.parse(await c.evalJs(`JSON.stringify(${H}.v3.cam)`)), after = await idx();
c.check('setup: the double tap resets the turned view', view.yaw !== turned.yaw || view.pitch !== turned.pitch, `${JSON.stringify(turned)} -> ${JSON.stringify(view)}`);
c.check('a double tap leaves the 2D slice where it was', after === before, `slice ${before + 1} -> ${after + 1} after a double tap on the 3D view`);
c.finish();
