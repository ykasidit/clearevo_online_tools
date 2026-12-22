// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): an MR volume takes its value range and surface level from the stack's end slice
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
// WHAT IS WRONG: for anything that is not a CT, v3Fill() fixes the stored range (storeRange) and the surface level
// (Otsu) from ONE slice: the first of the build plan, which is slice 1 of the stack - the END of the scanned
// range. On a head MR the end slices hold little or no tissue (selectSeries() opens mid-stack for that very
// reason). Its window - the file's own tags, which scanners write per slice, or the viewer's min/max fallback -
// is the window of noise, so the range is a few dozen units wide and every tissue of the head stores as 255:
// the volume is two-valued. "Brightest (MIP)" is flat white, the cut face shows a white disc with no anatomy
// whatever the 2D window is, and the Surface level comes from noise.
// Phantom r1b_mr: a ball, inner tissue 400, rim 800, noise 0..20; first and last slice are noise only; no
// window tags.
// WHO IT HURTS: the patient with an MR CD (the site's own MRI demo): a featureless blob instead of a head; the
// doctor: a cut face that shows none of the contrast of the slice beside it.
// EXPECTED: the stored range covers the tissue of the series (from a mid-stack slice, or several), so two
// tissues that differ 2x in the files differ in the volume.
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const mr = readdirSync(DATA).filter((f) => f.startsWith('r1b_mr_')).sort();
await c.load(1440, 900, false);
await c.drop(DATA, mr);
await c.until(`${H}.series().length === 1`);
await c.until(built);
// (round 3: the default look is See-through since the owner's one-view decision; this test picks the look it is about)
await c.evalJs(`(() => { const s = document.getElementById('vLook'); s.value = String(${H}.v3.looks.findIndex((l) => l.key === 'surface')); s.dispatchEvent(new Event('change')); return 1; })()`);
// voxels by patient position: the ball's centre (tissue 400) and its rim at x = +27 mm (tissue 800)
const r = await c.evalJs(`(() => { const v = ${H}.v3, g = v.grid, d = g.dims;
  const at = (x, y, z) => { const i = Math.floor((x - g.origin[0]) / g.vox[0]), j = Math.floor((y - g.origin[1]) / g.vox[1]), k = Math.floor((z - g.origin[2]) / g.vox[2]); return v.buf.vol[(k * d.ny + j) * d.nx + i]; };
  return { inner: at(0.5, 0.5, 0), rim: at(27, 0.5, 0), air: at(-55, -55, 0), range: v.range, otsu: v.otsuT, level: v.level, look: v.looks[v.look].key }; })()`);
c.check('setup: an MR series, built, tissue is stored at both places', r.look === 'surface' && r.inner > 0 && r.rim > 0, JSON.stringify(r));
c.check('the stored range reaches the tissue of the series (rim = 800 in the files)', r.range.hi >= 800, `stored range ${r.range.lo} .. ${r.range.hi}`);
c.check('two tissues that differ 2x in the files differ in the volume (not both saturated)', r.rim - r.inner >= 20 && r.inner < 250, `inner (400) stored as ${r.inner}, rim (800) stored as ${r.rim}`);
c.check('the noise around the ball is under the Surface level (no surface where there is no tissue)', r.air < r.level * 255, `noise voxel stored as ${r.air}, surface level ${Math.round(r.level * 255)}`);
c.finish();
