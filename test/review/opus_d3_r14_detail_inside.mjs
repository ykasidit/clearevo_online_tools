// ClearEvo.com DICOM Viewer - review round 14 (geometry): Detail here from inside the scan shows the outside of what the eye was in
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
// WHAT IS WRONG. 30c77da starts the Detail volume with cam_aim (rust/dicom3d/src/lib.rs): the eye's last direction,
// turning around the aimed point, at cam_default's distance (about 2.2 radii of the new box). That backs the eye out
// of the box along the direction it looked. Where the eye was outside the scan, nothing new comes between it and the
// point (the point was the first surface on that ray). But the owner's way to a detail is Fly down: the eye goes INTO
// the scan, and the centre mark (1833187) says the picture's centre is what Detail here goes for - the floor of a room
// the eye is in, a wall of a cavity. Backed out, the ray to that point first passes through what the eye was inside:
// the roof of the room, or the box's own face where it cuts through bone (drawn as the image on that face). The
// point the person asked for is behind it.
// WHO IT HURTS. Anyone who flies down into the head and taps Detail here on what the mark is on: the sharper picture
// shows a bony lid (or the box face) from outside, and what they aimed at is hidden; with the defaults (the slice on
// view elsewhere, so no cut) there is no way to see it but to fly in again.
// EXPECTED. The centre of the detail picture shows the point the person aimed at (within a few voxels), as it does
// when the eye was outside (opus_d3_r13_detail_view).
// Data: opus_d3_r14_gen.py's bone room filled with water (synthetic); Bone look, the defaults otherwise.
import { H, built, load, drop, dataFiles, until, sleep, click, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

// Fly down as the button does, at the normal speed, until the eye is below z, then hold it there (a crawl)
async function flyBelow(z) {
  await evalJs(`(${H}.v3.flyTest = 1, 1)`);
  await click('vFly');
  const ok = await until(`!${H}.v3.fly || ${H}.v3.cam.pos[2] <= ${z}`, 90000);
  await evalJs(`(${H}.v3.flyTest = 0.0005, 1)`);
  await settle();
  return ok && await evalJs(`!!${H}.v3.fly`);
}

// what the centre of the picture shows, patient mm: the tap's march, with the cut as the picture has it
const centre = () => evalJs(`(async () => { const V = await import('/dicom/vol-logic.js'), D = ${H}, v3 = D.v3, l = v3.looks[v3.look];
  const pl = D.plane(), A = V.camMatrix(v3.grid, v3.cam), flying = !!v3.fly || v3.flyPaused;
  const cut = !!(v3.cut && !flying && pl && l.kind === 'surface' && V.planeMeetsBox(pl));
  const p = V.pickPoint(v3.buf.vol, v3.grid.dims, A, 0, 0, { kind: l.kind, level: v3.level, step: (v3.grid.voxel / v3.grid.radius) * 0.7, persp: V.SWIM_PERSP, a3: 1, cut, plane: pl });
  return { p: p && V.texToPatient(v3.grid, p), vox: v3.grid.voxel, eye: v3.cam.pos, cut, inside: V.camInside(v3.grid, v3.cam) }; })()`, true);
const r = (v) => v && v.map((x) => Math.round(x * 10) / 10);

await load('this');
await drop(dataFiles('r14_room_'));
let ok = await until(`${H}.series().length === 1`) && await until(built, 120000);
await sleep(400);
await setLook('bone');
await settle();
// fly down into the room (its roof is z 186-192, its floor's inner face z 150) and hold there, mid-room
const flying = await flyBelow(178);
await settle();
const before = await centre();
check('setup: flying, the eye inside the room, the centre of the picture on the room\'s floor (z 150)',
  ok && flying && before.p && Math.abs(before.p[2] - 150) < 3 && before.eye[2] < 186 && before.eye[2] > 150, JSON.stringify({ ...before, p: r(before.p), eye: r(before.eye) }));
await click('vDetail');
ok = await until(`!!${H}.v3.detail && ${built}`, 90000);
await settle();
const d = await evalJs(`(() => { const v3 = ${H}.v3, m = v3.grid.m; return { center: v3.detail.center.map((x) => Math.round(x)), zLo: m[14], zHi: m[14] + m[10], idx: ${H}.idx,
  pressed: document.getElementById('vDetail').getAttribute('aria-pressed') }; })()`);
check('setup: Detail here builds a box around the aimed point', ok && d.pressed === 'true' && Math.abs(d.center[2] - 150) < 3, JSON.stringify(d));
if (!before.p) done();
const after = await centre();
const off = after.p && before.p ? Math.hypot(...after.p.map((x, i) => x - before.p[i])) : Infinity;
check('the centre of the detail picture shows the point Detail here was aimed at', off <= 4 * after.vox,
  `aimed at ${JSON.stringify(r(before.p))}, the centre now shows ${JSON.stringify(r(after.p))} (${off.toFixed(1)} mm away, voxel ${after.vox.toFixed(2)} mm); the eye at ${JSON.stringify(r(after.eye))}, cut ${after.cut}`);
done();
