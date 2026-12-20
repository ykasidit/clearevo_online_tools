// ClearEvo.com DICOM Viewer - review round 17 (reviewer Opus): a steered flight still pauses "at the centre mark"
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
// Runner: test/review/opus_d3_r17_run.sh (own Chrome with WebGL on CDP 9490, own page server on 8490).
//
// WHAT IS WRONG. Round 16 (1801e58) made the pause of a flight to a chosen point say "The aimed point is at the centre
// mark - drag to look around it" (T.v3FlyAtPoint, EN and TH). The pause still fires on HEIGHT alone
// (v3FlyRun: `dz = v3.cam.target[2] - v3.flyAt.p[2]; if (dz <= 0)`), and Fly down's own title says "The pad,
// arrows, drag and fingers steer while it flies". A flight steered on its way down (here: Shift+Left three times,
// 0.06 of the radius each, the pad's step) comes down beside the point; at its height the flight pauses and says the
// point is at the centre mark while it is 30+ degrees off the centre, and "drag to look around it" turns around
// another point. Round 15's text ("At the height of the aimed point") was true of a steered flight; round 16's is not.
// WHO IT HURTS. The owner steering the flight on the way down to his canal (what the button invites), then told the
// canal is under the centre mark: he looks at the wrong place on a scan read for a dehiscence.
// EXPECTED. The pause claims "at the centre mark" only when the aimed point is there (within a few degrees of the
// line the eye looks along); a flight that was steered off it either does not claim it (no pause, or round 15's
// height wording) or pauses where the point really is under the mark.
// WHERE. public/dicom/app.js v3FlyRun (the pause test on z only), public/dicom/i18n.js v3FlyAtPoint.
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);
await hold(x, y);
const P = await aimed();
await evalJs(`(document.getElementById('toast').textContent = '', ${H}.v3.flyTest = 4, 1)`);
await click('vFly');
await sleep(150);
const started = await evalJs(`!!${H}.v3.fly && !!${H}.v3.flyAt`);
// steer as Fly down's title invites: Shift+Left on the 3D view, three steps (the pad's step each)
const t0 = await evalJs(`${H}.v3.cam.target`);
await evalJs(`(() => { const c = document.getElementById('vcv'); for (let i = 0; i < 3; i++) c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true })); return 1; })()`);
const t1 = await evalJs(`${H}.v3.cam.target`);
const steered = Math.hypot(t1[0] - t0[0], t1[1] - t0[1]);
const paused = await until(`!${H}.v3.fly`, 60000) && await evalJs(`${H}.v3.flyPaused && !!${H}.v3.flyAt && ${H}.v3.flyAt.passed`);
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await settle();
check('premise: a long press aims, Fly down flies there, the flight is steered sideways and pauses at the point\'s height',
  ok && !!P && started && steered > 5 && paused, JSON.stringify({ P, started, steered, paused }));
const said = await evalJs(`document.getElementById('toast').textContent`);
// the aimed point as the eye sees it: degrees off the line the eye looks along (view_rotation: z toward the viewer)
const s = await evalJs(`(() => { const c = ${H}.v3.cam, P = ${JSON.stringify(P)}, cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  const back = [-cp * sy, -cp * cy, sp], d = [P[0] - c.pos[0], P[1] - c.pos[1], P[2] - c.pos[2]], l = Math.hypot(...d);
  const ahead = -(d[0] * back[0] + d[1] * back[1] + d[2] * back[2]);
  return { off: l > 1e-9 ? Math.acos(Math.max(-1, Math.min(1, ahead / l))) * 180 / Math.PI : 180, fromTarget: Math.hypot(P[0] - c.target[0], P[1] - c.target[1], P[2] - c.target[2]) }; })()`);
const claims = /centre mark/.test(said);
check('the pause says the aimed point is at the centre mark only when it is (within 3 degrees of the centre)',
  !claims || s.off <= 3,
  `the toast says "${said}" with the aimed point ${s.off.toFixed(0)} degrees off the centre (${s.fromTarget.toFixed(1)} mm from the point a drag turns around; steered ${steered.toFixed(1)} mm)`);
await click('vReset');
done();
