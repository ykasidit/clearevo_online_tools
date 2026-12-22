// ClearEvo.com DICOM Viewer - review round 20 (reviewer F): "The eye is below the scan: Reset view goes back" over a scan in full view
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
// Runner: test/review/fable_d3_r20_run.sh (own Chrome with WebGL on CDP 9530, own page server on 8530).
//
// WHAT IS WRONG: round 19 added a note for a flight that ended under the scan (nothing left to see): "The eye is
// below the scan: Reset view goes back". It is shown whenever no flight is on and the eye's height is under the
// volume's lowest point by 0.15 of its radius (v3FlyNotes: `camBelow(v3.grid, v3.cam)`) - which is also every plain
// look at the scan from underneath. Nobody flew, the eye is outside at its usual distance, the whole scan is in the
// middle of the picture - and the first line over it says the eye has left and how to "go back".
//  - the whole scan (here and at 390 x 844, EN and TH, looked at): a drag up the picture by 150 px from the first view
//    (the skull base from below) - the note comes up over the scan in full view;
//  - after a long press on an axial slice (the eye above, looking down), turning the view half round to see the point
//    from the other side: the same;
//  - in a Detail box it takes less: the box is small and the eye stays at the whole scan's distance, so a view 20
//    degrees from below level says it. There the words are also untrue of the scan: the eye is under the BOX; on a
//    head CT with a box around the inner ear it is at the height of the jaw, inside the scan (reasoned from the
//    code: v3.grid is the box's grid; not measured on a real scan).
//  - a phone's short panel cuts the notes from the end and the flight's lines come first: this line takes the place
//    of "N slices could not be read" / "no orientation tags" (what the picture lacks).
// WHO IT HURTS: a newcomer turning the head over to look at it from below (the first thing a drag does), and the owner
// looking up at the canal's roof from underneath in his Detail box: the screen tells them, over a picture that is
// fine, that the eye is out of the scan and that Reset view "goes back" - they reset and lose the view they made, or
// stop trusting the notes that matter in a scan read for a dehiscence.
// EXPECTED: the note is for an eye that has gone out under the scan with nothing of it ahead (a flight's end, a swim
// through the bottom looking down). Looking at the scan from below says nothing, in the whole scan and in a box.
// WHERE: public/dicom/app.js v3FlyNotes (`!v3Aside()` -> camBelow alone decides); rust/dicom3d cam_below (the eye's
// height only, not where it looks).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { H, until, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold } from './fable_d3_r15_lib.mjs';
import { drag, notes, eye, english } from './fable_d3_r20_lib.mjs';

const BELOW = /below the scan|Reset view goes back/i;
const ok = await openPhantom('VOL axial');
await english();
await setLook('bone');
await settle();
const first = await notes();
const en = /Reset view/.test(await evalJs(`document.getElementById('vReset').textContent`));
await drag(0, -150);   // the scan turned over: seen from underneath, from outside
const e1 = await eye(), n1 = await notes();
check('premise: nothing flew; a drag up the picture shows the whole scan from below (the eye outside, the scan drawn in the picture)',
  ok && en && !BELOW.test(first) && !e1.fly && !e1.paused && e1.pitch < -0.5 && e1.drawn > 0.05, JSON.stringify(e1));
check('looking at the whole scan from below, the notes do not say the eye has left it', !BELOW.test(n1), `the notes over the scan in full view: ${JSON.stringify(n1)}`);
// the same in a Detail box, from a little below level
await click('vReset'); await settle();
const [x, y] = await imgAt(37, 32);
await hold(x, y);
await click('vDetail');
const boxed = await until(`!!${H}.v3.detail && !!${H}.v3.grid && !${H}.v3.job && ${H}.v3.plan.length > 0 && ${H}.v3.done === ${H}.v3.plan.length`, 60000);
await settle();
const n2 = await notes();
await drag(0, -240);   // from straight above to 20 degrees below level
const e3 = await eye(), n3 = await notes();
check('premise: a Detail box builds around the pressed point (no such note on opening it), and a drag shows the box from a little below level',
  boxed && !BELOW.test(n2) && e3.pitch < 0 && e3.pitch > -0.6 && e3.drawn > 0.05, JSON.stringify({ n2, e3 }));
check('looking at a Detail box from a little below level, the notes do not say the eye is below the scan', !BELOW.test(n3), `the notes over the box in full view: ${JSON.stringify(n3)}`);
await evalJs(`(document.getElementById('vDetail').click(), 1)`);
done();
