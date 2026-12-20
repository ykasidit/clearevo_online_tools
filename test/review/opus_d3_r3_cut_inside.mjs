// ClearEvo.com DICOM Viewer - review round 3 (geometry): with the cut on, an eye inside the box loses the cut face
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
// WHAT IS WRONG. The shader (vol.js) decides "the eye is inside tissue, pass through what it is in" from the BOX alone
// (`eyeIn = uPersp > 0.0 && h.x <= 0.0`, before the cut moves t0 to the slice plane), while its twin pick_point
// (rust/dicom3d/src/lib.rs) decides it after the cut (`eye_in = persp > 0 && r.t0 == 0`). With the cut on the eye's
// side of the slice is gone (slice_plane_eye), so a ray starts ON the cut face, not at the eye. Once the eye has
// swum inside the scan's box, the shader still treats the tissue of the cut face as "the tissue the eye is in"
// and marches through it (and with the slice layer on it skips the face branch), so the Skin / Bone surface at the
// cut vanishes: behind the slice layer there is only background, or whatever lies past the far side. The same
// view from just outside the box shows the cut face; pick_point says the tap there lands on the face.
// WHO IT HURTS. Anyone who swims into the head with a Skin or Bone look (the cut is on by default): the cut face
// and the tissue around it disappear the moment the eye crosses the box's wall, and taps go to tissue the
// picture does not show.
// EXPECTED. The 3D layer draws the cut face whether the eye is inside the box or not (pick_point already does):
// at the centre of the view the picture changes when the 3D layer is switched on.
// Setup: phantom ball, look Skin, cut on, slice layer at 30 %, the eye on the line of the default view, once outside
// the box (control) and once inside it, on the near side of the current slice (through the ball's centre).
import { H, openBall, setView, pixelAt, diff, evalJs, check, done } from './opus_d3_r3_lib.mjs';

if (await openBall()) {
  const geo = await evalJs(`(() => { const V = window.__V, v3 = ${H}.v3, g = v3.grid;
    const out = V.camDefault(g, V.DEFAULT_VIEW);
    const inn = V.camMove(g, out, 0, 0, (out.dist - 0.45 * g.radius) / g.radius);
    const pl = (c) => V.slicePlaneEye(g, ${H}.frame.ipp, v3.stacks.get(0).N, c.pos);
    const pick = (c) => { const p = pl(c); return V.pickPoint(v3.buf.vol, g.dims, V.camMatrix(g, c), 0, 0,
      { kind: 'surface', level: v3.looks.find((l) => l.key === 'skin').level, step: (g.voxel / g.radius) * 0.7, cut: true, plane: p, persp: V.SWIM_PERSP, faceLevel: V.toNorm(-500, v3.range) }); };
    const onFace = (c, p) => { const q = pl(c); return p && Math.abs(q.n[0] * p[0] + q.n[1] * p[1] + q.n[2] * p[2] - q.c) < 0.02; };
    const pi = pick(inn), po = pick(out);
    return { out: JSON.stringify(out), inn: JSON.stringify(inn), inside: V.camInside(g, inn), outside: !V.camInside(g, out),
      pickIn: onFace(inn, pi), pickOut: onFace(out, po), idx: ${H}.idx }; })()`);
  check('setup: one eye outside the box, one inside it, both looking at the ball\'s centre', geo.inside && geo.outside, JSON.stringify({ inside: geo.inside, outside: geo.outside, idx: geo.idx }));
  check('setup: the CPU pick (pick_point) lands on the cut face from both eyes', geo.pickIn && geo.pickOut);
  const centre = async (cam) => {
    await setView({ look: 'skin', cut: true, opS: 30, op3: 100, cam });
    const on = await pixelAt(0.5, 0.5);
    await setView({ op3: 0 });
    const off = await pixelAt(0.5, 0.5);
    return { on, off, d: diff(on, off) };
  };
  const o = await centre(geo.out);
  check('control: from outside the box the 3D layer draws the cut face (the centre changes with the 3D on)', o.d > 30, JSON.stringify(o));
  const i = await centre(geo.inn);
  check('from INSIDE the box the 3D layer still draws the cut face at the centre (the pick says it is there)', i.d > 30,
    `3D on ${JSON.stringify(i.on)} vs off ${JSON.stringify(i.off)}: the shader drew nothing for the cut face the eye looks at`);
}
done();
