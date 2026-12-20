// ClearEvo.com DICOM Viewer - review round 18 (reviewer Opus): the count line keeps a wrong number while a flight is paused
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
// Runner: test/review/opus_d3_r18_run.sh (own Chrome with WebGL on CDP 9490, own page server on 8490).
//
// WHAT IS WRONG. During a flight to a pressed point the notes say "the aimed point: N mm below the eye"
// (T.v3FlyBelow, EN; TH "จุดที่เล็งไว้: อยู่ต่ำกว่าตา N mm"). A second tap on Fly down pauses the flight on the way
// (v3.flyPaused, the line stays on: v3Aside() is true and flyAt is not passed). While paused the wheel, the pad, the
// arrow keys and two fingers still move the eye (v3Swim / camMove), but N is only worked out inside v3FlyRun's loop,
// which is not running: the line keeps the number of the moment of the pause. Here one wheel notch (deltaY -100,
// a mouse's notch) brings the eye 12 mm nearer and the line still says the old distance.
// WHO IT HURTS. The owner pausing on the way down to his canal to look, then scrolling nearer (the flight is slow at
// the end: a quarter of its pace for the last 10 mm) and judging from the line how far the canal still is: the number
// on the screen is the distance from where he was, not from where he is.
// EXPECTED. While the line is shown, N is the aimed point's distance below the eye as it is now (within a voxel and a
// step), or the line is not shown once the eye was moved during the pause.
// WHERE. public/dicom/app.js v3Swim (and the drag / pinch / keys that move the eye) vs v3FlyRun, where
// v3.flyAt.shown is set; v3SetInfo shows v3.flyAt.shown.
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);
await hold(x, y);
const P = await aimed();
const R = await evalJs(`${H}.v3.grid.radius`);
await evalJs(`(${H}.v3.flyTest = 2, 1)`);
await click('vFly');
// pause (a second tap) at once: the eye starts about 50 mm above the point on this thin phantom
const near = await until(`!!${H}.v3.fly && !!${H}.v3.flyAt && ${H}.v3.cam.target[2] - ${H}.v3.flyAt.p[2] <= 70`, 60000);
await click('vFly');
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await settle();
const line = () => evalJs(`(() => { const m = /aimed point: (-?\\d+) mm below/.exec(document.getElementById('vInfo').textContent); return m ? +m[1] : null; })()`);
const eyeZ = () => evalJs(`${H}.v3.cam.pos[2]`);
const n0 = await line(), z0 = await eyeZ();
const paused = await evalJs(`${H}.v3.flyPaused && !${H}.v3.fly && !!${H}.v3.flyAt && !${H}.v3.flyAt.passed`);
const vox = await evalJs(`Math.max(...${H}.v3.grid.vox)`);
check('premise: a long press aims, Fly down flies there, a second tap pauses it on the way, the line counts from the eye',
  ok && !!P && near && paused && n0 !== null && Math.abs(n0 - (z0 - P[2])) <= vox + 2, JSON.stringify({ P, near, paused, n0, below: P && z0 - P[2] }));
// one wheel notch forward on the 3D view while paused (the turning point stays above the point)
await evalJs(`(() => { const c = document.getElementById('vcv'); for (let i = 0; i < 1; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, deltaMode: 0, bubbles: true, cancelable: true })); return 1; })()`);
await settle();
const n1 = await line(), z1 = await eyeZ(), t1 = await evalJs(`${H}.v3.cam.target[2]`);
check('premise: the wheel moved the eye at least 10 mm nearer, still above the point, the flight still paused',
  z0 - z1 >= 10 && t1 > P[2] && await evalJs(`${H}.v3.flyPaused && !${H}.v3.fly`), JSON.stringify({ moved: z0 - z1, R, t1 }));
const below = z1 - P[2];
check(`while paused, "N mm below the eye" is the aimed point's distance below the eye as it is now (within ${(vox + 2).toFixed(1)} mm), or the line is gone`,
  n1 === null || Math.abs(n1 - below) <= vox + 2,
  `the line says "the aimed point: ${n1} mm below the eye" with the eye ${below.toFixed(1)} mm above the aimed point (it said ${n0} before the wheel moved the eye ${(z0 - z1).toFixed(1)} mm)`);
await sleep(100);
await click('vReset');
done();
