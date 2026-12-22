// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): a flight flies on behind the share dialog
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
// WHAT IS WRONG: "Share this place" tapped during Fly down makes the place under the mark the chosen point and opens a
// dialog over the page, but the flight is not paused: it flies on behind the dialog. When the dialog is closed the eye is
// somewhere else, the point just shared is behind it and no longer the chosen one ("the view turns around it from now
// on" does not hold), and a flight that was to pause at a point of the person's may pass it under the dialog. Round 22's
// own rule for the slice view is "a flight nobody sees waits where it is".
// WHO IT HURTS: the sender who sees something on the way down and shares it while it is on screen: what they go back to
// is not what they sent.
// EXPECTED: the flight waits (paused, as with the slice view) while the dialog is open; the shared point stays chosen.
// WHERE: public/dicom/app.js placeShare (no v3FlyPause).
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, PHONE, person, openVol, until, click, v3, dist, sleep, check, done } from './opus_d3_r22_lib.mjs';

await person(PHONE);
await openVol('VOL axial');
await click('vFly');
await v3('(v3.flyTest = 3, 1)');
await until(`${H}.v3.cam.pos[2] < 30`, 30000);
await v3('(v3.flyTest = 1, 1)');
await click('vShare');
check('setup: the dialog opens in the flight', await until(`document.getElementById('shareDlg').open`, 8000));
const a = await v3('({ pos: v3.cam.pos, p: v3.aimP.p })');
await sleep(2500);   // the time it takes to read it and tap Copy
await click('plClose');
const b = await v3('({ pos: v3.cam.pos, live: v3.aimP.cam.target.every((x, k) => x === v3.cam.target[k]) })');
check('the dialog closed: the eye is where the place was shared', dist(a.pos, b.pos) < 1, `it flew ${dist(a.pos, b.pos).toFixed(1)} mm on`);
check('...and the shared point is still the chosen one', b.live);
done();
