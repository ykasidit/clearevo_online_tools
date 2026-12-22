// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): Go to a shared place is cut off on the start page of common phones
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
// WHAT IS WRONG: the start page is a centred column in the slice view, which cuts what does not fit and does not scroll.
// The new "Go to a shared place" link is its last line, so on a phone 360 px wide (740 high or less), and with 375 x 667,
// it lies under the slice row: not seen, not to be tapped, not to be scrolled to. With nothing open it is the only button
// to paste a link (the panel's "Go to" needs an open scan). At 360 x 740 the column without it fits.
// WHO IT HURTS: the receiver on such a phone who has the viewer open and the link in their clipboard.
// EXPECTED: the link can be tapped at these sizes (or the start page scrolls to it).
// WHERE: public/dicom/index.html #empty / #gotoBtn.
//
// Runner: test/review/opus_d3_r22_run.sh. Data: none.
import { person, send, evalJs, sleep, check, done } from './opus_d3_r22_lib.mjs';

// can it be tapped: after a finger's swipe up over the start page, the page has the button itself at its middle
async function tap(id, x, y) {
  // a finger's own events: synthesizeScrollGesture moves nothing here, not even a page that a finger scrolls
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 25 * i }] }); await sleep(16); }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(500);
  return evalJs(`(() => { const b = document.getElementById('${id}'), r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; })()`);
}
for (const [w, h] of [[412, 860], [360, 740], [375, 667]]) {
  await person([w, h, true]);
  await sleep(500);
  const at = await evalJs(`(() => { const r = document.getElementById('gotoBtn').getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), Math.round(v.bottom)]; })()`);
  check(`${w} x ${h}: "Go to a shared place" can be tapped`, await tap('gotoBtn', w / 2, at[2] - 120), `the link is at y ${at[0]}..${at[1]}, the start page is cut at ${at[2]}`);
}
done();
