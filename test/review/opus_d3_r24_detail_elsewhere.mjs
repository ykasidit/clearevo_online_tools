// ClearEvo.com DICOM Viewer - review round 24 (reviewer O): a slice shared while a Detail box is somewhere else opens in that box, the point outside it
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
// WHAT IS WRONG: a share from the slice view takes its point from the slice on view (round 23) but still sends the Detail
// box the 3D has (box: v3.detail.center). When the person made a box at one place and went on to look at slices
// elsewhere, the link has a point outside its own box. Whoever opens it gets the 3D of the box - on a phone the only view
// in sight - with the eye on a point where that volume has nothing. Looked at, 412 x 860: the box (z -6 to 39) seen from
// below, the centre mark on its cut face, and beside it "point L 0.0 P 0.0 F 34.0 mm": 28 mm from what the mark is on.
// WHO IT HURTS: the receiver on a phone: the mark they land on is on another spot than the one shared, and looks right. And the sender who
// used Detail here once and then shares from the slices.
// EXPECTED: a box that does not hold the shared point stays out of the link (the whole scan is built, with the point in
// it).
// WHERE: public/dicom/app.js placeShare (`box: has && v3.detail ? v3.detail.center : null`).
//
// Runner: test/review/opus_d3_r24_run.sh. Data: gen_dicom.py's vol_* phantom.
import { writeFileSync } from 'node:fs';
import { H, PHONE, VOL, built, person, openVol, drop, until, landed, click, evalJs, send, shareLink, hashOf, sleep, check, done } from './opus_d3_r22_lib.mjs';
import { parsePlace } from '../../public/dicom/place-logic.js';

const unlocked = `!document.getElementById('slice').disabled`;
const to = (i) => evalJs(`(() => { const s = document.getElementById('slice'); s.value = ${i}; s.dispatchEvent(new Event('input')); return 1; })()`);
await person(PHONE);
await openVol('VOL axial');
await until(unlocked);
await click('vwSlice');
await to(37); await until(`${H}.idx === 37 && Math.abs(${H}.frame.ipp[2] - 34) < 0.1`); await sleep(300);
const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
await sleep(900);
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
await until(`${H}.v3.shown === '3d'`);
await click('vDetail');
check('setup: a Detail box near the top of the scan', await until(`${built} && !!${H}.v3.detail`, 90000), await evalJs(`JSON.stringify(${H}.v3.detail)`));
await click('vwSlice'); await to(3); await until(`${H}.idx === 3 && Math.abs(${H}.frame.ipp[2] + 34) < 0.1`); await sleep(300);
const link = await shareLink(), pl = parsePlace(link);
check('setup: the share is of the slice on view, near the bottom', Math.abs(pl.p[2] + 34) < 1.1, `point ${pl.p}, box ${pl.box}`);
await person(PHONE, hashOf(link));
await drop(VOL);
check('setup: the link opens at the place', await until(landed) && await until(unlocked));
await sleep(800);
if (process.env.SHOT) writeFileSync(process.env.SHOT, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
// (the volume of an axial series: its axes are the patient's)
const g = await evalJs(`(() => { const g = ${H}.v3.grid; return { o: g.origin, e: [g.vox[0] * g.dims.nx, g.vox[1] * g.dims.ny, g.vox[2] * g.dims.nz], shown: ${H}.v3.shown }; })()`);
check('premise: the 3D is what the receiver sees', g.shown === '3d');
check('the shared point is in the 3D the receiver lands on', pl.p.every((v, k) => v >= g.o[k] - 0.1 && v <= g.o[k] + g.e[k] + 0.1), `point z ${pl.p[2]}, the 3D holds z ${g.o[2].toFixed(1)} to ${(g.o[2] + g.e[2]).toFixed(1)}`);
done();
