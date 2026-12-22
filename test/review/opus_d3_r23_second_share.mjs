// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): a second share from the slice view gives the place of the first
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
// WHAT IS WRONG: shared from the slice view with no point chosen, the place is the middle of that slice (round 22). That
// share makes the middle THE chosen point (v3.aimP), and a point stays chosen until the 3D's eye moves. On a phone in the
// slice view nothing moves it: the person scrolls on to another image, taps "Share place" again, and the link names the
// new image with the point of the first one, on an image 10 mm away. The same for whoever landed from a link: they turn
// to the slice view, scroll to what they mean and answer with a link - to the point they were sent.
// WHO IT HURTS: anybody who shares two places, or answers one: the 3D of the other side turns to the wrong spot, and
// neither side is told ("point ..." in the message is the old one, "image ..." the new).
// EXPECTED: shared from the slice view, the point is on the image that is shared (a chosen point that is not on the image
// on view is no longer what the person means; the ring is not there either).
// WHERE: public/dicom/app.js placeShare (`v3.shown === 'slice' && !v3AimLive()`; aimP set by an earlier placeShare, v3PlaceIn
// or v3PlaceNow).
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, PHONE, VOL, person, openVol, drop, until, landed, click, evalJs, shareLink, hashOf, sleep, check, done } from './opus_d3_r22_lib.mjs';
import { parsePlace } from '../../public/dicom/place-logic.js';

const unlocked = `!document.getElementById('slice').disabled`;
async function scroll(n) { for (let k = 0; k < n; k++) { await click('bNext'); await sleep(150); } }
// how far the link's point is from the image the link names (axial slices: the z of the image on view)
async function offImage() {
  const link = await shareLink(), pl = parsePlace(link), z = await evalJs(`${H}.frame.ipp[2]`), i = await evalJs(`${H}.idx`);
  return { link, i: pl.i === i + 1, off: Math.abs(pl.p[2] - z), said: `image ${pl.i} at z ${z}, the point at z ${pl.p[2]}` };
}
await person(PHONE);
await openVol('VOL axial');
await until(unlocked);
await click('vwSlice');
await sleep(300);
const one = await offImage();
check('setup: the first share from the slice view: the point is on the image', one.i && one.off < 1.1, one.said);
await scroll(5);
const two = await offImage();
check('the second, five images on: the point is on that image', two.i && two.off < 1.1, two.said);

await person(PHONE, hashOf(one.link));
await drop(VOL);
check('setup: the link opens at the place', await until(landed) && await until(unlocked));
await click('vwSlice');
await sleep(300);
await scroll(5);
const back = await offImage();
check('the answer of the one who got it, five images on: the point is on that image', back.i && back.off < 1.1, back.said);
done();
