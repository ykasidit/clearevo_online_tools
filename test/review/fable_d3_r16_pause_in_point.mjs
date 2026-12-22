// ClearEvo.com DICOM Viewer - review round 16 (reviewer F): where the flight pauses for the aimed point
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
// Runner: test/review/fable_d3_r16_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// WHAT IS WRONG: a flight from a chosen point "pauses once at its height: the person looks there" (round 15) with the
// toast "At the height of the aimed point - look around here or at the slice view". The pause comes when the EYE is
// at the point's height (v3.cam.pos[2] <= p[2]): the eye is then in the point itself, or just past it - the one thing
// that can no longer be seen is the point. The count-down ("the aimed point: N mm below") runs to 0 as the point
// leaves the picture. And "look around here" turns the eye around the camera's own turning point, CAM_NEAR (0.3 of
// the volume's radius) further down: 15 mm below the point in the owner's 57 mm Detail box, 37 mm in his whole S7
// series - the first drag swings the eye away from the point on that arm.
//  - the owner's own CT (S7, bone look, pressed on the canal on image 279 at col 351, row 204, Detail here, Fly down;
//    looked at, not part of this check): 15 mm above the point the picture shows the bone of the canal's surroundings;
//    at the pause the eye is inside the bone it was aimed at and the whole picture is one flat lit field, on a PC
//    (1200 x 800) and on a phone (412 x 915) alike.
// WHO IT HURTS: the owner's goal - fly down from above and SEE the superior canal and its bony roof. The roof is what
// he presses on; the pause puts the eye into it. The slice view beside it is the only thing that then shows the place.
// EXPECTED: at the pause the aimed point is in the picture: ahead of the eye (more than a voxel) and near the
// picture's centre; and looking around there (a drag) keeps it in the picture. E.g. pause when the camera's turning
// point reaches the aimed point (the eye CAM_NEAR above it): the point is at the centre mark, a drag orbits it.
// WHERE: public/dicom/app.js v3FlyRun (`dz = v3.cam.pos[2] - v3.flyAt.p[2]; if (dz <= 0)` - the eye's height, not
// the height of what the eye looks at) and T.v3FlyBelow / T.v3FlyAtPoint.
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, send, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
// a point of the ball's water, 10 mm left of the middle, on the slice on view
const [x, y] = await imgAt(37, 32);
await hold(x, y);
const P = await aimed();
await evalJs(`(${H}.v3.flyTest = 4, 1)`);
await click('vFly');
await sleep(300);
const started = await evalJs(`!!${H}.v3.fly && !!${H}.v3.flyAt`);
const paused = await until(`!${H}.v3.fly`, 60000) && await evalJs(`${H}.v3.flyPaused && !!${H}.v3.flyAt && ${H}.v3.flyAt.passed`);
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await settle();
check('premise: a long press aims, Fly down flies there and pauses for the aimed point', ok && !!P && started && paused, JSON.stringify({ P, started, paused }));
// the aimed point as the eye sees it: mm ahead of the eye, and degrees off the line the eye looks along
// (view_rotation's rows as rust/dicom3d computes them: x right, y up, z toward the viewer)
const seen = () => evalJs(`(() => { const c = ${H}.v3.cam, P = ${JSON.stringify(P)}, cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  const back = [-cp * sy, -cp * cy, sp], d = [P[0] - c.pos[0], P[1] - c.pos[1], P[2] - c.pos[2]], l = Math.hypot(...d);
  const ahead = -(d[0] * back[0] + d[1] * back[1] + d[2] * back[2]);
  return { ahead, off: l > 1e-9 ? Math.acos(Math.max(-1, Math.min(1, ahead / l))) * 180 / Math.PI : 180, eye: c.pos }; })()`);
const vox = await evalJs(`Math.max(...${H}.v3.grid.vox)`);
const s0 = await seen();
// in the picture: ahead of the eye and within 25 degrees of the centre (the picture is 27.5 degrees up and down)
check(`at the pause the aimed point is in the picture: more than a voxel (${vox.toFixed(1)} mm) ahead of the eye, near the centre`,
  s0.ahead > vox && s0.off <= 25, `the aimed point is ${s0.ahead.toFixed(1)} mm ahead of the eye (eye z ${s0.eye[2].toFixed(1)}, point z ${P[2].toFixed(1)}): the eye is in it`);
// "look around here": a drag up the picture by 60 px
const c = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c[0], y: c[1], button: 'left', clickCount: 1 });
for (let i = 1; i <= 6; i++)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c[0], y: c[1] - 10 * i, button: 'left', buttons: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c[0], y: c[1] - 60, button: 'left', clickCount: 1 });
await settle();
const s1 = await seen();
const moved = Math.hypot(s1.eye[0] - s0.eye[0], s1.eye[1] - s0.eye[1], s1.eye[2] - s0.eye[2]);
check('...and looking around there (a drag) keeps it in the picture', moved > 1 && s1.ahead > vox && s1.off <= 25,
  `after the drag the eye is ${moved.toFixed(1)} mm from where it paused and the aimed point is ${s1.off.toFixed(0)} degrees off the centre (${s1.ahead.toFixed(1)} mm ahead)`);
await click('vReset');
done();
