// ClearEvo.com DICOM Viewer - review round 23 (reviewer F): a share from the slice view with nothing pressed sends the middle of the slice, and nothing says so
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
// WHAT IS WRONG: on the slice view with no point chosen the pin shares the middle of the slice on view (round 22's
// fix). The person was looking at something on that slice - seldom its exact middle - and has no mark on the slice
// before the tap (the 3D has its blue cross; the slice view has none). The dialog comes up at once with "Point: L 0.0
// P 0.0 F 2.0 mm" and never the word "middle"; no toast; the yellow ring that shows which point was taken is drawn
// behind the dialog and seen only after Copy / Send has already sent the message. The words for it exist in the
// page ("Press and hold the spot on the slice first, then share it") but are shown only when the middle of the view
// is off the image. As a side effect the 3D is turned to face the slice from straight above without a word, so a
// view the sender had set up in the 3D is gone when they tap "3D" again.
//  - looked at, 360 x 640 and 412 x 915, EN and TH: dialog text, note and toast read; none says which point.
// WHO IT HURTS: the sender on a phone who shares "this slice, look here" from the slice view: the message carries
// a point they did not choose (the middle), and they learn it, if at all, after sending.
// EXPECTED: before the message leaves, the page says in words that the point is the middle of the slice and that a
// press-and-hold chooses another (in the dialog's note or a toast that shows with it).
// WHERE: public/dicom/app.js placeShare (the `v3.shown === 'slice' && !v3AimLive()` branch), i18n plNote.
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, settle, until, evalJs, shot, H, check, done, errors } from './fable_d3_r22_lib.mjs';

for (const [lang, word] of [['en', /middle|centre|center|press and hold/i], ['th', /กลาง|กดค้าง/]]) {
  await person({ w: 360, h: 640, lang });
  check(`setup (${lang}): the scan opens and its 3D builds`, await openScan());
  await click('vwSlice'); await settle();
  check('premise: the slice view is on screen and no point is chosen', (await evalJs(`${H}.v3.shown`)) === 'slice' && !(await evalJs(`!!${H}.v3.aimP`)));
  await click('bPlace');
  check('premise: the share dialog opens', await until(`document.getElementById('shareDlg').open`, 8000));
  await settle(); await shot(`middle_unsaid_${lang}`);
  const mid = await evalJs(`(() => { const f = ${H}.frame, p = ${H}.v3.aimP.p; return Math.hypot(p[0] - (f.ipp[0] + (f.cols / 2 - 0.5) * f.spacing.c), p[1] - (f.ipp[1] + (f.rows / 2 - 0.5) * f.spacing.r)); })()`);
  check('premise: the point taken is the middle of the slice', mid <= 2.5, `${mid.toFixed(1)} mm from it`);
  const words = await evalJs(`(() => { const t = document.getElementById('toast'); return document.getElementById('shareDlg').innerText + ' ' + document.getElementById('plTxt').value + ' ' + (getComputedStyle(t).display !== 'none' ? t.textContent : ''); })()`);
  check(`${lang}: while the dialog is up, the page says that the point is the middle of the slice (or how to choose one)`, word.test(words), `dialog and toast: "${words.replace(/\s+/g, ' ').slice(0, 260)}..."`);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
