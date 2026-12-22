// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): the new controls of 1.10 are small targets for a finger: the 3D | Slice switch, Close, Cancel, the note's x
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
// WHAT IS WRONG: one view at a time makes the "3D | Slice" switch the control a phone user needs most - every look at
// the plain slice goes through it - and it is 40 x 31 px ("3D") and 50 x 31 px ("Slice") at 360 - 412 px wide. The
// share dialog's "Close" is a text link of 36 x 19 px (Thai "ปิด": 19 x 23 px) 10 px left of the 41 px high Copy
// button; "Cancel" of the Go to dialog is 43 x 19 px (Thai 37 x 23); the x of the yellow note is 32 x 32 px. The
// house rule for touch is 48 px (CLAUDE.md section 10); the brief of this round asks 44 - 48 px. A miss on the
// switch's edge lands on the previous-slice button 9 px to its right; a miss on "Close" lands on Copy.
//  - measured on the real page at 360 x 640 and 412 x 915, EN and TH (boxes below).
// WHO IT HURTS: anyone on a phone - the layout this version was made for; most of all an older receiver.
// EXPECTED: each of these is at least 44 px in both directions on a phone (padding counts; the look need not change).
// WHERE: public/dicom/index.html (#sliceRow #bViews button padding 7px 11px; .linkbtn for #plClose / #gtCancel;
// #placeX min 32 px).
// Data: gen_dicom.py's vol_* phantom (synthetic); the link is made up (it names no scan).
import { person, openScan, click, settle, share, box, check, done, errors } from './fable_d3_r22_lib.mjs';

const MIN = 44;
const size = async (id) => { const b = await box(id); return b ? [Math.round(b.w), Math.round(b.h)] : [0, 0]; };
const big = ([w, h]) => w >= MIN && h >= MIN;
for (const lang of ['en', 'th']) {
  await person({ w: 360, h: 640, lang, hash: `#at=1&sha=${'ab'.repeat(32)}&s=3&i=2&n=40&p=1_2_3` });
  const x = await size('placeX');
  check(`${lang}: the x of the note about a shared place is a target of ${MIN} px`, big(x), `${x.join(' x ')} px`);
  await click('placeX');
  check(`setup (${lang}): the scan opens on a 360 x 640 phone`, await openScan());
  await settle();
  for (const id of ['vw3d', 'vwSlice']) { const s = await size(id); check(`${lang}: the view switch's "${id === 'vw3d' ? '3D' : 'Slice'}" is a target of ${MIN} px`, big(s), `${s.join(' x ')} px`); }
  await share(); await settle();
  const c = await size('plClose'), copy = await size('plCopy');
  check(`premise (${lang}): the dialog is up, its Copy button is ${MIN} px wide`, copy[0] >= MIN, `${copy.join(' x ')} px`);
  check(`${lang}: the share dialog's Close is a target of ${MIN} px`, big(c), `${c.join(' x ')} px`);
  await click('plClose'); await click('vGoto'); await settle();
  const g = await size('gtCancel');
  check(`${lang}: the Go to dialog's Cancel is a target of ${MIN} px`, big(g), `${g.join(' x ')} px`);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
