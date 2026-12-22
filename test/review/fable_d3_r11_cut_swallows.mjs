// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): cut_swallows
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
// WHAT IS WRONG: in the Skin and Bone looks "Cut at slice" is on by default, and the cut takes away "the part of the 3D
// on your side of the current slice" (slicePlaneEye turns the plane to the eye). That is made for an eye outside the
// scan. In a Fly down the eye is INSIDE and moves along or through the current slice:
//  - a sagittal or coronal series (the owner's temporal-bone series are coronal / sagittal obliques): the slice is
//    upright, the eye flies down beside it, and the whole half of the head on the eye's side is cut away for the
//    whole flight: half the picture is the cut face seen edge-on (a grey smear), the other half is empty;
//  - an axial series: until the eye reaches the current slice everything above it is cut away (only the flat cut face
//    is seen), and from the moment the eye passes it everything BELOW is cut away: the picture is empty to the end.
// So with the defaults, Bone + Fly down never shows the bone the flight is for (measured on the owner's own series
// S7 as well: see fable_d3_r11_real_scan.mjs). Bone is the look that shows the roof of a canal as a solid surface.
// EXPECTED: during a flight the surface ahead of the eye is drawn (the cut does not swallow the eye's own side while
// it flies / while the eye is inside the scan): of the picture that the same eye shows with the cut off, at most a
// fifth is missing with the defaults.
// WHERE: public/dicom/app.js v3Paint (cut: v3.cut && !!pl && surface) with v3Plane -> slicePlaneEye(cam.pos); v3FlyRun
// leaves v3.cut as it is; public/dicom/vol.js main() (uCut: t0 = tp / t1 = min(t1, tp)).
// Data: gen_dicom.py's ball with a bone shell. The eye is held mid-flight with the test hook v3.flyTest.
import { H, openPhantom, setLook, click, flyTo, picture, drawnShare, lostShare, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

for (const [desc, z, what] of [['VOL sagittal', 45, 'beside an upright slice'], ['VOL axial', -8, 'below the current slice (inside the ball)']]) {
  if (!await openPhantom(desc))
    continue;
  await setLook('bone');
  const cutOn = await evalJs(`${H}.v3.cut && document.getElementById('vCut').getAttribute('aria-pressed') === 'true'`);
  const flying = await flyTo(z);
  const def = await picture();
  await click('vCut');   // the same eye, the cut off
  await settle();
  const uncut = await picture();
  const still = await evalJs(`!!${H}.v3.fly`);
  check(`${desc}: premise - the cut is on by default, the flight is held mid-way, and without the cut the eye sees bone`, cutOn && flying && still && drawnShare(uncut) > 0.3,
    `cut ${cutOn}, flying ${flying}/${still}, drawn without the cut ${(drawnShare(uncut) * 100).toFixed(0)} %`);
  const lost = lostShare(uncut, def);
  check(`${desc}: flying ${what}, Bone look, defaults: the bone ahead is drawn (at most 20 % of it missing)`, lost <= 0.2,
    `${(lost * 100).toFixed(0)} % of what the eye sees without the cut is empty with the defaults; drawn with the defaults ${(drawnShare(def) * 100).toFixed(0)} %`);
  await click('vFly');
}
done();
