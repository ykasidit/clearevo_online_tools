// ClearEvo.com DICOM Viewer - review round 23 (reviewer F): with big text on a phone held sideways the share dialog is taller than the screen: its title is off the top, its buttons are cut at the bottom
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
// WHAT IS WRONG: the dialogs' box is limited to `max-height:92vh`, but it sits inside the body the page's own A+
// zooms: at 130 % the limit is 92 vh x 1.3 = 120 % of the screen. On a phone held sideways (844 x 390) the share
// dialog's box is 466 px on a 390 px screen: as a modal <dialog> (round 22) it is centred and cannot be scrolled as
// a whole, so 38 px stick out at each end - "Share this place" is never seen, and the Copy / Send buttons (the
// dialog's whole point) are cut at the bottom edge (by 16 to 37 px, by what the message holds) with no way to bring them up. At 100 % the same dialog
// fits (358 px, its text scrolling inside).
//  - looked at and measured, 844 x 390, TH, A+ 130 %: box from -38 to 428 px; Copy ends at 406 px (with a file
//    name and Send) or 427 px (without) of 390.
// WHO IT HURTS: a sender with big text and the phone sideways (the way many look at a scan); low: the buttons are
// still hit in the part that shows.
// EXPECTED: with A+ at 130 % the dialog's box lies within the screen and its buttons are whole (a limit that
// counts the zoom in, as the rest of the page does).
// WHERE: public/dicom/index.html (.dlg>div{max-height:92vh}); the Go to dialog shares the rule (it is short enough).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, settle, until, evalJs, box, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

const dlg = () => evalJs(`(() => { const r = document.querySelector('#shareDlg > div').getBoundingClientRect(), c = document.getElementById('plCopy').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), copy: Math.round(c.bottom), h: innerHeight }; })()`);
const open = async (zoom) => {
  await person({ w: 844, h: 390, lang: 'th', zoom });
  const ok = await openScan(); await settle();
  await click('bPlace');
  return ok && await until(`document.getElementById('shareDlg').open`, 8000);
};
check('setup: sideways at 100 % the scan opens and the pin shares', await open(0));
await settle();
const a = await dlg();
check('premise: at 100 % the dialog lies within the screen, its Copy button whole', a.top >= 0 && a.bottom <= a.h && a.copy <= a.h, `box ${a.top} to ${a.bottom} of ${a.h} px`);
check('setup: with A+ at 130 % the same', await open(130));
await settle(); await shot('dialog_off_screen');
const z = await dlg();
check('A+ 130 %: the share dialog\'s box lies within the screen', z.top >= 0 && z.bottom <= z.h, `box ${z.top} to ${z.bottom} of ${z.h} px`);
check('A+ 130 %: its Copy button is whole', z.copy <= z.h && !!(await box('plCopy')), `ends at ${z.copy} of ${z.h} px`);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
