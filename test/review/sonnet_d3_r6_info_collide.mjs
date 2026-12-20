// ClearEvo.com DICOM Viewer - review round 6 (reviewer S): scan info under the progress and message text in a short panel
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
// WHAT IS WRONG: in a short panel ("tight": phones, sideways) the controls moved to the top and the picture info (series
// name, size, voxel) sits just under them at the left; progress and messages are centred in the area under the controls,
// which is only 100-150 px high. The progress text ("Building 3D: 10 of 40 slices") and the message text ("3D stopped at
// ...", "Ready") are drawn over the info lines - two texts on top of each other, neither readable. A patient waiting for
// the build sees garbage where the status should be.
// EXPECTED: in a tight panel the info does not overlap the progress / message text (or Cancel / Continue).
// WHERE: public/dicom/index.html #vol3d.tight #vInfo (top ctlh+6, left) versus #vProg,#vMsg (centred in the rest).
import { session, connect, sleep } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
const X = `(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), i = R('vInfo'), r = [];
  for (const id of ['vProgTxt', 'vCancel', 'vMsgTxt', 'vGo']) { const b = R(id); if (b.width && i.left < b.right && b.left < i.right && i.top < b.bottom && b.top < i.bottom) r.push(id); } return r.join(','); })()`;
for (const [w, h, lang] of [[360, 640, 'en'], [360, 640, 'th'], [740, 360, 'en'], [844, 390, 'en']]) {
  await session(w, h, true, { c, lang, delay: 150, wait: 'building' });
  const a = await c.evalJs(X);
  await c.evalJs(`document.getElementById('vCancel').click(); 1`);
  await sleep(500);
  const b = await c.evalJs(X);
  c.check(`${w}x${h} ${lang}: the info does not overlap the progress text (building) or the message (stopped)`, !a && !b, `building: [${a}] stopped: [${b}]`);
}
c.finish();
