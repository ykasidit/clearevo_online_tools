// ClearEvo.com DICOM Viewer - review round 7 (reviewer S): sonnet_d3_r7_th_narrow_buttons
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
// WHAT IS WRONG: side by side in a narrow phone (A+ at 120 % on 360 x 640, or 320 x 568) the 3D panel is 160-180 px wide
// and 170-175 px high; in Thai the progress / message text wraps to 3-4 lines, the box (text + bar + button) is 140-170 px
// and is centred under the controls, so it runs out of the panel: Cancel (while building) and Continue (after a stop) are
// cut by the panel's bottom edge - Cancel keeps ~20 px of its 38 visible, under the 24 px floor.
// EXPECTED: Cancel and Continue lie wholly inside the 3D panel (the box scrolls, wraps tighter or the text shortens).
// WHERE: public/dicom/index.html #vol3d.tight #vProg,#vMsg (top: ctlh + half the rest, no max-height / overflow).
import { session, connect, sleep } from './sonnet_d3_r7_lib.mjs';

const c = await connect();
const X = (id) => `(() => { const R = (i) => document.getElementById(i).getBoundingClientRect(), p = R('vol3d'), b = R('${id}');
  return { panel: [Math.round(p.top), Math.round(p.bottom)], btn: [Math.round(b.top), Math.round(b.bottom)], w: Math.round(p.width) }; })()`;
for (const [w, h, z] of [[360, 640, 120], [320, 568, 0]]) {
  await session(w, h, true, { c, lang: 'th', zoom: z || undefined, delay: 150, wait: 'building' });
  const a = await c.evalJs(X('vCancel'));
  c.check(`${w}x${h} at ${z || 100} % th: Cancel is wholly inside the panel`, a.btn[0] >= a.panel[0] && a.btn[1] <= a.panel[1], JSON.stringify(a));
  await c.evalJs(`document.getElementById('vCancel').click(); 1`);
  await sleep(500);
  const g = await c.evalJs(X('vGo'));
  c.check(`${w}x${h} at ${z || 100} % th: Continue is wholly inside the panel`, g.btn[0] >= g.panel[0] && g.btn[1] <= g.panel[1], JSON.stringify(g));
}
c.finish();
