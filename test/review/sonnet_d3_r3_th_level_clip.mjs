// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): Thai on a narrow desktop window: the level value is clipped out of the panel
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
// WHAT IS WRONG: at 701-760 px wide the 3D panel is 255-284 px and its controls wrap (not tight). In Thai the level row
// (#vLevelLbl: "ความเข้มของชั้น" + slider + value, white-space:nowrap, slider min 60 px) is wider than the panel, and the
// panel is overflow:hidden: the value ("50 %", #vLevelTxt) is cut off at the right edge (35 px outside at 701 px, 16 px at
// 740). The one number that says what the Layers slider does is invisible; the page does not scroll to it.
// EXPECTED: every control of the panel lies inside the panel in Thai as in English (the row wraps or shrinks).
// WHERE: index.html #vLevelLbl{flex:1 1 auto;white-space:nowrap} #vLevel{flex:1 1 60px;min-width:60px} #vLevelTxt{min-width:58px}.
import { session, connect } from './sonnet_d3_r3_lib.mjs';

const c = await connect();
for (const w of [701, 740]) {
  await session(w, 900, false, { c, lang: 'th' });
  const r = await c.evalJs(`(() => { const p = document.getElementById('vol3d').getBoundingClientRect(), t = document.getElementById('vLevelTxt').getBoundingClientRect();
    return { panelRight: Math.round(p.right), valueRight: Math.round(t.right), lang: document.documentElement.lang }; })()`);
  c.check(`${w} px wide, Thai: the level value is inside the 3D panel`, r.valueRight <= r.panelRight + 1, JSON.stringify(r));
}
c.finish();
