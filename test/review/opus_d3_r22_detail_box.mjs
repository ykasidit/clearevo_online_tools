// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): a shared Detail box is another box once the eye has moved in it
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
// WHAT IS WRONG: the link says only that a Detail box is on (d=1), not where it is; the receiver's is built around the
// shared point. That is the same box only while the mark is still on the point the box was made around. After a move
// inside the box the shared point is what the mark is on now, and the other person gets an 80 mm box in another place:
// part of what the sharer sees is not in it, and what the sharer's box had cut away stands around the point again.
// WHO IT HURTS: whoever makes a Detail box, moves to the thing worth showing in it, and shares that.
// EXPECTED: the README's "the view (eye, look, layers, window, Detail box)": the receiver's box is the sharer's.
// WHERE: public/dicom/place-logic.js placeLink (d), app.js placeShare / v3PlaceIn (detailRegion around pl.p).
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, VOL, person, openVol, drop, until, built, landed, click, shareLink, hashOf, evalJs, v3, sleep, dist, f1, check, done } from './opus_d3_r22_lib.mjs';

await person(DESK);
await openVol('VOL axial');
await click('vDetail');
await until(`!!${H}.v3.detail && ${built}`);
await sleep(300);
for (let i = 0; i < 6; i++) await evalJs(`(document.querySelector('#vPad button[data-move=left]').click(), 1)`);
await sleep(300);
const a = await v3('({ c: v3.detail.center, half: v3.detail.half })'), link = await shareLink();

await person(DESK, hashOf(link));
await drop(VOL);
check('setup: the link opens at the place, in a Detail box', await until(landed) && await until(`!!${H}.v3.detail && ${built}`));
const b = await v3('({ c: v3.detail.center, half: v3.detail.half })');
const both = a.c.reduce((s, v, k) => (s * Math.max(0, 2 * a.half - Math.abs(v - b.c[k]))) / (2 * a.half), 1);
check('the receiver\'s Detail box is the sharer\'s', dist(a.c, b.c) < 1,
  `sharer's box around ${f1(a.c)}, receiver's around ${f1(b.c)}: ${dist(a.c, b.c).toFixed(1)} mm apart, ${Math.round((1 - both) * 100)} % of the sharer's box is not in it`);
done();
