// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): after a shared place is opened, a turn of the view leaves the point behind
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
// WHAT IS WRONG: a place shared without a long press (open, look, tap Share: the usual way) has the point p on the surface
// under the centre mark, but the eye turns around t, the middle of the scan. The one who opens the link gets p as the
// chosen point (v3.aimP), and "is it still under the mark" (v3AimLive) only asks whether the turning point moved. A turn
// keeps t, so p stays "chosen" for good while the mark lies on something else: the info box goes on naming p, Detail here
// builds its box around p, Fly down goes to p, and Share gives p again. The sharer, at the very same view, gets what is
// under the mark.
// WHO IT HURTS: the receiver, at their first drag: Detail here ("around what is at the centre of the picture") builds a
// box around a place 40 mm away.
// EXPECTED: once the view is turned so that the point is off the mark, Detail here goes for what the mark is on, as on the
// sharer's page at the same view (a point is chosen for as long as it IS under the mark).
// WHERE: public/dicom/app.js v3PlaceIn / v3PlaceNow (aimP.p is not cam.target), v3AimLive.
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, VOL, person, openVol, drop, until, built, landed, click, shareLink, hashOf, turn, v3, txt, sleep, dist, f1, check, done } from './opus_d3_r22_lib.mjs';

await person(DESK);
await openVol('VOL axial');
const link = await shareLink();
await turn(200);
const camA = await v3('v3.cam');
await click('vDetail');
await until(`!!${H}.v3.detail && ${built}`);
const a = await v3('v3.detail.center');

await person(DESK, hashOf(link));
await drop(VOL);
check('setup: the link opens at the place', await until(landed));
await sleep(300);
await turn(200);
const camB = await v3('v3.cam'), info = (await txt('vInfo')).split('\n').pop();
check('setup: both look from the same side after the same drag', Math.abs(camA.yaw - camB.yaw) < 1e-3 && dist(camA.pos, camB.pos) < 0.5);
await click('vDetail');
await until(`!!${H}.v3.detail && ${built}`);
const b = await v3('v3.detail.center');
check('Detail here goes for what the mark is on, as on the sharer\'s page at the same view', dist(a, b) < 5,
  `sharer's box around ${f1(a)}, receiver's around ${f1(b)}: ${dist(a, b).toFixed(1)} mm apart (the info box still says "${info}")`);
done();
