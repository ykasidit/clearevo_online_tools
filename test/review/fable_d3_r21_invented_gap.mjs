// ClearEvo.com DICOM Viewer - review round 21 (reviewer F, the merge): invented_gap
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
// WHAT IS WRONG: a series whose images carry no ImagePositionPatient, no SliceThickness and no SpacingBetweenSlices
// (nothing that says how far one image is from the next: X-ray views, mammography views, greyscale ultrasound stills,
// secondary captures - any two or more greyscale pictures of one size in a series) is built into a 3D volume with the
// distance between images made up (stack_info: the smaller pixel spacing), and the panel then states it as a
// measurement: "128x256x5 - voxel 1.00 mm across, 0.50 mm between slices". The only note is "orientation unknown (no
// position tags): no L/R letters" - about the letters, not about the depth. The proportions of the picture along the
// stack are invented, and so is the number.
// WHO IT HURTS: the person who opens a CD of plain X-rays or stills: the 3D panel (on by default) shows their separate
// pictures as one solid of a stated thickness; anyone who reads "0.50 mm between slices" as a fact about the scan.
// The site's own rule: a number on screen is the scan's, never a guess ("never an invented surface", README).
// EXPECTED: where no tag gives the distance between the images the panel does not state one (it says the distance is
// not known, or such a series is "one picture or a clip", as for a time series - round 1).
// WHERE: rust/dicom3d/src/lib.rs stack_info (`_ => dc.min(dr)` when there is no position and no thickness),
// public/dicom/app.js v3SetInfo (T.v3Voxel with the made-up gap), i18n.js v3NoOrient.
//
// Runner: test/review/fable_d3_r21_run.sh. Data: gen_dicom.py's ct1..ct5 (synthetic: PixelSpacing only, no
// position, orientation or thickness tags).
import { H, load, drop, until, evalJs, sleep, check, done } from './fable_d3_r11_lib.mjs';

await load('this');
await drop(['ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm']);
const ok = await until(`${H}.series().length === 1 && !!${H}.cur`) && await until(`!${H}.v3.job`, 60000);
await sleep(1500);
check('setup: the five pictures without position or thickness tags open as one series', ok);
if (ok) {
  const st = await evalJs(`(() => { const s = ${H}.v3.stacks.get(0); return s ? { positioned: s.positioned, gap: s.gap } : null; })()`);
  const info = await evalJs(`document.getElementById('vInfo').innerText`);
  const msg = await evalJs(`(document.getElementById('vMsg').hidden ? '' : document.getElementById('vMsgTxt').innerText)`);
  console.log(`  the panel: ${JSON.stringify(info)} ${JSON.stringify(msg)}; the stack: ${JSON.stringify(st)}`);
  check('premise: nothing in the files says how far apart the images are', !st || st.positioned === false);
  check('the panel states no distance between the images that no tag gave', !/[\d.]+ mm between slices/.test(info), info.split('\n')[1] || '');
}
done();
