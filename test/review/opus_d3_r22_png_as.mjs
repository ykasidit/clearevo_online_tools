// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): PNG as on a phone saves the hidden slice, not the 3D on the screen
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
// WHAT IS WRONG: with one view at a time Save image saves what is on the screen ("what is on the screen is what is saved"),
// but its neighbour "PNG as..." (the mode with all tools) still saves the slice view, hidden while the 3D shows.
// WHO IT HURTS: a phone user who sets up a 3D view, names the picture and finds a flat slice under that name.
// EXPECTED: the picture saved is the one on the screen, whichever of the two buttons.
// WHERE: public/dicom/app.js $('bCaptureAs').onclick / $('pngOk').onclick (bCapture asks v3.shown, these do not).
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, PHONE, person, openVol, click, evalJs, sleep, shown, check, done } from './opus_d3_r22_lib.mjs';

await person(PHONE);
await openVol('VOL axial');
await evalJs(`(() => { const m = document.getElementById('mode'); m.value = [...m.options].map((o) => o.value).find((v) => v !== 'simple'); m.dispatchEvent(new Event('change'));
  window.__saved = []; HTMLAnchorElement.prototype.click = function () { const i = new Image(); i.src = this.href; window.__saved.push({ name: this.download, img: i }); }; return 1; })()`);
await sleep(300);
if (!(await shown('vol3d'))) await click('vw3d');
await sleep(300);
check('setup: the 3D alone is on the screen, "PNG as" is on the toolbar', await shown('vol3d') && !(await shown('viewport')) && await shown('bCaptureAs'));
await click('bCaptureAs');
await click('pngOk');
await sleep(600);
const s = await evalJs(`(() => { const i = window.__saved[0].img, c = document.getElementById('vcv'), f = ${H}.frame; return { saved: [i.naturalWidth, i.naturalHeight], d3: [c.width, c.height], slice: [f.cols, f.rows] }; })()`);
await evalJs(`(localStorage.removeItem('ce_mode'), 1)`);
check('the picture saved is the one on the screen', s.saved.join() === s.d3.join(), `saved ${s.saved.join(' x ')}; the 3D is ${s.d3.join(' x ')}, the slice ${s.slice.join(' x ')}`);
done();
