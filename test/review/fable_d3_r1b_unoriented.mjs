// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): orientation letters on a series that has no orientation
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
// WHAT IS WRONG: a series without ImageOrientationPatient / ImagePositionPatient (stackInfo: oriented false,
// positioned false) is built on made-up axes (rows = patient left, columns = posterior, stack = up) and the 3D
// view still draws the L / R / A / P / S / I letters around it as if they were known. The same panel keeps the
// letters of the previous volume on screen when the selected series has no 3D at all (a clip).
// The 2D view of the same slice draws NO edge letters for such a series (render(): only when frame.iop is there).
// WHO IT HURTS: the doctor - left / right on a head is the one thing a marker must never guess; the patient -
// reads "L" on the wrong side of their own head.
// EXPECTED: no orientation letters unless the volume's reference series has orientation tags, and none on an
// empty panel.
import { connect, H, built, DATA } from './fable_d3_r1b_lib.mjs';

const c = await connect();
await c.load(1440, 900, false);
await c.drop(DATA, ['ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm', 'us_clip.dcm']);
await c.until(`${H}.series().length === 2`);
await c.until(built);
await c.redraw();
const r = await c.evalJs(`(() => ({ desc: ${H}.cur.desc, iop: ${H}.frame.iop, edge: ['edgeT', 'edgeB', 'edgeL', 'edgeR'].map((i) => document.getElementById(i).textContent).join(''),
  letters: [...document.querySelectorAll('#vAxes span')].map((s) => s.textContent).join(''), oriented: ${H}.v3.stacks.get(${H}.v3.ref).oriented }))()`);
c.check('setup: the series has no orientation tags and the 2D view shows no edge letters', r.iop === null && r.edge === '' && r.oriented === false, JSON.stringify(r));
c.check('the 3D view draws no L/R/A/P/S/I letters for a series without orientation tags', r.letters === '', `letters drawn: "${r.letters}"`);
await c.evalJs(`${H}.series().find((s) => s.modality === 'US').el.click()`);
await c.until(`!document.getElementById('vMsg').hidden`, 5000);
await c.redraw();
const l2 = await c.evalJs(`[...document.querySelectorAll('#vAxes span')].map((s) => s.textContent).join('')`);
c.check('an empty panel (a clip is selected) shows no orientation letters', l2 === '', `letters drawn: "${l2}"`);
c.finish();
