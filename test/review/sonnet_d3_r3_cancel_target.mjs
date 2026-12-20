// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): Cancel (the only control during a build) and the two ticks are under 24 px on a phone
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
// WHAT IS WRONG: on a phone the build's Cancel is a link-button 44 x 19 px, and the 3D / Slice ticks are 15 px boxes whose
// labels are 17 px tall. The house goal for touch targets is 48 px (CLAUDE.md section 10) and WCAG 2.2 AA (2.5.8) allows no
// less than 24 x 24 CSS px; these are 19 and 15-17. The pad (44 px) and the Continue button (41 px) beside them are fine,
// so the one control a patient needs to stop a long build is the hardest to hit.
// EXPECTED: Cancel and the two tick labels are at least 24 x 24 px (48 px is the goal).
// WHERE: index.html #vCancel (class linkbtn), #vCtl .vop label / input[type=checkbox]{width:15px;height:15px}.
import { session } from './sonnet_d3_r3_lib.mjs';

const c = await session(390, 844, true, { delay: 400, wait: 'building' });
const r = await c.evalJs(`(() => { const o = {}; for (const [k, e] of [['cancel', document.getElementById('vCancel')], ['3D tick', document.getElementById('v3On').closest('label')], ['Slice tick', document.getElementById('vSlOn').closest('label')]]) {
  const b = e.getBoundingClientRect(); o[k] = [Math.round(b.width), Math.round(b.height)]; } return o; })()`);
for (const [k, [w, h]] of Object.entries(r)) c.check(`${k} is at least 24 x 24 px on a phone`, w >= 24 && h >= 24, `${w} x ${h}`);
c.finish();
