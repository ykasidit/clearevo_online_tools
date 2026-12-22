// ClearEvo.com DICOM Viewer - review round 12 (reviewer F): voxel_said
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
// WHAT IS WRONG: the panel's info line says how fine the 3D is ("256x185x494 · 0.30 mm"). The number is the FINEST
// side of a voxel (grid.voxel = min of the three). A temporal-bone reconstruction is wider than the 3D's budget
// across a slice (256 voxels; 192 on a phone with 4 GB), so its volume is much coarser across the slices than between
// them. Measured on the owner's own series S7 (710 x 512 pixels of 0.22 mm, 494 slices 0.3 mm apart): the volume is
// 0.62 mm across each slice (0.82 mm / 0.46 mm on a 4 GB phone) and the line says "0.30 mm". Up - down in that series
// lies ACROSS the slices: the direction in which the roof of the superior canal is a fraction of a millimetre thick is
// the one stored at 0.62 mm, a third of the slice view's detail, under a label that says 0.30 mm.
// Why it matters: the owner's goal is to see in the 3D whether that roof is there. A reader (a patient, a doctor)
// takes "0.30 mm" as what the 3D can show; bone thinner than a voxel is averaged with what lies beside it, so at
// 0.62 mm a thin roof or a 1 mm canal can show or vanish with the Surface level. The stated number must not be finer
// than the picture is (CLAUDE.md section 6: a public claim is checked against the code).
// EXPECTED: the info line names the coarsest side of a voxel (alone, or beside the finest: "0.30 - 0.47 mm").
// WHERE: public/dicom/app.js v3SetInfo (v3.grid.voxel.toFixed(2)); rust/dicom3d/src/lib.rs plan_grid (voxel: min).
// Data: fable_d3_r12_gen.py (synthetic: 600 x 448 pixels of 0.2 mm, 10 slices 0.3 mm apart).
import { H, built, load, drop, dataFiles, until, sleep, evalJs, check, done } from './fable_d3_r11_lib.mjs';

await load('this');
await drop(dataFiles('r12_fine_'));
const ok = await until(`${H}.series().length === 1`) && await until(built, 90000);
await sleep(300);
const g = await evalJs(`({ vox: ${H}.v3.grid.vox, info: document.getElementById('vInfo').innerText.replace(/\\n/g, ' | ') })`);
const coarse = Math.max(...g.vox), fine = Math.min(...g.vox);
check('premise: the series builds, and its volume is coarser across the slices than between them', ok && coarse > fine * 1.3,
  `voxel sides ${g.vox.map((v) => v.toFixed(2)).join(' x ')} mm; the panel says "${g.info}"`);
const said = [...g.info.matchAll(/(\d+(?:\.\d+)?)\s*mm/g)].map((m) => +m[1]);
check('the info line names the coarsest side of a voxel', said.some((v) => Math.abs(v - coarse) < 0.006),
  `said ${said.map((v) => v.toFixed(2)).join(', ') || 'nothing'} mm; the volume is ${coarse.toFixed(2)} mm across a slice`);
done();
