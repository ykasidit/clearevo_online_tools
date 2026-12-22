// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): with the 3D on screen, "PNG as..." saves the slice nobody sees while "Save PNG" beside it saves the 3D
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
// WHAT IS WRONG: one view at a time brought the rule "what is on the screen is what is saved" (app.js, at bCapture):
// with the 3D on screen the toolbar's Save PNG saves the 3D picture. Its neighbour in the advanced toolbar, "PNG
// as...", was left as it was: with the 3D on screen it opens the name dialog with the SLICE's name
// ("<patient>_S3_20") and saves the slice view's image - a picture that is not on the screen, of a window the person
// cannot see. The two buttons side by side save two different things, and nothing says which.
//  - seen on the real page (412 x 915, Advanced): the 3D fills the area; PNG as... offers "Repro_Test_S3_20".
// (Undo point in the simple toolbar likewise removes a measure point of the hidden slice view without showing it; the
// other 2D tools bring the slice view first, as they should.)
// WHO IT HURTS: someone in Advanced mode on a phone or small tablet who wants the 3D picture under a name of their
// own: they get a slice instead and find out when they open the file.
// EXPECTED: "PNG as..." follows the same rule as Save PNG: it names and saves what is on the screen (or brings the
// slice view first, so that what it saves is seen).
// WHERE: public/dicom/app.js $('bCaptureAs').onclick (no v3.shown test, unlike bCapture one line above it).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, settle, evalJs, shownCss, state, check, done, errors } from './fable_d3_r22_lib.mjs';

await person({ w: 412, h: 915, keep: { ce_mode: 'advanced' } });
check('setup: the scan opens on a phone in Advanced mode, the 3D on screen', await openScan() && (await state()).shown === '3d');
await settle();
check('premise: "PNG as..." is on the toolbar', await evalJs(`(() => { const r = document.getElementById('bCaptureAs').getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`));
await click('bCaptureAs'); await settle();
const dlg = await shownCss('pngDlg'), name = await evalJs(`document.getElementById('pngName').value`), shown = (await state()).shown;
check('"PNG as..." with the 3D on screen is about what is on the screen: it brings the slice view, or does not offer the slice\'s name',
  shown === 'slice' || !dlg || !/_S\d+_\d+$/.test(name), `on screen: ${shown}; the dialog offers "${name}" (series_image of the slice view)`);
await evalJs(`(document.getElementById('pngCancel').click(), 1)`);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
