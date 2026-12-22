// ClearEvo.com DICOM Viewer - review round 5 (reviewer S): ticking a layer back after the slider was walked to 0 with the keyboard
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
// WHAT IS WRONG: round 4 remembers "where the slider was let go" in the slider's change event. A mouse or finger drag sends
// one change at its end (at 0: ignored, so the value before the drag is kept). A keyboard sends a change on EVERY key press:
// PageDown from 100 % passes 90, 80 ... 10 and each is "let go", so the remembered value is 10 % (arrow keys: 5 %, the
// guard). Ticking the box then brings the layer back at 10 %: a ticked box over a layer that looks off, the case round 4
// fixed for the mouse. Keyboard users (and screen-reader users, who have only the keyboard) get the old defect.
// EXPECTED: after PageDown x10 on the 3D slider, ticking the 3D box restores a visible opacity (>= 25 %), as after a drag.
// WHERE: public/dicom/app.js $('vOp3').onchange / $('vOpS').onchange (op3Last / opSLast are updated on every keyboard step).
import { session, connect, H } from './sonnet_d3_r5_lib.mjs';

const c = await connect();
await session(1440, 900, false, { c });
for (const [name, box, rng] of [['3D', 'v3On', 'vOp3'], ['Slice', 'vSlOn', 'vOpS']]) {
  await c.evalJs(`document.getElementById('${rng}').focus()`);
  for (let i = 0; i < 10; i++) {
    for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 });
  }
  const off = await c.evalJs(`[+document.getElementById('${rng}').value, document.getElementById('${box}').checked]`);
  await c.evalJs(`document.getElementById('${box}').click()`);
  const back = await c.evalJs(`+document.getElementById('${rng}').value`);
  c.check(`${name}: PageDown x10 walks the slider to 0 and unticks the box (${off})`, off[0] === 0 && off[1] === false);
  c.check(`${name}: ticking the box again brings the layer back at a visible opacity (>= 25 %)`, back >= 25, `slider says ${back} %`);
}
c.finish();
