// ClearEvo.com DICOM Viewer - review round 15 (reviewer Opus): a long press while Detail here is on promises what the button does not do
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
// WHAT IS WRONG. a2b8d55's long press (v3AimAt, public/dicom/app.js) always says T.v3Aimed: "Aimed: the 3D faces this
// slice at the point you pressed - Detail here and Fly down go there". With a Detail box already on screen the Detail
// here button is the way BACK ($('vDetail').onclick: `if (v3.detail) { ... v3.detail = null; ...}`): the next tap
// builds the whole scan around its centre (camNext target null), the pressed point is dropped (v3.aimP's eye is gone
// with the new volume), and a second tap goes for the centre of the picture, not the point pressed.
// WHO IT HURTS. The owner's way to the canal: Detail here near the ear, then a long press on the 2D slice right on the
// canal to go there, then Detail here as the toast says - and he gets the whole head back, with nothing at the point.
// EXPECTED. The toast's promise holds: after a long press inside a Detail view, Detail here builds its box around the
// pressed point (or the toast says the true thing: Detail here goes back to the whole scan).
// WHERE. public/dicom/app.js v3AimAt (the toast) and $('vDetail').onclick (the detail branch ignores v3.aimP).
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, built, load, drop, dataFiles, until, evalJs, send, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';

await load('this');
await drop(dataFiles('vol_ax_'));
let ok = await until(`${H}.series().length === 1`) && await until(built, 60000);
await sleep(400);
await evalJs(`(document.getElementById('vDetail').click(), 1)`);
ok = ok && await until(`!!${H}.v3.detail && ${built}`, 60000);
check('setup: Detail here builds a box', ok, JSON.stringify(await evalJs(`${H}.v3.detail && ${H}.v3.detail.center`)));
// a long press on the slice view, off the centre of the slice
const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width * 0.55, r.top + r.height * 0.45]; })()`);
await evalJs(`(document.getElementById('toast').textContent = '', 1)`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
await sleep(800);
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
const said = await evalJs(`document.getElementById('toast').textContent`);
const aim = await evalJs(`${H}.v3.aimP && ${H}.v3.aimP.cam === ${H}.v3.cam ? ${H}.v3.aimP.p : null`);
check('setup: the press aims there and says Detail here goes there', !!aim && /Detail here, Fly down and Share place go there/.test(said), `toast "${said}", aim ${JSON.stringify(aim)}`);
await evalJs(`(document.getElementById('vDetail').click(), 1)`);
await sleep(300);
await until(`${built}`, 60000);
const after = await evalJs(`(() => { const v = ${H}.v3; return { detail: v.detail ? v.detail.center : null, target: v.cam && v.cam.target }; })()`);
const off = after.detail && aim ? Math.hypot(...after.detail.map((v, i) => v - aim[i])) : Infinity;
check('after the press, Detail here builds its box around the pressed point, as the toast said', off < 1,
  `after the tap: detail box ${after.detail ? `around ${JSON.stringify(after.detail.map((v) => +v.toFixed(1)))}, ${off.toFixed(1)} mm from the point` : 'none - the whole scan'}, the eye turns around ${JSON.stringify(after.target && after.target.map((v) => +v.toFixed(1)))}; pressed ${JSON.stringify(aim && aim.map((v) => +v.toFixed(1)))}`);
done();
