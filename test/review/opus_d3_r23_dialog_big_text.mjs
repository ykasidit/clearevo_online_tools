// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): a phone held sideways with bigger text: Copy and Close are off the screen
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
// WHAT IS WRONG: the dialogs' height limit is 92vh on their inner box, and A+ is a zoom on the body, which multiplies it
// too: from A+ 110 % on the box may be taller than the screen. The <dialog> itself has max-height: none, so it does not
// scroll either: centred, it runs out at the top and at the bottom. On a phone sideways (844 x 390) at 130 % the row
// with Close and Copy is under the edge of the screen and nothing brings it up; at 150 % the title is gone as well.
// WHO IT HURTS: people who need bigger text, on a phone sideways (and on a low desktop window at 200 %): they cannot copy
// or send the link they made. Escape / Back closes it, that is all.
// EXPECTED: the buttons are on the screen, or the dialog scrolls to them.
// WHERE: public/dicom/index.html .dlg (max-height: none) and .dlg>div (max-height: 92vh).
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { person, openVol, until, click, evalJs, sleep, check, done } from './opus_d3_r22_lib.mjs';

// can it be tapped: scrolled to as far as the page allows, the button itself is at its middle, on the screen
const tappable = (id) => evalJs(`(() => { const b = document.getElementById('${id}'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return { ok: x > 0 && y > 0 && x < innerWidth && y < innerHeight && b.contains(document.elementFromPoint(x, y)), y: Math.round(r.top) + '..' + Math.round(r.bottom), h: innerHeight }; })()`);
await person([844, 390, true]);
await openVol('VOL axial');
for (const pct of [100, 130, 150]) {
  while (await evalJs(`parseFloat(document.body.style.zoom)`) < pct) await click('fPlus');
  await sleep(400);
  await click('bPlace');
  await until(`document.getElementById('shareDlg').open`, 8000);
  await sleep(200);
  const c = await tappable('plCopy');
  check(`844 x 390, text at ${pct} %: Copy can be tapped`, c.ok, `it is at y ${c.y} of a screen ${c.h} high`);
  await click('plClose');
}
await evalJs(`(localStorage.setItem('ce_zoom', '100'), 1)`);
done();
