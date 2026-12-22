// ClearEvo.com DICOM Viewer - review round 3 (geometry): a tap on the opaque slice layer jumps to a slice it hides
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
// WHAT IS WRONG. The slice layer (the current slice's own image, 100 % by default) is drawn where each ray meets the
// slice plane, in front of everything behind it: vol.js adds it as an opaque layer at tp, so the 3D layer behind
// the slice never shows there. The tap (app.js v3Tap -> pick_point) knows nothing of that layer: it marches the
// volume as if the slice were not drawn and returns the first layer BEHIND the slice image, and slice_pick then
// shows the slice there. So a finger on the slice image the user is looking at (here the air of the slice, black) moves the
// slice view away to a slice that the picture hides - and the image under the finger changes for a reason the
// user cannot see.
// WHO IT HURTS. The default view (See-through, both layers at 100 %): the slice image is the biggest thing on
// screen, and the natural place to tap.
// EXPECTED. Where the slice layer is drawn opaque in front of the 3D, a tap answers with what is drawn: the point on
// the slice itself (the current slice stays), as the cut face already does for the face (pick_point's via_face).
// Setup: phantom ball, default look (See-through) and layers, default camera. The check picks a screen point whose
// ray meets the slice image first (the CPU pick's point lies behind the slice plane, so nothing of the 3D is in
// front of the slice there), confirms the picture there is the slice image alone (3D on = 3D off), and taps it.
import { H, openBall, setView, pixelAt, diff, evalJs, send, sleep, check, done } from './opus_d3_r3_lib.mjs';

if (await openBall()) {
  await setView({ op3: 100, opS: 100 });
  const c = await evalJs(`(() => { const V = window.__V, v3 = ${H}.v3, g = v3.grid, st = v3.stacks.get(0), fr = ${H}.frame;
    const cv = document.getElementById('vcv'), r = cv.getBoundingClientRect(), w = cv.clientWidth, h = cv.clientHeight;
    const A = V.camMatrix(g, v3.cam), half = V.viewHalf(w / h, 1), pl = ${H}.plane(), l = v3.looks[v3.look];
    const sm = V.sliceMap(g, fr.ipp, st.X, st.Y, st.dc, st.dr, fr.cols, fr.rows);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const best = [];
    for (let fy = 0.08; fy < 0.92; fy += 0.02) for (let fx = 0.08; fx < 0.92; fx += 0.02) {
      const sx = (fx * 2 - 1) * half[0], sy = (1 - fy * 2) * half[1];
      const v = [sx * V.SWIM_PERSP, sy * V.SWIM_PERSP, -1], vl = Math.hypot(...v);
      const o = V.apply4(A, [0, 0, 0], 1), d = V.apply4(A, v.map((x) => x / vl), 0);
      const dn = dot(pl.n, d); if (Math.abs(dn) < 1e-9) continue;
      const tp = -(dot(pl.n, o) - pl.c) / dn; if (tp <= 0) continue;
      const q = o.map((x, k) => x + d[k] * tp);
      if (q.some((x) => x < 0.02 || x > 0.98)) continue;
      const u = sm[0] * q[0] + sm[1] * q[1] + sm[2] * q[2] + sm[3], vv = sm[4] * q[0] + sm[5] * q[1] + sm[6] * q[2] + sm[7];
      if (u < 0.05 || u > 0.95 || vv < 0.05 || vv > 0.95) continue;
      const p = V.pickPoint(v3.buf.vol, g.dims, A, sx, sy, { kind: l.kind, level: v3.glass.levels[0], level2: v3.glass.levels[1] ?? null,
        persp: V.SWIM_PERSP, step: (g.voxel / g.radius) * 0.7, cut: false, plane: pl, faceLevel: V.toNorm(-500, v3.range) });
      if (!p) continue;
      const tq = dot(p.map((x, k) => x - o[k]), d) / dot(d, d);
      const pick = V.slicePick([st], 0, V.texToPatient(g, p));
      if (tq > tp + 0.05 && pick && pick.i !== ${H}.idx) best.push({ fx, fy, x: r.left + fx * r.width, y: r.top + fy * r.height, behind: tq - tp, to: pick.i });
    }
    best.sort((a, b) => b.behind - a.behind);
    return { n: best.length, c: best[0] || null, idx: ${H}.idx, look: l.key }; })()`);
  check('setup: a point of the default view whose ray meets the slice image before any 3D layer', !!c.c, JSON.stringify(c));
  if (c.c) {
    const on = await pixelAt(c.c.fx, c.c.fy);
    await setView({ op3: 0 });
    const off = await pixelAt(c.c.fx, c.c.fy);
    await setView({ op3: 100 });
    check('setup: there the picture is the slice image alone (the same with the 3D layer off)', diff(on, off) <= 6, JSON.stringify({ on, off }));
    const x = Math.round(c.c.x), y = Math.round(c.c.y);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
    await sleep(1200);
    const after = await evalJs(`${H}.idx`);
    check('a tap on the slice image the user sees keeps that slice (it is the slice under the finger)', after === c.idx,
      `slice ${c.idx} -> ${after}: the tap went to a layer ${c.c.behind.toFixed(2)} (texture units) behind the opaque slice image`);
  }
}
done();
