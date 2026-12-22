// ClearEvo.com DICOM Viewer - review round 4 (reviewer S): the three sliders of the 3D panel are 16 px high on a phone (floor: 24 px)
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
// WHAT IS WRONG: round 3 raised Cancel and the two tick labels to 24 px, but the sliders those ticks sit over - the 3D and
// Slice opacity sliders the owner made "the heart of the one view" - and the look's level slider are bare <input
// type=range> boxes 16 px high (#vCtl .vopr input{width:84px} sets only the width). On a phone the slider IS its box:
// a thumb 16 px tall that a finger has to hit, beside a row of other 24 px targets. House rule (CLAUDE.md section 10):
// 48 px as a goal, 24 px the floor.
// EXPECTED: each slider's box is at least 24 px high (e.g. height:24px or padding) on a phone, 360 and 390 px wide.
// WHERE: public/dicom/index.html #vCtl .vopr input, #vLevel (no height); app.js sets nothing.
import { session, connect } from './sonnet_d3_r4_lib.mjs';

const c = await connect();
for (const [w, h] of [[390, 844], [360, 740]]) {
  await session(w, h, true, { c });
  const r = await c.evalJs(`(() => { const o = {}; for (const id of ['vOp3', 'vOpS', 'vLevel']) { const b = document.getElementById(id).getBoundingClientRect(); o[id] = [Math.round(b.width), Math.round(b.height)]; } return o; })()`);
  for (const [id, [bw, bh]] of Object.entries(r)) c.check(`${w}x${h} phone: #${id} is at least 24 px high`, bh >= 24 && bw > 0, `${bw} x ${bh}`);
}
c.finish();
