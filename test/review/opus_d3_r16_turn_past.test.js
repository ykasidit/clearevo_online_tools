// ClearEvo.com DICOM Viewer - review round 16 (reviewer Opus): a drag turns the 3D against the finger past straight down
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
// WHAT IS WRONG. A long press on a gantry-tilted axial slice (9b70250's cam_face) gives a pose with the pitch past
// +-90 degrees (the picture rolled half a turn, so the face is on top), and cam_turn (turn_pitch / wrap_pi) keeps such
// a pose and turns on from it: a downward drag carries it on through 180 degrees (a side view of the head with its top
// at the bottom of the picture) and on round under it. In every such pose cos(pitch) < 0, and the left-right drag,
// cam_turn's `cam.yaw + dyaw` unchanged, turns the head the other way round on the screen: the side of the head
// nearest the eye moves AGAINST the finger (in every pose within +-90 degrees it moves with it - "the scene follows the
// finger", the camera's own comment; the arrow keys likewise). At the press pose itself (15 degree tilt) the near
// side's sideways motion is a quarter of a normal drag's and reversed; after a drag down to the side view it is a whole
// normal drag, reversed.
// WHO IT HURTS. The owner pressing on his tilted head CT, then turning the head to look at the canal from the side: the
// head turns the wrong way and is upside down, with nothing on screen that says why; Reset view is the way out.
// EXPECTED. A left-right drag moves the side of the head nearest the eye with the finger in a pose past +-90 degrees
// too (cam_turn: the yaw step's sign follows cos(pitch)), as in every pose within.
// WHERE. rust/dicom3d/src/lib.rs cam_turn (dyaw for a pose whose cos(pitch) < 0); turn_pitch lets a drag reach them.
// Setup: an axial stack tilted 15 degrees about the patient's left-right axis (X = [1,0,0], Y = [0, cos t, sin t]),
// pressed at the middle of the middle slice from above; drags as the shell sends them (0.008 rad a pixel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackInfo, planGrid, volumeBudget, camDefault, slicePoint, slicePos, camFace, camTurn } from '../../public/dicom/vol-logic.js';

const rot = (yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return [[cy, -sy, 0], [sp * sy, sp * cy, cp], [-cp * sy, -cp * cy, sp]]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function tilted(tdeg) {
  const t = tdeg * Math.PI / 180, X = [1, 0, 0], Y = [0, Math.cos(t), Math.sin(t)], n = 40;
  const ipps = [...Array(n).keys()].map((i) => [-95, -95 * Math.cos(t), -60 + i * 3]);
  const h = (ipp) => ({ cols: 128, rows: 128, spacing: { r: 1.5, c: 1.5 }, thickness: 3, iop: [...X, ...Y], ipp, frameUID: '1.2.3', modality: 'CT' });
  const st = stackInfo(h(ipps[0]), h(ipps[n - 1]), n, h(ipps[1]), h(ipps[n - 2]));
  return { st, grid: planGrid([st], volumeBudget(4)) };
}
// how far right on the screen (view x, in units of the step) a right drag of 10 px moves a point 20 mm in front of the
// point turned around (the side nearest the eye)
function nearSideMoves(c) {
  const q = c.target.map((v, i) => v + rot(c.yaw, c.pitch)[2][i] * 20);
  const t = camTurn(c, 10 * 0.008, 0);
  return dot(rot(t.yaw, t.pitch)[0], q.map((v, i) => v - t.target[i])) - dot(rot(c.yaw, c.pitch)[0], q.map((v, i) => v - c.target[i]));
}
const { st, grid } = tilted(15);
const P = slicePoint(slicePos(st, 20), st.X, st.Y, st.dc, st.dr, 64, 64);
const pressed = camFace(grid, camDefault(grid, { yaw: -0.5, pitch: 0.6, zoom: 1 }), P, st.N, st.Y.map((v) => -v));

test('premise: the press on the tilted slice gives a pose past 90 degrees, and a normal pose turns with the finger', () => {
  assert.ok(st && st.oriented && pressed && Math.abs(pressed.pitch) > Math.PI / 2, JSON.stringify(pressed));
  assert.ok(nearSideMoves(camDefault(grid, { yaw: -0.5, pitch: 0.35, zoom: 1 })) > 0);
  assert.ok(nearSideMoves(camDefault(grid, { yaw: 1.2, pitch: -1.2, zoom: 1 })) > 0);
});
test('a right drag turns the side nearest the eye to the right from the pressed pose and after a drag down to the side', () => {
  let c = pressed;
  const bad = [];
  const m0 = nearSideMoves(c);
  if (!(m0 > 0)) bad.push(`at the pressed pose (pitch ${c.pitch.toFixed(3)}): the near side moves ${m0.toFixed(3)} mm (to the left)`);
  // the finger drags down 160 px, 4 px a move
  for (let i = 0; i < 40; i++) c = camTurn(c, 0, 4 * 0.008);
  const up = rot(c.yaw, c.pitch)[1][2];
  const m1 = nearSideMoves(c);
  if (!(m1 > 0)) bad.push(`after a 160 px drag down (pitch ${c.pitch.toFixed(3)}, the head's top ${up < 0 ? 'at the BOTTOM' : 'at the top'} of the picture): the near side moves ${m1.toFixed(3)} mm (to the left)`);
  assert.deepEqual(bad, []);
});
