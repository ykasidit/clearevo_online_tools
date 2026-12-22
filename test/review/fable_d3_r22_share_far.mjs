// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): on a small phone "Share this place" is three screens to the right in the control strip, and nothing says so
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
// Runner: test/review/fable_d3_r22_run.sh (own Chrome with WebGL on CDP 9620, own page server on 8620).
//
// WHAT IS WRONG: on a phone up to about 400 px wide the 3D panel is "tight": its controls are one row that scrolls
// sideways. "Share this place" and "Go to..." were added at its END, after both layer sliders, Fly down, Detail here,
// the two selects, the level slider, Cut, Reset view and Save 3D image: at 360 x 640 the button starts 973 px from the
// left of a 360 px screen (1185 px at 844 x 390 sideways). The first screen shows "3D 70 % / Slice 70 % / Fly down /
// Deta" and a thin scroll bar; the sender has to swipe the strip sideways almost three screen widths to meet the
// button. The moment one wants it is right after aiming (press and hold on the slice): the note then says "Detail
// here and Fly down go there" - of sharing, not a word. At 412 x 915 the controls wrap and the button is on screen
// (the premise below), so the owner's own phone may never show him this.
//  - looked at (360 x 640, 844 x 390, EN and TH): no "Share" anywhere on the screen after opening or after aiming.
// WHO IT HURTS: the sender on a small phone or a phone held sideways - the person the feature is for ("finds a spot
// on a slice, aims, shares it by LINE") does not find the last step without being told.
// EXPECTED: after aiming, the way to share that place is on the screen (the button among the first of the strip, or
// in the slice row beside the 3D | Slice switch, or named by the aim's note).
// WHERE: public/dicom/index.html (#vShare, #vGoto last in #vCtl; #vol3d.tight #vCtl nowrap), i18n.js v3Aimed.
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, hold, settle, box, txt, evalJs, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

const onScreen = async (id) => { const b = await box(id), w = await evalJs('innerWidth'), h = await evalJs('innerHeight'); return !!b && b.x >= 0 && b.r <= w && b.y >= 0 && b.b <= h; };
async function aimed(w, h, lang) {
  await person({ w, h, lang });
  const ok = await openScan();
  await click('vwSlice'); await settle(); await hold(0.6, 0.45); await settle();
  return ok && await evalJs(`!!window.__dicom3d.v3.aimP`);
}
check('setup (412 x 915): the scan opens, a point is aimed', await aimed(412, 915, 'en'));
check('premise: on a 412 px phone "Share this place" is on the screen after aiming', await onScreen('vShare'));
for (const [w, h, lang] of [[360, 640, 'en'], [360, 640, 'th'], [844, 390, 'en']]) {
  check(`setup (${w} x ${h} ${lang}): the scan opens, a point is aimed`, await aimed(w, h, lang));
  await shot(`share_far_${w}_${lang}`);
  const b = (await box('vShare')) || { x: -1 }, told = /share|แชร์/i.test(`${await txt('toast')} ${await txt('vInfo')}`);
  check(`${w} x ${h} ${lang}: after aiming, "Share this place" is on the screen, or the screen says where it is`, (await onScreen('vShare')) || (await onScreen('bPlace')) || told,
    `the button starts ${Math.round(b.x)} px from the left of a ${w} px screen; the aim's note: "${await txt('toast')}"`);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
