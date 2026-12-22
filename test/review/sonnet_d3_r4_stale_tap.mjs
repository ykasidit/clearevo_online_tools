// ClearEvo.com DICOM Viewer - review round 4 (reviewer S): a tap followed at once by a drag jumps the slice view to a slice picked from the turned scan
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
// WHAT IS WRONG: a tap on the 3D is held for 350 ms (to tell it from a double tap) and only then resolved by v3Tap(x, y),
// which marches the ray through the CURRENT camera. A new pointerdown does not cancel the held tap, so "tap a spot, then
// at once turn the scan" (the natural way to look at what you just picked) resolves the old screen position against the
// camera that is already turning: the slice view jumps to a slice that has nothing to do with what the person tapped,
// while they are still dragging. (Same for a wheel notch, a key or a pad press inside the 350 ms.)
// EXPECTED: the held tap is resolved against the camera it was made with (or dropped); the slice shown after "tap, then
// drag" is the one the tap alone gives.
// WHERE: public/dicom/app.js v3Up / v3TapLater (v3tapWait is aborted only by the next tap-up, never by pointerdown/move).
import { session, connect, H, sleep } from './sonnet_d3_r4_lib.mjs';

const c = await connect();
await session(1440, 900, false, { c });
const r = await c.evalJs(`(() => { const b = document.getElementById('vcv').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()`);
const mouse = (type, x, y, buttons) => c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
const idx = () => c.evalJs(`${H}.idx`);
const home = async () => {
  await c.evalJs(`(() => { const s = document.getElementById('slice'); s.value = '20'; s.dispatchEvent(new Event('input')); ${H}.face(0, 0.3); return 1; })()`);
  await c.until(`${H}.idx === 20`, 10000); await c.redraw(); await sleep(200);
};
async function tap(x, y) { await mouse('mousePressed', x, y, 1); await sleep(40); await mouse('mouseReleased', x, y, 0); }
let premise = 0;
for (const fy of [0.45, 0.5, 0.55, 0.6]) {
  const x = r[0] + r[2] * 0.5, y = r[1] + r[3] * fy;
  await home(); await tap(x, y); await sleep(800); const alone = await idx();
  await home(); await tap(x, y); await sleep(80);
  await mouse('mousePressed', x + 100, y, 1);
  for (let i = 1; i <= 12; i++) { await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 100 - i * 15, y: y + i * 8, button: 'left', buttons: 1 }); await sleep(15); }
  await mouse('mouseReleased', x - 80, y + 96, 0);
  await sleep(800);
  const dragged = await idx();
  if (alone !== 20) premise++;
  c.check(`tap at ${Math.round(fy * 100)} % height then a drag: the slice is the tap's own (${alone}), not one from the turned scan`, dragged === alone || dragged === 20, `tap alone -> ${alone}, tap then drag -> ${dragged}`);
}
c.check('premise: the taps alone do pick a slice other than the start', premise >= 2, `${premise} of 4`);
c.finish();
