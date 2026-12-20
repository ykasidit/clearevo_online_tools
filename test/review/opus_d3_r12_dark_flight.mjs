// ClearEvo.com DICOM Viewer - review round 12 (reviewer Opus): with the 3D layer off, Fly down flies over a black picture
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
// WHAT IS WRONG. The panel has two layers, "3D" and "Slice"; a person who unticks 3D sees the current slice alone,
// placed in the box. Round 11 (e105b74) hides the slice layer for the whole flight (v3SliceA in public/dicom/app.js:
// `v3.fly ? 0 : v3.opS`), and Fly down starts with the 3D layer off all the same (its onclick refuses only while
// nothing is built). So the flight draws nothing at all: the picture is the bare background from the first frame to
// the last (about 20 s), with the button pressed. A tap on that picture does nothing either (v3Tap returns with the 3D
// layer off) and Save says "nothing to show". The same check already exists for Save (v3NothingYet when neither layer
// draws) and, since round 11, for a flight before anything is built.
// WHO IT HURTS. A reader who turned the 3D layer off to look at the slice in place, then taps Fly down: a black
// window and a flight that shows nothing of what it says.
// EXPECTED. With the 3D layer off, Fly down either starts no flight (and says there is nothing to fly through) or
// draws something on the way (the picture is not empty mid-flight).
// Data: gen_dicom.py's axial phantom.
import { H, openPhantom, click, flyTo, picture, drawnShare, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

if (await openPhantom('VOL axial')) {
  await click('v3On');   // 3D off: the slice alone
  await settle();
  const pre = await picture();
  const p = await evalJs(`({ op3: ${H}.v3.op3, opS: ${H}.v3.opS })`);
  check('premise: the 3D layer is off and the slice layer draws the slice', p.op3 === 0 && p.opS === 1 && drawnShare(pre) > 0.05, JSON.stringify({ ...p, drawn: drawnShare(pre) }));
  await flyTo(0);
  const s = await evalJs(`({ fly: !!${H}.v3.fly, z: ${H}.v3.cam.pos[2] })`);
  const drawn = s.fly ? drawnShare(await picture()) : 1;
  check('with the 3D layer off, Fly down starts no flight or draws something on the way', !s.fly || drawn > 0.05,
    `flying (eye at z ${s.z.toFixed(0)} mm) over a picture that is ${(drawn * 100).toFixed(1)} % drawn`);
  if (s.fly) await click('vFly');
}
done();
