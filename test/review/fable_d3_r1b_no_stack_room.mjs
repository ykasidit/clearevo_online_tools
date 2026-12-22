// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): a CD with nothing to build in 3D still gives half the screen to the 3D panel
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
// WHAT IS WRONG: 3D is on by default and v3Show() shows the panel whenever a series is selected. On a CD where
// NO series is a stack (an X-ray, an ultrasound clip, a single picture) the panel can never show anything, yet it
// takes half of the image area to say "This series is one picture or a clip ... Pick another series." - there is
// no other series to pick. On a 360 px phone the picture the person came to see is drawn in a 189 px high strip
// instead of 379 px; on a desktop it gets half the width.
// WHO IT HURTS: the patient with an X-ray or ultrasound CD (the 2D viewer they had in 1.8.0 got half as big, and
// the advice on screen cannot be followed); the doctor reading a clip at half size.
// EXPECTED: when no series of the CD can be a 3D stack the panel does not take room from the slice view (and it
// never tells the person to pick a series that does not exist).
import { connect, H, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const size = () => c.evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()`);
for (const [w, h, mobile, name] of [[360, 740, true, 'phone 360x740'], [1440, 900, false, 'desktop 1440x900']]) {
  await c.load(w, h, mobile);
  await c.drop(DATA, ['us_clip.dcm']);
  await c.until(`${H}.series().length === 1 && ${H}.frame && !document.getElementById('slice').disabled`, 20000);
  await sleep(500);
  const on = await size();
  const msg = await c.evalJs(`document.getElementById('vol3d').hidden || document.getElementById('vMsg').hidden ? '' : document.getElementById('vMsgTxt').textContent`);
  await c.evalJs(`document.getElementById('b3d').click()`);   // 3D off: the 1.8.0 layout
  await sleep(400);
  const off = await size();
  c.check(`${name}: a clip-only CD keeps (nearly) the whole image area for the picture by default`, on.w * on.h >= 0.9 * off.w * off.h, `slice view ${on.w}x${on.h} px with the default, ${off.w}x${off.h} px with 3D off`);
  c.check(`${name}: the panel does not say "Pick another series" when the CD has no other series`, !/Pick another series/.test(msg), msg);
}
c.finish();
