// ClearEvo.com DICOM Viewer - review round 15 (reviewer Opus): a finger held still does not aim (the slop is a path, not a distance)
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
// WHAT IS WRONG. The long press (public/dicom/app.js, a2b8d55) is cancelled when `p.moved > PRESS_SLOP` (8 px), where the
// pointermove handler ADDS every move's length to p.moved (and moves p.x / p.y on): the slop is the length of the path
// the finger's reported position wandered, not how far it is from where it came down. A touchscreen reports a held
// finger with small changes of position many times a second; a jitter of half a pixel at 60-120 Hz adds up to 8 px in
// well under the 550 ms the press needs, though the finger never left a 1 px circle. Long presses elsewhere
// (Android's ViewConfiguration touch slop, iOS's allowableMovement) measure the distance from the start point.
// WHO IT HURTS. The owner on his phone: press and hold on the canal in the slice view as the hint says, and nothing
// happens (no aim, no toast) unless the screen happens to report the finger as perfectly still.
// EXPECTED. A touch held 750 ms within 1 px of where it came down aims the 3D (v3.aimP set, T.v3Aimed shown).
// WHERE. public/dicom/app.js pointermove (`p.moved += Math.hypot(...)`; the press needs its own start point and a
// distance from it).
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom). Touch through CDP Input.dispatchTouchEvent.
import { H, built, load, drop, dataFiles, until, evalJs, send, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';

await load('this');
await drop(dataFiles('vol_ax_'));
const ok = await until(`${H}.series().length === 1`) && await until(built, 60000);
await sleep(400);
const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width * 0.55, r.top + r.height * 0.45]; })()`);
async function hold(amp) {
  await evalJs(`(${H}.v3.aimP = null, document.getElementById('toast').textContent = '', 1)`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  const t0 = Date.now();
  let k = 0, far = 0;
  while (Date.now() - t0 < 750) {
    const dx = [amp, 0, -amp, 0][k % 4], dy = [0, amp, 0, -amp][k % 4];
    k++;
    far = Math.max(far, Math.hypot(dx, dy));
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy, id: 1 }] });
    await sleep(12);
  }
  const r = await evalJs(`({ aimed: !!${H}.v3.aimP, said: document.getElementById('toast').textContent })`);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(500);
  return { ...r, moves: k, far };
}
const still = await hold(0);
check('setup: a touch held perfectly still for 750 ms aims the 3D', ok && still.aimed, JSON.stringify(still));
const shaky = await hold(0.5);
check('a touch held 750 ms within 1 px of where it came down aims the 3D', shaky.aimed,
  `${shaky.moves} reported moves, never more than ${shaky.far.toFixed(2)} px from the start: ${shaky.aimed ? 'aimed' : 'no aim, no toast'} ("${shaky.said}")`);
done();
