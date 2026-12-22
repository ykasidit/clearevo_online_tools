// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): a 360 x 640 phone with A+ 130 %: the 3D, now the first and only view, has no room for its picture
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
// WHAT IS WRONG: since 1.10 the main area on a phone neither scrolls nor keeps a least height for the 3D panel (the
// rules `#main{overflow-y:auto}` and `#vol3d{min-height:200px}` went with the stacked layout). At 360 x 640 with the
// page's own A+ at 130 % the toolbar (208 px), the series strip (123 px), the slice row (53 px) and the footer (142
// px) leave the panel 113 px, and its control strip lies over the top 78 px of that: about 36 px of picture are left,
// and the move pad (82 px high) covers them. The 3D - the view the phone now opens on - is a strip of axis letters
// behind buttons. Before 1.10 (442cc60, same screen, looked at and measured) the panel was 221 px high with 143 px
// of picture free of the strip.
//  - looked at: "3D 70 % / Slice 70 %" over a band showing "A H PL" and the pad's arrows; no scan to be seen.
// WHO IT HURTS: whoever needs A+ (the button is there for people who cannot read the small text - older relatives,
// the receiver of a link among them) on a small phone: the first screen after opening a scan, and the landing of a
// shared place, show no picture at all, and nothing scrolls to bring one.
// EXPECTED: the view on screen keeps a usable picture (100 px free of the control strip is asked here, less than it
// had before): the footer or the series strip gives way, or the main area scrolls, as it did.
// WHERE: public/dicom/index.html (the max-width:700px rules of #main / #vol3d), public/dicom/app.js v3Layout.
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, settle, evalJs, state, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

const free = () => evalJs(`(() => { const c = document.getElementById('vcv').getBoundingClientRect(), s = document.getElementById('vCtl').getBoundingClientRect();
  const over = Math.max(0, Math.min(c.bottom, s.bottom) - Math.max(c.top, s.top)); return Math.round(c.height - over); })()`);
await person({ w: 360, h: 640 });
check('setup: the scan opens and its 3D builds', await openScan());
await settle();
const plain = await free();
check('premise: at 100 % the 3D is the view on screen and has a picture (over 150 px free of its controls)', (await state()).shown === '3d' && plain > 150, `${plain} px`);

await person({ w: 360, h: 640, zoom: 130 });
check('setup: with A+ at 130 % the scan opens and its 3D builds', await openScan());
await settle(); await shot('zoom_no_picture');
const z = await free();
check('premise: the 3D is still the view on screen', (await state()).shown === '3d');
check('with A+ at 130 % the 3D keeps at least 100 px of picture free of its control strip', z >= 100, `${z} px (it was 143 px before 1.10)`);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
