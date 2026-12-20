// ClearEvo.com DICOM Viewer - review round 4 (reviewer S): dragging a layer's slider to 0 and ticking the box again brings the layer back at 1 %, still invisible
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
// WHAT IS WRONG: the owner's rule for the two layer controls is "tick = 0 % or back where it was". Back where it was is
// remembered as the last NON-ZERO value the slider passed (v3OpSet: `if (x > 0) v3.op3Last = x`). A person who drags the
// 3D slider down to 0 (to look at the slice alone) sends 99, 98, ... 2, 1, 0: the remembered value is 1 %. Ticking the box
// then shows a ticked box, a slider at "1 %" and no 3D at all: the control that is meant to be self-explaining looks
// broken. The same holds for the Slice layer (opSLast).
// EXPECTED: ticking again restores a visible opacity - the value the slider had when it started its trip to 0 (here
// 100 %), or at the very least not a value under 25 %.
// WHERE: public/dicom/app.js v3OpSet (op3Last / opSLast are overwritten by every step of a drag), $('v3On').onchange.
import { session, connect, H } from './sonnet_d3_r4_lib.mjs';

const c = await connect();
await session(1440, 900, false, { c });
for (const [name, box, rng, key] of [['3D', 'v3On', 'vOp3', 'op3'], ['Slice', 'vSlOn', 'vOpS', 'opS']]) {
  // a drag from 100 % to 0 % in single steps, as a mouse or finger on a slider sends them
  await c.evalJs(`(() => { const r = document.getElementById('${rng}'); for (let v = 99; v >= 0; v--) { r.value = String(v); r.dispatchEvent(new Event('input')); } return 1; })()`);
  const off = await c.evalJs(`[document.getElementById('${box}').checked, ${H}.v3.${key}]`);
  await c.evalJs(`(() => { const b = document.getElementById('${box}'); b.checked = true; b.dispatchEvent(new Event('change')); return 1; })()`);
  const back = await c.evalJs(`+document.getElementById('${rng}').value`);
  c.check(`${name}: the slider dragged to 0 unticks the box (${off})`, off[0] === false && off[1] === 0);
  c.check(`${name}: ticking the box again brings the layer back at a visible opacity (>= 25 %), not at the last step of the drag`, back >= 25, `slider says ${back} %`);
}
c.finish();
