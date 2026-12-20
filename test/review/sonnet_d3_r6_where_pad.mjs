// ClearEvo.com DICOM Viewer - review round 6 (reviewer S): the 'inside the scan' tag and the move pad in a short panel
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
// WHAT IS WRONG: the tag that says "inside the scan" sits at the top right under the controls row; in a short sideways
// panel (740 x 360, 780 x 360) the compact move pad's two rows reach up to the same place, so the tag is half covered by
// buttons - the one sentence that tells a patient why the picture looks strange.
// EXPECTED: with the camera inside the scan the tag does not overlap the move pad.
// WHERE: public/dicom/index.html #vol3d.tight #vWhere{top:calc(var(--ctlh) + 8px)} versus #vPad (bottom 8px, 2 x 30 px).
import { session, connect, H, sleep } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
for (const [w, h, lang] of [[740, 360, 'en'], [740, 360, 'th'], [780, 360, 'en']]) {
  await session(w, h, true, { c, lang });
  for (let i = 0; i < 4; i++) { await c.evalJs(`document.getElementById('vcv').dispatchEvent(new WheelEvent('wheel', { deltaY: -500, bubbles: true, cancelable: true })); 1`); await sleep(100); }
  await sleep(400);
  const r = await c.evalJs(`(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), a = R('vWhere'), b = R('vPad');
    return { text: document.getElementById('vWhere').textContent, over: a.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, where: [a.left, a.top, a.right, a.bottom].map(Math.round), pad: [b.left, b.top, b.right, b.bottom].map(Math.round) }; })()`);
  c.check(`${w}x${h} ${lang}: the "inside the scan" tag is shown and clear of the move pad`, !!r.text && !r.over, JSON.stringify(r));
}
c.finish();
