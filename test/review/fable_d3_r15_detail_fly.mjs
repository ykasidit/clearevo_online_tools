// ClearEvo.com DICOM Viewer - review round 15 (reviewer F): after Detail here, Fly down forgets the pressed point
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
// WHAT IS WRONG: a long press on the slice view says "Aimed: the 3D faces this slice at the point you pressed - Detail
// here and Fly down go there". Each alone does. Taken one after the other - the owner's route: press on the canal,
// Detail here for the scan's own sharpness, then Fly down - the flight no longer goes there. Detail here builds its
// box around the pressed point and re-frames the eye (a new v3.cam), which drops the aim (v3AimPoint: aimP.cam ===
// v3.cam). Fly down then takes the first thing the picture shows at its centre, seen from the SIDE: with a surface
// look and nothing cut away that is the bone nearest the eye, up to half the box in front of the pressed point. The
// info line still says "detail: a N mm box around the chosen point" and the mark still sits on that point's line.
//  - this phantom (bone look, Cut at slice off, pressed in the middle of the ball): the flight comes down over the
//    shell, about 30 mm beside the pressed point;
//  - the owner's own CT (S7, bone look, Cut at slice off, pressed on image 279, then Detail here, 57 mm box): the
//    flight starts 11.7 mm (col 300, row 230) and 5.3 mm (col 420, row 250) beside the pressed point (measured; not
//    part of this check). With the cut on, or see-through with the slice layer on, it lands on it - by the slice
//    being the first thing on the ray, not by the aim being kept.
// WHO IT HURTS: the owner's route to the superior canal: the canal is a few mm wide inside the petrous bone; a flight
// 5-12 mm beside the pressed point comes down through other bone, in the look (bone, whole) that shows a roof.
// EXPECTED: the box built by Detail here from a pressed point keeps that point as the aim while the eye has not been
// moved by the person: Fly down starts over it (as it does without Detail here: the premise below).
// WHERE: public/dicom/app.js v3AimPoint (aimP.cam === v3.cam) against v3Sync's `v3.cam = v3.camNext ? camAim(...)`
// after v3DetailGo: the new eye is the app's own re-framing of the same aim, yet it ends the aim.
import { H, built, until, sleep, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

let ok = await openPhantom('VOL sagittal');
await setLook('bone');
if (await evalJs(`${H}.v3.cut`))
  await click('vCut');
await settle();
const flyStart = async () => {
  await evalJs(`(${H}.v3.flyTest = 0.0005, 1)`);
  await click('vFly');
  await sleep(400);
  const eye = await evalJs(`${H}.v3.fly ? ${H}.v3.cam.pos : null`);
  await evalJs(`(${H}.v3.flyTest = 0, 1)`);
  return eye;
};
const beside = (p, e) => (p && e ? Math.hypot(p[0] - e[0], p[1] - e[1]) : NaN);
// the middle of the image: the middle of the ball (water, inside the bone shell)
const [x, y] = await imgAt(32, 32);
await hold(x, y);
const P = await aimed();
const eye0 = await flyStart();
check('premise: bone look, nothing cut; a long press in the middle of the ball aims there, and Fly down starts over it',
  ok && !(await evalJs(`${H}.v3.cut`)) && !!P && Math.hypot(P[1], P[2]) < 6 && beside(P, eye0) < 1, JSON.stringify({ P, eye0, beside: beside(P, eye0) }));
await click('vReset');
await hold(x, y);
const P2 = await aimed();
await click('vDetail');
ok = await until(`!!${H}.v3.detail && ${built}`, 60000);
await settle();
const centre = await evalJs(`${H}.v3.detail && ${H}.v3.detail.center`);
check('premise: Detail here builds its box around the pressed point', ok && !!P2 && !!centre && beside(P2, centre) < 1e-6, JSON.stringify({ P2, centre }));
const eye1 = await flyStart();
const vox = await evalJs(`Math.max(...${H}.v3.grid.vox)`);
check(`...and Fly down, tapped next, starts over that point (within a voxel, ${vox.toFixed(1)} mm)`, beside(P2, eye1) <= vox,
  `${beside(P2, eye1).toFixed(1)} mm beside it (eye ${JSON.stringify(eye1 && eye1.map((v) => +v.toFixed(1)))}, pressed ${JSON.stringify(P2 && P2.map((v) => +v.toFixed(1)))})`);
await click('vReset');
done();
