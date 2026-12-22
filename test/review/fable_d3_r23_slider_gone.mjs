// ClearEvo.com DICOM Viewer - review round 23 (reviewer F): with big text on a small phone the slice slider has no width left beside the view switch, and the row runs off the screen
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
// Runner: test/review/fable_d3_r23_run.sh (own Chrome with WebGL on CDP 9650, own page server on 8650).
//
// WHAT IS WRONG: the slice row is one line that does not wrap: the "3D | Slice" switch (1.10; widened and made 44 px
// high in round 22), the two arrows, the slider and the count. At 360 x 640 the slider is 61 px for the whole series
// (it was the row's main control before 1.10) - still a slider. With the page's own A+ at 130 % nothing is left of
// it: its box has no width (only the knob is drawn, it cannot be dragged anywhere), the count "20/40" ends 11 px
// beyond the screen ("20/4"), and the row makes the whole page wider than the screen (the browser's layout width is
// 372 px on a 360 px phone: the page pans sideways / is drawn smaller). At 412 x 915 with A+ the slider is 25 px.
// The person on the slice view is the one who needs it: with the 3D switched off the switch is gone and the slider
// is back.
//  - measured on the real page, EN and TH alike (the switch's words are the same): 360 px, 100 %: slider 61 px;
//    360 px, A+ 130 %: no slider box, count's right edge at 371 of 360; 412 px, A+ 130 %: 25 px.
// WHO IT HURTS: the person who reads slices with big text on a phone: the slider - the fast way through 300 slices -
// is gone exactly in the layout this version made for phones; the arrows and a swipe remain.
// EXPECTED: with A+ at 130 % on a 360 px phone the slider keeps a usable length (40 px asked here; it has 61 px at
// 100 %), the count is whole and the page is no wider than the screen (the row wraps, or the switch / arrows give).
// WHERE: public/dicom/index.html (#sliceRow: no flex-wrap; #sliceRow #bViews button min-width 46px, padding 7px 11px).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, settle, evalJs, box, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

const row = async () => { const s = await box('slice'), l = await box('sliceLbl'), r = await box('sliceRow'); return { slider: s ? Math.round(s.w) : 0, over: Math.round(l.r - r.r), page: await evalJs('innerWidth') }; };
await person({ w: 360, h: 640 });
check('setup: the scan opens and its 3D builds', await openScan());
await click('vwSlice'); await settle();
const plain = await row();
check('premise: at 100 % the slice view has its switch, a slider of 40 px or more and a page as wide as the screen', plain.slider >= 40 && plain.page === 360 && !!(await box('vwSlice')), `slider ${plain.slider} px, page ${plain.page} px`);
await person({ w: 360, h: 640, zoom: 130 });
check('setup: with A+ at 130 % the scan opens and its 3D builds', await openScan());
await click('vwSlice'); await settle(); await shot('slider_gone');
const z = await row();
check('A+ 130 %: the slice slider keeps 40 px or more', z.slider >= 40, `${z.slider} px`);
check('A+ 130 %: the count of slices ends inside the row', z.over <= 0, `${z.over} px beyond its right edge`);
check('A+ 130 %: the page is no wider than the 360 px screen', z.page <= 360, `${z.page} px`);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
