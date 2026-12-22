// ClearEvo.com DICOM Viewer - review round 12 (reviewer Opus): pausing a flight brings the slice wall and the cut back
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
// WHAT IS WRONG. Round 11 (e105b74) steps the slice layer and "Cut at slice" aside during a flight (v3SliceA,
// v3CutOn in public/dicom/app.js: `v3.fly ? 0 : ...`) because, with the eye inside the scan, an upright slice is a
// wall beside the eye and the cut takes away the eye's own side. A second tap on Fly down pauses the flight - and a
// pause sets v3.fly to null, so at that instant both come back although the eye is still where the flight left it,
// inside the scan, waiting to go on. The picture the person stopped to look at is replaced: on the sagittal phantom
// held mid-way, about 40 % of it changes (the wall and the cut), and the next tap (go on) shows the flight's picture
// again.
// WHO IT HURTS. Anyone who pauses the fly-through to look at what they are passing (what a pause is for): the view
// they paused on turns into the one round 11 removed from the flight.
// EXPECTED. While a flight is paused (the eye where it stopped, the next tap goes on) the picture is the flight's:
// at most a quarter of it differs from the picture just before the pause; Reset or the end of the flight brings the
// layer and the cut back.
// Data: gen_dicom.py's sagittal phantom (defaults: See-through, Slice 100 %, Cut on).
import { H, openPhantom, click, flyTo, picture, diffShare, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

if (await openPhantom('VOL sagittal')) {
  const flying = await flyTo(20);   // the eye inside the ball
  const before = await picture();
  const eye0 = await evalJs(`${H}.v3.cam.pos`);
  await click('vFly');   // the second tap: pause
  await settle();
  const paused = await picture();
  const s = await evalJs(`({ fly: !!${H}.v3.fly, paused: ${H}.v3.flyPaused, eye: ${H}.v3.cam.pos, cut: ${H}.v3.cut, opS: ${H}.v3.opS })`);
  const moved = Math.hypot(s.eye[0] - eye0[0], s.eye[1] - eye0[1], s.eye[2] - eye0[2]);
  check('premise: held mid-flight, the tap paused it where it was (Cut on, Slice 100 %)', flying && !s.fly && s.paused && moved < 0.5 && s.cut && s.opS === 1, JSON.stringify({ ...s, moved }));
  const share = diffShare(before, paused);
  check('the paused picture is the flight\'s: at most a quarter of it changes at the pause', share <= 0.25, `${(share * 100).toFixed(0)} % of the picture changes when the flight is paused (the slice wall and the cut come back)`);
}
done();
