// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): the 3D panel on small screens, with A+ and beside its own controls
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
// WHAT IS WRONG (three layout defects, each measured on the real page):
//   (a) Desktop 1440x900: the level read-out (#vLevelTxt, "-300 HU") is drawn UNDER the "Cut at slice" button:
//       #vLevelLbl has min-width:0 and overflows its flex slot, so the number the slider sets cannot be read.
//   (b) Phone 360x740 with the page's own A+ pressed three times (130 %): the 3D canvas is 0 px high - the panel
//       is only its controls, they overlap the slice view (105 px high) and the info text overlaps the selects.
//       3D is on by default, so this is what a person who needs bigger text gets on opening a CD.
//   (c) Phone turned sideways (740x360, wider than the 700 px breakpoint so the desktop layout applies): the 3D
//       canvas is 54 px high between the info text and three rows of controls.
// WHO IT HURTS: the patient on a phone (b, c) - no 3D to see and a slice view squeezed by a panel that shows
// nothing; the doctor (a) - the surface threshold in HU is the one number of the 3D view and it is covered.
// EXPECTED: the read-out is fully visible beside the buttons; where the panel cannot give the 3D canvas a usable
// height (100 px here) it must not take the room from the slice view (fold away / scroll), at every A-/A+ step.
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
const rect = (id) => c.evalJs(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; })()`);
async function open(w, h, mobile, store) {
  await c.load(w, h, mobile, store);
  await c.drop(DATA, vol);
  await c.until(`${H}.series().length === 3`);
  await c.until(built);
  await c.redraw();
  await sleep(300);
}
const overlap = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;

await open(1440, 900, false, {});
const txt = await rect('vLevelTxt'), cut = await rect('vCut');
const shown = await c.evalJs(`document.getElementById('vLevelTxt').textContent`);
c.check(`(a) desktop: the level read-out ("${shown}") is not covered by the Cut at slice button`, !overlap(txt, cut), `read-out x ${txt.l.toFixed(0)}..${txt.r.toFixed(0)}, button x ${cut.l.toFixed(0)}..${cut.r.toFixed(0)}`);

await open(360, 740, true, { ce_zoom: '130' });
const cv = await rect('vcv'), vp = await rect('viewport'), ctl = await rect('vCtl');
c.check('(b) phone 360x740 at A+ 130 %: the 3D canvas has a usable height (>= 100 px) or the panel is folded away', cv.h >= 100 || (await c.evalJs(`document.getElementById('vol3d').hidden`)), `3D canvas ${cv.w.toFixed(0)}x${cv.h.toFixed(0)} px, slice view ${vp.h.toFixed(0)} px high`);
c.check('(b) phone 360x740 at A+ 130 %: the 3D controls do not spill out of the panel over the slice bar', ctl.b <= (await rect('vol3d')).b + 1, `controls bottom ${ctl.b.toFixed(0)}, panel bottom ${(await rect('vol3d')).b.toFixed(0)}`);

await open(740, 360, true, {});
const cv2 = await rect('vcv');
c.check('(c) phone sideways 740x360: the 3D canvas has a usable height (>= 100 px) or the panel is folded away', cv2.h >= 100 || (await c.evalJs(`document.getElementById('vol3d').hidden`)), `3D canvas ${cv2.w.toFixed(0)}x${cv2.h.toFixed(0)} px`);
await c.evalJs(`localStorage.removeItem('ce_zoom')`);
c.finish();
