// ClearEvo.com DICOM Viewer - review round 18 (reviewer Opus): a move straight down past the point is told as "beside it"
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
// WHAT IS WRONG. Round 17 (9b58a5b) made the pause of a flight to a pressed point say either "The aimed point is at the
// centre mark ..." or, when the turning point is more than max(1 mm, 1.5 voxel) from the aimed point,
// "At the height of the aimed point, N mm beside it (the flight was steered)" (T.v3FlyBeside; TH "ถึงระดับของจุดที่
// เล็งไว้แล้ว ห่างออกไปด้านข้าง N mm"). N is the 3D distance from the turning point (`Math.hypot` of all three axes),
// and the pause test only runs inside v3FlyRun's loop. A move straight DOWN past the point - a wheel notch (0.12 of the
// radius, 12 mm on this phantom) in a flight, or the wheel / pad "in" while the flight is paused, then Fly down to go
// on - puts the turning point under the point, not beside it: the next step pauses and says "At the height of the
// aimed point, 10 mm beside it (the flight was steered)" while the aimed point is straight ahead on the line the eye
// looks along (under the centre mark, 0 mm off it) and the turning point is 9 mm below its height. Both halves of
// the sentence are false.
// WHO IT HURTS. The owner flying down to his canal who scrolls to go faster (or pauses, scrolls nearer and goes on):
// told the canal is 10 mm to the side, he looks for it beside the centre mark, where it is not; it is under the mark.
// EXPECTED. "beside it" only when the aimed point is off the centre line (its distance from the line the eye looks
// along, not the distance along it); a move past it along the line pauses at it (the pause test on every move of the
// eye while flyAt is waiting) or says it was passed.
// WHERE. public/dicom/app.js v3FlyRun (`beside = Math.hypot(t - P)`, the pause test only in the loop), v3Swim;
// public/dicom/i18n.js v3FlyBeside.
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);
await hold(x, y);
const P = await aimed();
const R = await evalJs(`${H}.v3.grid.radius`), thr = await evalJs(`Math.max(1, 1.5 * ${H}.v3.grid.voxel)`);
await evalJs(`(document.getElementById('toast').textContent = '', ${H}.v3.flyTest = 2, 1)`);
await click('vFly');
// pause (a second tap) when the turning point is 20 mm or less above the point, the flight not steered
const near = await until(`!!${H}.v3.fly && !!${H}.v3.flyAt && ${H}.v3.cam.target[2] - ${H}.v3.flyAt.p[2] <= 20`, 60000);
await click('vFly');
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await settle();
const paused = await evalJs(`${H}.v3.flyPaused && !${H}.v3.fly && !!${H}.v3.flyAt && !${H}.v3.flyAt.passed`);
// wheel notches forward (a mouse's notch: deltaY -100) until the turning point is past the point's height by more
// than the threshold; the eye looks straight down, so it goes straight down
const tz = () => evalJs(`${H}.v3.cam.target[2]`);
let n = 0;
while ((await tz()) > P[2] - thr - 2 && n++ < 10)
  await evalJs(`(document.getElementById('vcv').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, deltaMode: 0, bubbles: true, cancelable: true })), 1)`);
await settle();
const past = P[2] - (await tz());
// where the aimed point is as the eye sees it: its distance from the line the eye looks along, and ahead or behind
const ray = () => evalJs(`(() => { const c = ${H}.v3.cam, P = ${JSON.stringify(P)}, cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  const back = [-cp * sy, -cp * cy, sp], d = [P[0] - c.pos[0], P[1] - c.pos[1], P[2] - c.pos[2]];
  const along = -(d[0] * back[0] + d[1] * back[1] + d[2] * back[2]);
  const off = Math.hypot(d[0] + along * back[0], d[1] + along * back[1], d[2] + along * back[2]);
  return { ahead: along, off }; })()`);
const r0 = await ray();
check('premise: a long press aims, Fly down flies there, a second tap pauses it, the wheel takes the turning point past the point\'s height with the point straight ahead of the eye',
  ok && !!P && near && paused && past > thr && r0.ahead > 0 && r0.off < 1, JSON.stringify({ P, near, paused, past, thr, R, r0 }));
// go on (Fly down again) - unless the wheel move itself already reached the point (since the round 18 fix every move
// of the eye while the point waits is checked, so the pause comes there)
if (!(await evalJs(`!!${H}.v3.flyAt && ${H}.v3.flyAt.passed`))) {
  await click('vFly');
  await until(`!${H}.v3.fly`, 20000);
}
await settle();
const said = await evalJs(`document.getElementById('toast').textContent`);
const r1 = await ray();
check('premise: the flight (or the move past the point) pauses there', /aimed point/i.test(said) && await evalJs(`${H}.v3.flyPaused && !!${H}.v3.flyAt && ${H}.v3.flyAt.passed`), said);
check('the pause says the aimed point is "beside it" only when it is off the line the eye looks along',
  !/beside/.test(said) || r1.off > thr,
  `the toast says "${said}" with the aimed point ${r1.off.toFixed(2)} mm off the centre line, ${r1.ahead.toFixed(1)} mm straight ahead of the eye (the turning point ${past.toFixed(1)} mm below its height)`);
await sleep(100);
await click('vReset');
done();
