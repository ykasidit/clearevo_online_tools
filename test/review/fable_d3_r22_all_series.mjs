// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): a place shared from "All series" lands the other person in another volume, the eye moved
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
// Runner: test/review/fable_d3_r22_run.sh (own Chrome with WebGL on CDP 9620, own page server on 8620).
//
// WHAT IS WRONG: the link carries the eye, the look, the layers, the window and the Detail box, but not WHICH volume
// the sender was looking at: "This series" or "All series" (v3.src). The receiver's page builds whatever its own
// setting says - on a fresh phone "This series". A sender who had the scan's series joined in one view (3 series here)
// shares a place; the receiver lands in the volume of ONE series: what the other series showed is not there, and the
// eye is not where the link put it either, because camAim holds the eye within reach of the (now smaller) volume -
// here it lands 23 mm nearer (z 240.1 -> 216.8), so the picture is drawn larger. Nothing says so: the toast is "The
// shared place: ..." as for a faithful landing.
//  - looked at (412 x 915, both sides): sender "3 series in one view / 64x64x73", receiver "S3 CT VOL axial /
//    64x64x40", the slice's frame visibly larger on the receiver's screen.
// WHO IT HURTS: the owner showing a relative or a doctor "look at this, here": with All series on (it is remembered,
// so it stays on once chosen) the other person sees less than he did - a point he aimed at in tissue that only another
// series covers is in empty space on their screen - and neither of them can know the two pictures differ.
// EXPECTED: the landing shows the sender's volume: the link says "all series" and the receiver's page builds that
// (for this landing; it need not change what is remembered), with the eye where the link put it.
// WHERE: public/dicom/place-logic.js placeLink / parsePlace (no field for the source), public/dicom/app.js
// placeShare (v3.src not put in), v3PlaceIn / v3PlaceNow (not applied).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, hold, settle, share, hashOf, drop, dataFiles, until, built, state, near, check, done, H, errors } from './fable_d3_r22_lib.mjs';

// the sender: a phone, "All series" chosen earlier (remembered), a point aimed on the slice view
await person({ keep: { ce_3d_src: 'all' } });
check('setup: the scan opens and its 3D builds', await openScan());
await click('vwSlice'); await settle(); await hold(0.6, 0.45); await settle();
const me = await state(), msg = await share();
await click('plClose');
check('premise: the sender looks at the joined volume (3 series) with a point aimed', me.src === 'all' && me.set === 3 && !!me.p, JSON.stringify(me));

// the receiver: a fresh phone, the link, then their own copy of the scan
await person({ hash: hashOf(msg) });
await drop(dataFiles('vol_'));
const there = await until(`${H}.series().length === 3`) && await until(`${built} && ${H}.v3.aimP`, 90000);
await settle();
const you = await state();
check('premise: the receiver lands on the same image, the same point aimed', there && you.desc === me.desc && you.idx === me.idx && near(you.p, me.p, 0.02), JSON.stringify(you));
check('the receiver looks at the same volume as the sender (as many series joined)', you.set === me.set, `sender ${me.set} series, receiver ${you.set}`);
check('...from where the sender\'s eye was', near(you.pos, me.pos, 0.5), `sender ${me.pos.map((v) => v.toFixed(1))}, receiver ${you.pos.map((v) => v.toFixed(1))}`);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
