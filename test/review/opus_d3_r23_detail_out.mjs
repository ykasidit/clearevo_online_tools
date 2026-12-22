// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): after a share in a Detail box, Detail here no longer goes back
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
// WHAT IS WRONG: in a Detail box the lit "Detail here" is the way back to the whole scan - unless a long press has just
// aimed somewhere (v3.aimP.press), then it builds a new box there. Since round 22 "Share this place" marks its point the
// same way (press: true). So: Detail here, move a little, share, tap the lit Detail here to get out: another box is
// built, around the shared point, and the scan's slices are read again. Only a second tap goes back.
// WHO IT HURTS: the sender, in the usual order (find, sharpen, share, go on). The one who opens that link is not hit
// (v3PlaceIn leaves press out in a box).
// EXPECTED: sharing changes nothing about what the lit button does: the first tap takes them back to the whole scan.
// WHERE: public/dicom/app.js placeShare (v3.aimP = { ..., press: true }), $('vDetail').onclick.
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, person, openVol, until, built, click, evalJs, shareLink, v3, f1, sleep, check, done } from './opus_d3_r22_lib.mjs';

async function box() {
  await click('vDetail');
  const ok = await until(`!!${H}.v3.detail && ${built}`);
  await evalJs(`(() => { const c = document.getElementById('vcv'); for (let k = 0; k < 3; k++) c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true })); return 1; })()`);
  await sleep(200);
  return ok;
}
async function out() { await click('vDetail'); await sleep(300); await until(built); return v3('(v3.detail ? v3.detail.center : null)'); }
await person(DESK);
await openVol('VOL axial');
check('setup: a Detail box, the view moved in it', await box());
const plain = await out();
check('setup: without a share, the lit Detail here goes back to the whole scan', plain === null);
check('setup: a Detail box again', await box());
await shareLink();
const after = await out();
check('after a share, the lit Detail here goes back to the whole scan', after === null, `a new box around ${f1(after)}`);
done();
