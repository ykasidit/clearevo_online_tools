// ClearEvo.com DICOM Viewer - review round 13 (reviewer Opus): Detail here shows the box from another side than the
// one the person looked from, so the centre of the new picture is not what they asked to see in detail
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
// WHAT IS WRONG. a5b39d7's Detail here aims at what the centre of the picture shows (v3PickAt at 0, 0: the surface
// the person is looking at, from where they look) and builds a box around that point - then v3Run starts the new
// volume like any new one, `v3.cam = camDefault(v3.grid, DEFAULT_VIEW)`: the eye goes back to the default direction
// (yaw -0.5, pitch 0.35). The box is about 2 to 8 cm of the scan with the aimed point at its centre; seen from another
// side, the ray through the picture's centre meets other tissue (or the box's own face, where it cuts through the
// body) before it reaches that point.
// WHO IT HURTS. Anyone who turns the view to look at something (the side of the head, the back of a bone) and taps
// Detail here on it: the sharper picture shows the box from the front, and what they asked to see sharper is hidden
// behind other tissue; they must find it again by turning, in a box whose faces look alike.
// EXPECTED. Detail here keeps the direction the person looked from (and aims at the point): the centre of the detail
// picture shows the point the person aimed at, within a couple of voxels.
// Data: gen_dicom.py's axial phantom; Skin look, cut and slice layer off (the plain surface), looked at from the
// side (yaw 90 degrees, level: the patient's right).
import { H, openPhantom, setLook, click, settle, evalJs, until, built, check, done } from './fable_d3_r11_lib.mjs';

// what the centre of the picture shows, patient mm (the march the tap uses: surface, no cut, no slice layer)
const centre = () => evalJs(`(async () => { const V = await import('/dicom/vol-logic.js'), v3 = ${H}.v3, l = v3.looks[v3.look];
  const A = V.camMatrix(v3.grid, v3.cam);
  const p = V.pickPoint(v3.buf.vol, v3.grid.dims, A, 0, 0, { kind: l.kind, level: v3.level, step: (v3.grid.voxel / v3.grid.radius) * 0.7, persp: V.SWIM_PERSP, a3: 1, cut: false });
  return p && { p: V.texToPatient(v3.grid, p), vox: v3.grid.voxel, yaw: v3.cam.yaw, pitch: v3.cam.pitch }; })()`, true);

if (await openPhantom('VOL axial')) {
  await setLook('skin');
  await evalJs(`(() => { const v3 = ${H}.v3; v3.cut = false; v3.opS = 0; ${H}.face(Math.PI / 2, 0); return 1; })()`);
  await settle();
  const a = await centre();
  check('premise: from the side the centre of the picture shows the surface', !!a, JSON.stringify(a));
  await click('vDetail');
  const ok = await until(`!!${H}.v3.detail && ${H}.v3.key.includes('|d') && ${built}`, 90000);
  await evalJs(`(() => { const v3 = ${H}.v3; v3.cut = false; v3.opS = 0; return 1; })()`);
  await settle();
  const b = await centre();
  check('premise: the detail volume builds', ok && !!b, JSON.stringify(b));
  if (a && b) {
    const d = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]);
    check('the centre of the detail picture shows the point aimed at (within 2 voxels)', d <= 2 * Math.max(a.vox, b.vox),
      `${d.toFixed(1)} mm away (aimed at ${a.p.map((v) => v.toFixed(1))}, now ${b.p.map((v) => v.toFixed(1))}; the eye turned from yaw ${a.yaw.toFixed(2)} pitch ${a.pitch.toFixed(2)} to yaw ${b.yaw.toFixed(2)} pitch ${b.pitch.toFixed(2)})`);
  }
}
done();
