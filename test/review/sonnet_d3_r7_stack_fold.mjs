// ClearEvo.com DICOM Viewer - review round 7 (reviewer S): sonnet_d3_r7_stack_fold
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
// WHAT IS WRONG: v3Squeeze() (app.js) folds the 3D panel beside the slice view only when #main is under 84 + 140 + 140 =
// 364 px high, but the stacked 3D panel is min-height 200 px. A 360 x 640 phone (the commonest size) leaves #main 370-382
// px: stacked, the panel starts at y 371 and ends at 572, 54-66 px BELOW #main's bottom edge (#main scrolls, but both
// views swallow swipes). While the 3D builds, the progress box is centred in that panel, so Cancel (and Continue after a
// stop, the move pad and the bottom of the picture) lie under the fold: the patient cannot stop the build.
// EXPECTED: wherever the panel is shown stacked, its bottom (and so Cancel / Continue / the move pad) is inside #main:
// the squeeze threshold must use the panel's real minimum (84 + 140 + 200), or the panel's min-height must give way.
// WHERE: public/dicom/app.js v3Squeeze `m.clientHeight < 84 + 140 + 140` against index.html #vol3d{min-height:200px}.
import { session, connect, H, sleep } from './sonnet_d3_r7_lib.mjs';

const c = await connect();
const X = `(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), m = R('main'), p = R('vol3d'), b = R('vCancel');
  return { main: [Math.round(m.top), Math.round(m.bottom)], panelBottom: Math.round(p.bottom), cancel: [Math.round(b.top), Math.round(b.bottom)], cls: document.getElementById('main').className }; })()`;
for (const [w, h, lang] of [[360, 640, 'en'], [360, 640, 'th'], [360, 600, 'en']]) {
  await session(w, h, true, { c, lang, delay: 150, wait: 'building' });
  const r = await c.evalJs(X);
  c.check(`${w}x${h} ${lang}: the panel (and Cancel) is inside the visible main area while building`, r.panelBottom <= r.main[1] && r.cancel[1] <= r.main[1], JSON.stringify(r));
  await c.evalJs(`document.getElementById('vCancel').click(); 1`);
  await sleep(400);
  const g = await c.evalJs(`(() => { const R = (id) => document.getElementById(id).getBoundingClientRect(), m = R('main'), b = R('vGo'); return { goBottom: Math.round(b.bottom), mainBottom: Math.round(m.bottom), hidden: document.getElementById('vGo').hidden }; })()`);
  c.check(`${w}x${h} ${lang}: Continue is inside the visible main area after a stop`, !g.hidden && g.goBottom <= g.mainBottom, JSON.stringify(g));
}
c.finish();
