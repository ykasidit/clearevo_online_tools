// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): a series with uneven slice spacing: the 3D slice marker is not where the slice is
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
// WHAT IS WRONG: a slice's place in the volume is its own ImagePositionPatient only while the decoded frame still
// carries its dataset (frame.ds). The slice cache strips ds from every frame that is not on screen (cachePut), and
// prefetched neighbours are cached that way, so in normal browsing v3Plane() - and v3Fill() for a slice it takes
// from the cache, and slicePick() for a tap, always - fall back to slicePos(): first + i * (last - first) / (n - 1).
// That is only right when the slices are evenly spaced. On a series that is not (a head CT with thin slices
// through the skull base and thick ones above, in one series; a series with a missing slice) the cyan slice
// marker / cut sits millimetres to centimetres away from the slice shown in 2D (a slice that was a cache miss is
// marked right, the same slice from the cache is not).
// Phantom r1b_gap: 20 axial slices, z = 0,2,..18 then 24,30,..78 mm.
// WHO IT HURTS: the doctor - "the slice/3D link is exact" is the point of the marker; here slice 6 (z = 10 mm) is
// marked at 20.5 mm.
// EXPECTED: for every slice the marker plane lies at that slice's own position (within half a millimetre).
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const gap = readdirSync(DATA).filter((f) => f.startsWith('r1b_gap_')).sort();
const zs = [...Array(10).keys()].map((i) => 2 * i).concat([...Array(10).keys()].map((i) => 24 + 6 * i));
await c.load(1440, 900, false);
await c.drop(DATA, gap);
await c.until(`${H}.series().length === 1`);
await c.until(built);
await c.until(`!document.getElementById('slice').disabled`, 20000);
const planeZ = async (i) => {
  await c.evalJs(`(() => { const s = document.getElementById('slice'); s.value = '${i}'; s.dispatchEvent(new Event('input')); return 1; })()`);
  await c.until(`${H}.idx === ${i} && document.getElementById('sliceLbl').textContent.startsWith('${i + 1}/')`, 5000);
  await sleep(250);
  // the marker plane n . p = c in texture space -> patient z (the grid is axial: z = origin.z + w * extent)
  return c.evalJs(`(() => { const p = ${H}.plane(), g = ${H}.v3.grid; return g.origin[2] + (p.c / p.n[2]) * g.m[10]; })()`);
};
const off = [];
for (let i = 0; i < 20; i++) {
  const z = await planeZ(i);
  if (Math.abs(z - zs[i]) > 0.5)
    off.push(`slice ${i + 1}: at ${zs[i]} mm, marked at ${z.toFixed(1)} mm`);
}
c.check('every slice of an unevenly spaced series is marked in 3D at its own position', off.length === 0, `${off.length} of 20 off: ${off.slice(0, 6).join('; ')}`);
// the volume itself: the ball (centre z = 40 mm, radius 34) along the grid's centre column
const run = await c.evalJs(`(() => { const v = ${H}.v3, d = v.grid.dims, x = d.nx >> 1, y = d.ny >> 1; let lo = -1, hi = -1;
  for (let z = 0; z < d.nz; z++) { if (v.buf.vol[(z * d.ny + y) * d.nx + x] > 40) { if (lo < 0) lo = z; hi = z; } }
  const mm = (z) => v.grid.origin[2] + ((z + 0.5) / d.nz) * v.grid.m[10]; return { lo: mm(lo), hi: mm(hi) }; })()`);
c.check('control: the ball is built where it is: centre column tissue from about 6 to 74 mm', Math.abs(run.lo - 6) < 4 && Math.abs(run.hi - 74) < 4, JSON.stringify(run));
c.finish();
