// ClearEvo.com DICOM Viewer - review round 12 (reviewer F): pause_wall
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
// WHAT IS WRONG: round 11 set the slice layer and "Cut at slice" aside for a flight "and back when it stops", and gave
// the flight a pause ("a second tap pauses where it is, the next goes on"). The two meet badly: a pause counts as
// "stopped" (v3.fly is null), so the moment the person pauses to LOOK at what the flight has reached - the eye is
// still inside the scan, beside or past the current slice - the cut comes back and takes the eye's own side away, and
// the slice layer comes back as the wall it was. With the defaults:
//  - Bone look (Cut at slice on): the bone in front of the paused eye vanishes (round 11's cut_swallows, now at the
//    pause instead of during the flight);
//  - See-through (Slice 100 %): the picture the eye paused on is covered by the slice again (round 11's slice_wall).
// A pause is how a person studies a spot (the owner: fly down to the superior canal, stop there, look, turn); it is
// also the state in which "steering while paused" happens. The picture must not change because the eye stopped.
// EXPECTED: the picture just after a pause is the picture just before it (the eye did not move): at most a fifth of
// the bone drawn while flying is missing while paused, and at most a quarter of the see-through picture differs.
// WHERE: public/dicom/app.js v3SliceA / v3CutOn (they ask v3.fly only), vFly.onclick (pause: v3.fly = null,
// flyPaused = true), v3FlyButton (the dimmed controls and their note follow v3.fly too).
// Data: gen_dicom.py's ball with a bone shell. The eye is held mid-flight with the test hook v3.flyTest.
import { H, openPhantom, setLook, click, flyTo, picture, drawnShare, diffShare, lostShare, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

const pct = (x) => `${(x * 100).toFixed(0)} %`;
if (await openPhantom('VOL sagittal')) {
  // Bone, defaults: Cut at slice is on
  await setLook('bone');
  let flying = await flyTo(45);
  const fly1 = await picture();
  const eye1 = await evalJs(`${H}.v3.cam.pos`);
  await click('vFly');   // the second tap: pause
  await settle();
  const paused1 = await picture();
  const st1 = await evalJs(`({ fly: !!${H}.v3.fly, paused: ${H}.v3.flyPaused, pos: ${H}.v3.cam.pos, cut: ${H}.v3.cut })`);
  const same1 = Math.hypot(st1.pos[0] - eye1[0], st1.pos[1] - eye1[1], st1.pos[2] - eye1[2]) < 0.5;
  check('premise: Bone look, Cut at slice on (default); the flight is paused mid-way, the eye where it was, and it saw bone while flying',
    flying && !st1.fly && st1.paused && st1.cut && same1 && drawnShare(fly1) > 0.3, `${JSON.stringify(st1)}, drawn while flying ${pct(drawnShare(fly1))}`);
  const lost = lostShare(fly1, paused1);
  check('Bone look, defaults: the bone the eye saw while flying is still there when it pauses (at most 20 % missing)', lost <= 0.2,
    `${pct(lost)} of the bone drawn while flying is empty once paused (drawn: flying ${pct(drawnShare(fly1))}, paused ${pct(drawnShare(paused1))})`);
  await click('vReset');
  // See-through, defaults: Slice at 100 %
  await setLook('glass');
  await settle();
  flying = await flyTo(45);
  const fly2 = await picture();
  await click('vFly');
  await settle();
  const paused2 = await picture();
  const st2 = await evalJs(`({ fly: !!${H}.v3.fly, paused: ${H}.v3.flyPaused, opS: ${H}.v3.opS })`);
  check('premise: See-through, Slice 100 % (default); the flight is paused mid-way', flying && !st2.fly && st2.paused && st2.opS === 1, JSON.stringify(st2));
  const wall = diffShare(fly2, paused2);
  check('See-through, defaults: pausing does not put the slice back over the picture (at most a quarter of it changes)', wall <= 0.25,
    `${pct(wall)} of the picture changes at the pause`);
  await evalJs(`(document.getElementById('vReset').click(), ${H}.v3.flyTest = 0, 1)`);
}
done();
