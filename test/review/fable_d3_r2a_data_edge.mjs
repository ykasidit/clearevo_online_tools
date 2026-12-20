// ClearEvo.com DICOM Viewer - review round 2, reviewer A (3D correctness): where the data ends inside the volume, a surface is invented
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
// Runner: test/review/fable_d3_r2a_run.sh (own Chrome with WebGL on CDP 9470, own page server on 8470).
//
// WHAT IS WRONG. The volume keeps "no data" (0) apart from air: a CT's padding outside the scanned range, the ground
// between sections, beside a sheared stack. The shader does not: vol.js treats 0 as any value under the surface
// level, so a ray that crosses no-data ground and then meets tissue stops there and SHADES it as skin / bone (the
// lit, coloured surface). Only where the ray enters tissue on the volume BOX itself does it show the slice image
// ("the scan's own edge cuts through tissue here"). The README promises the other thing: "Where the data ends (the
// edge of the scanned range or of a sheared stack) the face shows the image too, never an invented surface", and
// placeSlice() says a padding voxel "stays no data so the shader caps the scan's edge".
// SEEN ON THE OWNER'S DEMO CT: every coronal / sagittal reformat has a padding band above the scanned range
// (series 7 alone: the top voxel rows of the volume are 100 % no-data). The head in the 3D view ends in a flat,
// skin-coloured, lit lid with tile lines on it, at the height where the scan stopped - it reads as the top of a
// flat head, not as "the scan ends here". The same happens on both faces of any hole inside a volume.
// Phantom r2a_pad: 24 axial slices of soft tissue out to the image edge, the anterior 40 mm padding (-1024 HU).
// Seen from the front, every ray crosses the padding and meets the plane where the data starts.
// WHO IT HURTS. The owner looking at his own head, and a doctor: a flat skin surface that no slice contains.
// EXPECTED. That plane shows the slice image in grey, as the box faces do (control below: the same tissue seen
// from behind, where it reaches the box, is grey) - or at least nothing lit and skin-coloured.
// (Note for the fix: on the owner's CT about 13 % of the air pixels of the sharp axial series are exactly -1024
// too, clipped noise, so single no-data voxels lie scattered in real air: the rule cannot be "any 0 -> tissue step
// is a data edge" without looking at more than one voxel.)
import { H, built, load, drop, dataFiles, until, evalJs, redraw, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';

await load('this');
await drop(dataFiles('r2a_pad_'));
check('the padded series opens and its 3D builds', await until(`!!${H}.cur && ${H}.series().length === 1`) && await until(built, 30000));
// (round 3: the default look is See-through since the owner's one-view decision; this test picks the look it is about)
await evalJs(`(() => { const s = document.getElementById('vLook'); s.value = String(${H}.v3.looks.findIndex((l) => l.key === 'skin')); s.dispatchEvent(new Event('change')); return 1; })()`);
// the volume itself is right: the padded band is no data, the plane behind it tissue
const vol = await evalJs(`(() => { const v = ${H}.v3, { nx, ny, nz } = v.grid.dims, at = (x, y, z) => v.buf.vol[(z * ny + y) * nx + x];
  return { pad: at(nx >> 1, 4, nz >> 1), tissue: at(nx >> 1, ny - 8, nz >> 1), skin: Math.round(v.level * 255), look: v.looks[v.look].key }; })()`);
check('the volume holds no data in the padding and tissue behind it', vol.pad === 0 && vol.tissue >= vol.skin && vol.look === 'skin', JSON.stringify(vol));

// the colour of the canvas at a few points of the middle of the face, above the current slice's frame (the bottom slice)
async function colours(yaw) {
  await evalJs(`(() => { const s = document.getElementById('slice'); s.value = '0'; s.dispatchEvent(new Event('input')); return 1; })()`);
  await until(`${H}.idx === 0`, 5000);
  await evalJs(`(() => { const v = ${H}.v3; if (v.cut) document.getElementById('vCut').click(); ${H}.face(${yaw}, 0.12);   /* round 3: the one view's camera */
    document.getElementById('vLevel').dispatchEvent(new Event('input')); return 1; })()`);
  await redraw();
  await sleep(600);
  await redraw();
  return evalJs(`(() => { const c = document.getElementById('vcv'), t = document.createElement('canvas'); t.width = c.width; t.height = c.height;
    const g = t.getContext('2d'); g.drawImage(c, 0, 0);
    return [[0.4, 0.45], [0.5, 0.45], [0.6, 0.45], [0.5, 0.52]].map(([fx, fy]) => [...g.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data].slice(0, 3)); })()`);
}
const isBg = ([r, g, b]) => Math.abs(r - 7) + Math.abs(g - 15) + Math.abs(b - 24) < 30;
const tint = (px) => Math.max(...px.map(([r, , b]) => r - b));   // skin is warm (red well over blue); the slice image is grey

const back = await colours(Math.PI);
console.log(`from behind (tissue reaches the box): ${JSON.stringify(back)}`);
check('control: where tissue reaches the volume box, the face shows the image in grey', !back.some(isBg) && tint(back) <= 12, `red - blue up to ${tint(back)}`);

const front = await colours(0);
console.log(`from the front (the data starts 40 mm inside, behind padding): ${JSON.stringify(front)}`);
check('the plane where the data starts is drawn', !front.some(isBg));
check('where the data ends inside the volume, no lit skin surface is invented (grey image, as on the box faces)', tint(front) <= 12,
  `pixels ${JSON.stringify(front)}: red - blue = ${tint(front)}, the shaded skin colour, on a plane that is only the edge of the scanned data`);
done();
