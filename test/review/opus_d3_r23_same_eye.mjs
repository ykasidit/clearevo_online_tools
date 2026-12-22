// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): a place shared from close by opens further back, on another picture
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
// WHAT IS WRONG: since round 22 the link's turning point is the point itself. The receiver's camera comes from camAim, which
// never puts the eye nearer to its turning point than CAM_NEAR (0.3 of the scan's radius: 30 mm in this small phantom,
// about 50 mm in a head) nor further than the first view's distance. Before, the turning point was the sender's own, which
// always keeps those limits, so the eye came out where it was. Now a point closer than that - the wall in front of the eye
// after swimming in or in a paused flight - puts the receiver's eye back by the difference, though the link has the eye
// (e=). What was behind the sender's eye is then in front of the receiver's.
// WHO IT HURTS: exactly the places the 3D is for: a flight paused at something inside the scan, shared. The receiver sees
// another picture under "The shared place".
// EXPECTED: the receiver's eye is where the link says (0.01 mm in the link), as in the first scene. (The far limit does the
// same the other way, and did before round 22: swum out as far as it goes, the receiver's eye is nearer.)
// WHERE: public/dicom/app.js v3PlaceIn / v3PlaceNow (target: pl.p, eye: pl.e), rust/dicom3d cam_aim (dist.min(near).max(CAM_NEAR));
// the sender's own camera in placeShare does go under that limit.
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, PHONE, VOL, person, openVol, drop, until, landed, click, shareLink, hashOf, evalJs, v3, dist, f1, sleep, check, done } from './opus_d3_r22_lib.mjs';

const eye = () => v3('({ pos: v3.cam.pos, d: v3.cam.dist, near: 0.3 * v3.grid.radius })');
const key = (k, n) => evalJs(`(() => { const c = document.getElementById('vcv'); for (let i = 0; i < ${n}; i++) c.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return 1; })()`);
async function fly(z) {
  await click('vFly');
  await v3('(v3.flyTest = 2, 1)');
  await until(`${H}.v3.cam.pos[2] < ${z}`, 30000);
  await click('vFly');   // paused
}
const SCENES = [
  ['from the first view', () => key('+', 3), (d, near) => d > near],
  ['from a flight paused close to what is under the mark', () => fly(15.5), (d, near) => d < near - 1],
  ['from far outside', () => key('-', 20), (d, near) => d > 8 * near],
];
for (const [what, go, is] of SCENES) {
  await person(PHONE);
  await openVol('VOL axial');
  await go();
  await sleep(300);
  const link = await shareLink(), a = await eye();
  check(`setup: shared ${what}`, is(a.d, a.near), `the eye is ${a.d.toFixed(1)} mm from the point`);
  await person(PHONE, hashOf(link));
  await drop(VOL);
  check('setup: the link opens at the place', await until(landed));
  await sleep(300);
  const b = await eye();
  check('...the receiver\'s eye is where the sender\'s was', dist(a.pos, b.pos) < 0.5, `${f1(a.pos)} and ${f1(b.pos)}: ${dist(a.pos, b.pos).toFixed(1)} mm apart`);
}
done();
