// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): a scan that opens at an unreadable image cannot be swiped on from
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
// WHAT IS WRONG: a scan opens in the middle of its largest series. When that image cannot be read, the start page stays on
// the slice view (no frame), and since round 22 that means "nothing open": a finger there scrolls the start page and is
// not looked at (vp.start). So on a phone the swipe that goes from image to image does nothing, while the hint over it
// says "Swipe / drag up-down to scroll slices". Before round 22 the swipe went on to the next image, which shows.
// WHO IT HURTS: somebody with one bad image in the middle of a scratched CD, on a phone: the scan looks broken as a whole
// (the arrows and the slider still work).
// EXPECTED: with a scan open the finger scrolls the slices, whatever the image on view did.
// WHERE: public/dicom/app.js vp 'pointerdown' (vp.start is set by drawEmpty, also with a series open; `cur` tells).
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, PHONE, VOL, person, drop, until, click, send, evalJs, sleep, check, done } from './opus_d3_r22_lib.mjs';

async function swipe() {
  const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + 12, r.top + r.height * 0.75]; })()`);   // beside the start page's buttons
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 12 * i }] }); await sleep(20); }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(1000);
}
const at = () => evalJs(`[${H}.idx, !!${H}.frame]`);
for (const bad of ['', 'vol_ax_19.dcm']) {
  await person(PHONE);
  // the one file gives its header but not the whole of itself, as a bad sector further in does
  await evalJs(`(() => { const read = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = function () { return this instanceof File && this.name === ${JSON.stringify(bad)} ? new Promise((_, no) => setTimeout(() => no(new DOMException('The requested file could not be read', 'NotReadableError')), 30)) : read.call(this); }; return 1; })()`);
  await drop(VOL);
  await until(`${H}.series().length === 3 && !!${H}.cur && !document.getElementById('slice').disabled`);
  await sleep(500);
  await click('vwSlice');
  await sleep(300);
  const a = await at();
  check(bad ? 'setup: the scan opens at an image that cannot be read' : 'setup: the scan opens', a[1] === !bad, a.join());
  await swipe();
  const b = await at();
  check(bad ? 'a swipe goes on to the images that can be read' : 'setup: a swipe goes to other images', b[0] !== a[0] && b[1], `image ${a[0] + 1} -> ${b[0] + 1}`);
}
done();
