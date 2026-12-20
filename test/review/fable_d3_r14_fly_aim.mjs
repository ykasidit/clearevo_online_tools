// ClearEvo.com DICOM Viewer - review round 14 (reviewer F): Fly down does not fly over what the centre mark is on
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
// Runner: test/review/fable_d3_r14_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// WHAT IS WRONG: the centre mark (#vAim, 1833187) "shows what Detail here and Fly down aim at", and the Fly down
// button says "over the point you look at". Detail here does aim at what the picture shows under the mark. Fly down
// goes down over cam.target, the unseen point the eye turns around (cam_top). That point is on the line through the
// mark, but deeper: it is the scan's middle until the person moves sideways, and turning never moves it. So unless
// the eye already looks straight down, the flight does not pass over the thing the mark is on:
//  - seen from the front or the side, mark on the skin or the bone nearest the eye: the flight goes down the scan's
//    middle, the marked place a head's half-width away (this phantom: 29 mm beside a ball of 30 mm);
//  - turn the scan any way to put the mark on something else: the flight goes down the same column every time;
//  - the owner's own CT (S7), the first view, mark on the slice by the left ear: the flight is 20 mm off the marked
//    place (measured; not part of this check).
// The two buttons that share the mark aim at two different places, and the picture cannot tell which.
// WHO IT HURTS: the owner's route - "aim at the petrous bone over the inner ear, Fly down": the eye comes down beside
// what was aimed at, the more so the more the scan was seen from the side.
// EXPECTED: with something of the scan under the mark, Fly down starts over that place (what Detail here would take),
// as the mark and the button's words say; over the turning point only when the mark is on nothing.
// WHERE: rust/dicom3d/src/lib.rs cam_top (`aim.map(|c| c.target)`); public/dicom/app.js v3FlyRun (camTop(v3.grid,
// v3.cam)), beside $('vDetail').onclick (v3PickAt(ray, 0, 0)).
// The test hook face(yaw, pitch) turns the eye around the scan's middle as a drag does. Data: gen_dicom.py's phantom.
import { H, built, until, sleep, click, openPhantom, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

let ok = await openPhantom('VOL axial');
const radius = await evalJs(`${H}.v3.grid.radius`);
const rows = [];
for (const [name, yaw, pitch] of [['from the front', 0, 0], ['from the side, a little above', 1.2, 0.2]]) {
  await click('vReset');
  await evalJs(`(${H}.face(${yaw}, ${pitch}), 1)`);
  await settle();
  // what the mark is on: the point Detail here takes (a local file builds at once); then the whole scan again
  await click('vDetail');
  ok = await until(`!!${H}.v3.detail && ${built}`, 30000) && ok;
  const aim = await evalJs(`${H}.v3.detail && ${H}.v3.detail.center`);
  await click('vDetail');
  ok = await until(`!${H}.v3.detail && ${built}`, 30000) && ok;
  await click('vReset');
  await evalJs(`(${H}.face(${yaw}, ${pitch}), 1)`);
  await settle();
  await evalJs(`(${H}.v3.flyTest = 0.0005, 1)`);
  await click('vFly');
  await sleep(400);
  const eye = await evalJs(`${H}.v3.fly ? ${H}.v3.cam.pos : null`);
  await click('vReset');
  rows.push({ name, aim, eye, off: aim && eye ? Math.hypot(aim[0] - eye[0], aim[1] - eye[1]) : NaN });
}
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
check('premise: in both views the mark is on something of the scan (Detail here takes it) and Fly down starts', ok && rows.every((r) => r.aim && r.eye), JSON.stringify(rows.map((r) => ({ view: r.name, mark: r.aim && r.aim.map((v) => +v.toFixed(1)), eye: r.eye && r.eye.map((v) => +v.toFixed(1)) }))));
for (const r of rows)
  check(`${r.name}: the flight starts over what the centre mark is on (within a tenth of the scan's radius, ${(radius / 10).toFixed(0)} mm)`, r.off <= radius / 10, `${r.off.toFixed(1)} mm beside it`);
done();
