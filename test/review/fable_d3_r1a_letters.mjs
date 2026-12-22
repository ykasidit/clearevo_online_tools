// ClearEvo.com DICOM Viewer - review round 1, reviewer A: L / R / A / P / S / I letters on a 3D view whose orientation is unknown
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
// WHAT IS WRONG. A series without ImageOrientationPatient / ImagePositionPatient (gen_dicom.py's ct1..ct5; in the
// field: secondary captures, scanned films, some exported or converted series, stills of the same size) is still
// built into a 3D volume: stackInfo() ASSUMES it is axial, head-first supine, with the slices climbing toward the
// head in file order ("oriented: false, positioned: false"). The 3D panel then draws the orientation letters
// L R A P S I around that volume exactly as for a series whose tags say where left is. If the series is really
// sagittal or coronal, or the files run head to foot, the letters are wrong - and a reversed slice order is a
// mirror image, so even "L" and "R" cannot be trusted. The 2D view is careful here: it draws its edge letters only
// when the slice has an orientation tag (app.js render: `if (frame.iop) eo = edgeOrientations(...)`).
// WHY IT MATTERS. Left / right on a medical picture is the one label that must never be a guess.
// EXPECTED. No orientation letters on the 3D view (or no 3D view) when the series does not say its orientation.
import { H, built, load, drop, until, evalJs, redraw, check, done } from './fable_d3_r1a_cdp_lib.mjs';

await load('this');
await drop(['ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm']);
check('the series without orientation tags opens', await until(`!!${H}.cur && ${H}.series().length === 1`));
const has3d = await until(built, 20000);
await redraw();
const st = await evalJs(`(() => { const s = ${H}.v3.stacks.get(0); return s ? { oriented: s.oriented, positioned: s.positioned } : null; })()`);
const letters2d = await evalJs(`${H}.frame ? ${H}.frame.iop : 'no frame'`);
const letters3d = await evalJs(`[...document.querySelectorAll('#vAxes span')].map((s) => s.textContent).join('')`);
console.log(`3D built: ${has3d}; stack: ${JSON.stringify(st)}; the slice's orientation tag: ${letters2d}; 3D letters: "${letters3d}"`);
check('the slices carry no orientation tag (the 2D view shows no edge letters)', letters2d === null);
check('the 3D view shows no L/R/A/P/S/I letters for a series of unknown orientation', letters3d === '', `letters drawn: "${letters3d}" on a stack with oriented=${st && st.oriented}`);
done();
