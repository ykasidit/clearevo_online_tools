// ClearEvo.com DICOM Viewer - review round 16 (reviewer F): in a Detail box, a point pressed outside it and Fly down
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
// WHAT IS WRONG: inside a Detail box, a long press on the slice view at a point OUTSIDE the box says "Aimed: the 3D
// faces this slice at the point you pressed - Detail here and Fly down go there". Detail here does (a new box there,
// round 15). Fly down does not: camTop keeps the eye over the volume on view (the box), so the flight comes down along
// the box's nearest edge, far beside the pressed point - and the round-15 pause still runs against that point: the
// info line counts "the aimed point: N mm below" all the way and the flight stops with "At the height of the aimed
// point - look around here or at the slice view; tap Fly down to go on". Here: a box around x = -32 (it ends at
// x = 8), the point pressed at x = 52; the flight comes down at x = 8, 44 mm beside the point, counts down to it and
// pauses "at" it. A point above the box's top pauses on the first step, one below its bottom never.
// WHO IT HURTS: the owner with a Detail box on one ear who presses on the other ear (or on anything more than half
// a box away - a box is 57 mm on his scan, 20-80 mm by the device) and taps Fly down, as the toast tells him: he is
// told he is at the height of the point he pressed and to look around "here", in a box that does not hold it. On
// a scan read for a dehiscence every sentence on the screen has to be true.
// EXPECTED: Fly down after a press either comes down over the pressed point (a flight in a volume that holds it), or
// does not claim it: no "aimed point" line and no pause "at the height of the aimed point" while the eye is not over
// that point (and the press's toast should not promise a flight there).
// WHERE: public/dicom/app.js $('vFly').onclick (v3.flyAt = the pressed point whatever the volume on view holds;
// camTop clamps the eye into the box) and v3AimAt's toast T.v3Aimed inside a Detail box.
import { H, built, until, sleep, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

let ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
// the first point: 32 mm to the patient's right of the middle; Detail here builds its box around it
const [x1, y1] = await imgAt(16, 32);
await hold(x1, y1);
const P1 = await aimed();
await click('vDetail');
ok = ok && await until(`!!${H}.v3.detail && ${built}`, 60000);
await settle();
// the box on view, patient mm: [lo, hi] along x
const span = await evalJs(`(() => { const m = ${H}.v3.grid.m; let lo = Infinity, hi = -Infinity;
  for (let c = 0; c < 8; c++) { const x = m[0] * (c & 1) + m[4] * ((c >> 1) & 1) + m[8] * ((c >> 2) & 1) + m[12]; lo = Math.min(lo, x); hi = Math.max(hi, x); }
  return [lo, hi]; })()`);
// the second point: on the same slice, 52 mm to the patient's left of the middle
const [x2, y2] = await imgAt(58, 32);
await hold(x2, y2);
const P2 = await aimed();
check('premise: a Detail box around the first pressed point; the second pressed point is aimed and lies outside the box',
  ok && !!P1 && !!P2 && !!span && P2[0] > span[1] + 20, JSON.stringify({ P1, P2, boxX: span }));
await evalJs(`(${H}.v3.flyTest = 4, 1)`);
await click('vFly');
await sleep(300);
const beside = (e) => (P2 && e ? Math.hypot(P2[0] - e[0], P2[1] - e[1]) : NaN);
const start = await evalJs(`({ fly: !!${H}.v3.fly, eye: ${H}.v3.cam.pos, at: !!${H}.v3.flyAt })`);
const vox = await evalJs(`Math.max(...${H}.v3.grid.vox)`);
check('Fly down after the press: the flight comes down over the pressed point, or none starts',
  !start.fly || beside(start.eye) <= vox, `the flight comes down ${beside(start.eye).toFixed(1)} mm beside the pressed point (eye x ${start.eye[0].toFixed(1)}, pressed x ${P2[0].toFixed(1)}; the box ends at x ${span[1].toFixed(1)})`);
// what the screen says on the way down, and where it stops
let said = '';
await until(`(() => { const t = document.getElementById('vInfo').textContent.split('\\n').find((l) => /aimed point/.test(l)); if (t) window.__r16said = t; return !${H}.v3.fly; })()`, 60000);
said = await evalJs(`window.__r16said || ''`);
const end = await evalJs(`({ paused: ${H}.v3.flyPaused, atPoint: !!${H}.v3.flyAt && ${H}.v3.flyAt.passed, eye: ${H}.v3.cam.pos })`);
check('...and the screen claims the aimed point ("N mm below", the pause at its height) only for an eye over it',
  !(said || (end.paused && end.atPoint)) || beside(end.eye) <= vox,
  `${said ? `the info line said "${said}"` : 'no line'}; ${end.paused && end.atPoint ? 'the flight paused "At the height of the aimed point"' : 'no pause'} with the eye ${beside(end.eye).toFixed(1)} mm beside it`);
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await click('vReset');
done();
