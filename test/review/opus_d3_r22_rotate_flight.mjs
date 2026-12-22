// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): a tablet turned upright in a flight hides the 3D and flies on unseen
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
// WHAT IS WRONG: only the 3D | Slice switch pauses a flight nobody sees (v3ViewSet); when the size changes (a tablet turned
// upright, a window made narrow) v3Layout goes from both views to one without it. And a 2D tool tapped while both views
// are on screen already counts as "asked for the slice view", so the one that stays is the slice view.
// WHO IT HURTS: on a 1280 x 800 tablet: Brightness, Fly down, turn the tablet: the picture that was flying is gone and the
// flight goes on behind the slice view to its end.
// EXPECTED: the flight stays in sight, or waits where it is ("a flight nobody sees waits").
// WHERE: public/dicom/app.js v3Layout / v3ViewSet.
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { person, openVol, click, size, shown, sleep, v3, check, done } from './opus_d3_r22_lib.mjs';

await person([1280, 800, true]);
await openVol('VOL axial');
await click('tWL');
check('setup: both views on the tablet, the 3D stays in sight after a 2D tool', await shown('vol3d') && await shown('viewport'));
await click('vFly');
await sleep(400);
check('setup: it flies', await v3('!!v3.fly'));
await size([800, 1280, true]);
await sleep(600);
const z0 = (await v3('v3.cam')).pos[2];
await sleep(1000);
const z1 = (await v3('v3.cam')).pos[2], seen = await shown('vol3d');
check('turned upright: the flight is in sight, or it waits', seen || Math.abs(z1 - z0) < 0.01, `3D in sight: ${seen}, the eye went from z ${z0.toFixed(1)} to ${z1.toFixed(1)} mm in a second`);
done();
