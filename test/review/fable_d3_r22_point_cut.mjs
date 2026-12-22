// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): the point in words is cut through the middle of its line on a narrow phone in Thai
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
// WHAT IS WRONG: the aimed or shared point is said in the 3D's info box as a third line ("point L 12.8 A 8.6 F 2.0
// mm"). The box may not reach the centre mark (max-height from --aimtop), and on a tight panel the control strip lies
// above it. In Thai the line before it ("64x64x40 · voxel กว้าง 2.00 mm ห่างกันระหว่าง slice 2.00 mm") wraps at 360
// px, so the box needs four lines and has room for three and a half: the point's line is cut by the box's lower edge
// (9 px of its 16 gone). In English at 360 px the voxel line wraps too and the point's line loses its lowest 3 px (the
// feet of the letters); at 412 px all fits (the premise). With A+ 130 % the same happens at 412 x 915 in Thai.
//  - looked at (360 x 640 TH, the receiver's landing and the sender after aiming): the tops of "จุด L 12.8 A 8.6 F
//    2.0 mm" under the voxel line, sliced along the middle of the letters, just above the centre mark.
// WHO IT HURTS: a Thai reader on a small phone - sender and receiver both: the one new sentence that says where the
// place is, is the one that is damaged; the landing looks broken at the first glance.
// EXPECTED: the point's line is shown whole or not at all (the series lines above it can give way first, as they
// already do on a short panel).
// WHERE: public/dicom/app.js v3SetInfo (the point is the last line of .ih), index.html #vInfo max-height / overflow.
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, hold, settle, evalJs, txt, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

// how much of the info box's own text lies below the box's lower edge (px): the box clips there
const cut = () => evalJs(`(() => { const e = document.getElementById('vInfo'); if (!e.getBoundingClientRect().height) return -1; return e.scrollHeight - e.clientHeight; })()`);
for (const [w, h, lang] of [[412, 915, 'en'], [360, 640, 'en'], [360, 640, 'th']]) {
  await person({ w, h, lang });
  const ok = await openScan();
  await click('vwSlice'); await settle(); await hold(0.6, 0.45); await settle();
  await shot(`point_cut_${w}_${lang}`);
  const said = await txt('vInfo'), c = await cut();
  check(`setup (${w} px ${lang}): a point is aimed and the info box says it in words`, ok && /[LR] [\d.]+ [AP] [\d.]+ [HF] [\d.]+ mm/.test(said) && c >= 0, JSON.stringify(said));
  check(w === 412 ? 'premise: on a 412 px phone the point\'s line is whole' : `${w} px ${lang}: the point's line is whole (nothing of the info box is cut off by its edge)`, c <= 1, `${c} px of the text's ${lang === 'th' ? '16 px line (over half of it)' : 'line'} lie under the box's lower edge`);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
