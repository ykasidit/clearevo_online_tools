// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): slice_wall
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
// WHAT IS WRONG: the Slice layer is on at 100 % by default and is opaque. A flight starts over the middle of the scan
// and a series opens on its middle slice, so on a sagittal or coronal series (the owner's own: "IAC Lt cor obl 0.6mm",
// "IAC Sag 0.6mm"...) the current slice is an upright wall through the flight path: the eye flies down a millimetre
// beside it and the wall, seen edge-on, hides everything on its far side - about half the picture, from the first
// frame to the last (on the owner's S7: see fable_d3_r11_real_scan.mjs). The owner asked "to see the whole" on the
// way down; nothing tells him that unticking Slice opens the other half.
// EXPECTED: during a flight the slice layer does not hide a large part of the 3D (it steps aside, goes faint, or is
// drawn only where it does not wall off the view): unticking "Slice" mid-flight changes at most a quarter of the
// picture.
// WHERE: public/dicom/app.js v3FlyRun / v3SliceLayer (sliceA: v3.opS, 1 by default); vol.js (see-through: addLayer(sCol, sA)
// where the march passes the plane, then A > 0.97 ends the ray).
// Data: gen_dicom.py's sagittal phantom (30 slices; it opens on slice 15 of 30, 1 mm from the middle).
import { H, openPhantom, click, flyTo, picture, diffShare, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

if (await openPhantom('VOL sagittal')) {
  const pre = await evalJs(`({ look: ${H}.v3.looks[${H}.v3.look].key, opS: ${H}.v3.opS, on: document.getElementById('vSlOn').checked })`);
  const flying = await flyTo(20);   // inside the ball
  const withSlice = await picture();
  await click('vSlOn');
  await settle();
  const without = await picture();
  check('premise: See-through, the slice layer at 100 %, the flight held mid-way', pre.look === 'glass' && pre.opS === 1 && pre.on && flying && await evalJs(`!!${H}.v3.fly && ${H}.v3.opS === 0`), JSON.stringify(pre));
  const share = diffShare(withSlice, without);
  check('mid-flight the slice layer hides at most a quarter of the picture', share <= 0.25, `${(share * 100).toFixed(0)} % of the picture is the slice wall (it changes when Slice is unticked)`);
  await click('vFly');
}
done();
