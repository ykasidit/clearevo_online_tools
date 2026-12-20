// ClearEvo.com DICOM Viewer - review round 15 (reviewer Opus): a long press on a series built without orientation tags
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
// WHAT IS WRONG. v3AimAt (public/dicom/app.js) answers a long press on a stack without ImageOrientationPatient
// (stackInfo: oriented false) with T.v3AimOther: "This series is not in the 3D - open the 3D for it first". But such a
// series IS the 3D on screen (v3Run builds it on the made-up axes, fable_d3_r1b_unoriented checks its letters): the
// sentence is false, and its advice ("open the 3D for it") cannot be followed - the 3D of it is already open.
// WHO IT HURTS. A patient whose CD (an older scanner, an export that dropped the tags) gives a 3D without orientation:
// told the series is not in the 3D while looking at its 3D, and sent to do something that is already done.
// EXPECTED. The press aims there (the volume and the slice share the made-up axes, so the point is the same voxel), or
// the panel says the true reason (no orientation in this series); never that the series is not in the 3D.
// WHERE. public/dicom/app.js v3AimAt (`!st.oriented` joins the "not in the 3D" case); i18n.js v3AimOther.
// Data: test/browser/gen_dicom.py ct1..ct5.dcm (a 5-slice CT with no orientation or position tags, synthetic).
import { H, built, load, drop, until, evalJs, send, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';

await load('this');
await drop(['ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm']);
const ok = await until(`${H}.series().length === 1`) && await until(built, 60000);
const st = await evalJs(`(() => { const v = ${H}.v3, s = v.stacks.get(v.ref); return { oriented: s.oriented, inSet: v.set.includes(v.ref), panel: !document.getElementById('vol3d').hidden, ref: v.ref }; })()`);
check('setup: the series without orientation tags is the 3D on screen', ok && st.inSet && st.panel && st.oriented === false, JSON.stringify(st));
const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await evalJs(`(document.getElementById('toast').textContent = '', 1)`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
await sleep(800);
const said = await evalJs(`document.getElementById('toast').textContent`);
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
const notIn = said.includes('not in the 3D');
check('a long press on the slice of the 3D on screen never says the series is not in the 3D', !notIn, `the toast says: "${said}"`);
done();
