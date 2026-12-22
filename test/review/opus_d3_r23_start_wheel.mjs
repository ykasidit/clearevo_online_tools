// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): the start page does not scroll with a mouse wheel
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
// WHAT IS WRONG: round 22 made the start page scroll where it is short of room (overflow-y: auto), for a finger. The slice
// view under it takes every wheel turn for itself (preventDefault, "next slice"), also with nothing open, so with a mouse
// or a touchpad it does not move. In a window 1366 x 650 with the text at 150 % the demo and "Go to a shared place" links
// are under its edge; the wheel does nothing, and only the thin scroll bar can be dragged.
// WHO IT HURTS: laptop users with bigger text or a low window, who do not see that there is a demo scan to try.
// EXPECTED: with nothing open the wheel scrolls the start page.
// WHERE: public/dicom/app.js vp 'wheel' listener (no check of vp.start, as pointerdown has).
//
// Runner: test/review/opus_d3_r23_run.sh. Data: none.
import { person, send, evalJs, sleep, check, done } from './opus_d3_r22_lib.mjs';

await person([1366, 650, false]);
await evalJs(`(() => { for (let k = 0; k < 5; k++) document.getElementById('fPlus').click(); return 1; })()`);
await sleep(400);
const at = () => evalJs(`(() => { const e = document.getElementById('empty'), b = document.getElementById('gotoBtn').getBoundingClientRect(), v = document.getElementById('viewport').getBoundingClientRect(); return { top: e.scrollTop, more: e.scrollHeight - e.clientHeight, link: Math.round(b.bottom), cut: Math.round(v.bottom), x: v.left + v.width / 2, y: v.top + v.height / 2 }; })()`);
const a = await at();
check('setup: the start page has more than fits', a.more > 20 && a.link > a.cut, `the last link ends at y ${a.link}, the page is cut at ${a.cut}`);
await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: a.x, y: a.y, deltaX: 0, deltaY: 400 });
await sleep(700);
const b = await at();
check('a turn of the wheel scrolls it', b.top > 0, `scrolled ${b.top} of ${b.more}`);
await evalJs(`(localStorage.setItem('ce_zoom', '100'), 1)`);
done();
