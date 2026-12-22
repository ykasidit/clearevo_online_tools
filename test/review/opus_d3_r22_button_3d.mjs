// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): on a phone the toolbar's 3D button turns the 3D on without showing it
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
// WHAT IS WRONG: on a phone with the slice view up (any 2D tool brings it) the toolbar's "3D" button is lit. A tap throws
// the built volume away and nothing in the picture changes; a second tap builds it all again - behind the slice view: the
// button turns the 3D on but does not show it, since the view asked for is still the slice.
// WHO IT HURTS: a phone user after Measure or Brightness, looking for the 3D where the page has always had it.
// EXPECTED: turning the 3D on with its button shows the 3D.
// WHERE: public/dicom/app.js $('b3d').onclick (v3.view untouched).
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { PHONE, person, openVol, click, shown, sleep, until, built, v3, check, done } from './opus_d3_r22_lib.mjs';

await person(PHONE);
await openVol('VOL axial');
await click('tMeasure');
await sleep(200);
check('setup: a 2D tool brought the slice view', !(await shown('vol3d')) && await shown('viewport'));
await click('b3d');
await sleep(300);
if (!(await v3('v3.on'))) await click('b3d');   // it was turned off: on again
check('setup: the 3D is on and built', await v3('v3.on') && await until(built));
await sleep(300);
check('the 3D turned on with its button is on the screen', await shown('vol3d'), `3D in sight: ${await shown('vol3d')}, slice: ${await shown('viewport')}`);
done();
