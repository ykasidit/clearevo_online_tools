// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): on a phone held sideways the move pad sits over the build message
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
// WHAT IS WRONG: the move pad (#vPad, z-index 2, bottom-right of the 3D panel) is drawn over the progress box (#vProg) and the
// message box (#vMsg), which are centred in the same short panel. At 844x390 (a phone sideways - the normal way to look at a
// scan) the pad's top row covers the end of "Building 3D: N of M slices" and of "3D stopped at N of M slices.", so the
// words the build is about are cut by arrow buttons.
// EXPECTED: nothing of the progress or message text is covered by the pad (hide the pad while a box is up, or lay them out apart).
// WHERE: index.html #vPad{z-index:2;right:8px;bottom:...} vs #vProg,#vMsg{top:42%}; app.js v3Fit places the pad.
import { session, H } from './sonnet_d3_r3_lib.mjs';

const c = await session(844, 390, true, { delay: 400, wait: 'building' });
const covered = (id) => c.evalJs(`(() => { const n = document.getElementById('${id}'), rg = document.createRange(); rg.selectNodeContents(n);
  const r = rg.getBoundingClientRect(), t = document.elementFromPoint(r.right - 3, r.top + r.height / 2);
  return { right: Math.round(r.right), hit: t ? (t.id || t.tagName) + (t.dataset && t.dataset.move ? ':' + t.dataset.move : '') : null, pad: !!(t && t.closest('#vPad')) }; })()`);
const a = await covered('vProgTxt');
c.check('the end of the progress text is not under the move pad', !a.pad, JSON.stringify(a));
await c.evalJs(`document.getElementById('vCancel').click()`);
await c.until(`!document.getElementById('vMsg').hidden`, 5000);
const b = await covered('vMsgTxt');
c.check('the end of the stopped-build message is not under the move pad', !b.pad, JSON.stringify(b));
c.finish();
