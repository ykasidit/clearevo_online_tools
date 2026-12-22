// ClearEvo.com DICOM Viewer - review round 20 (reviewer F): a flight that goes on after looking around ends in an empty picture without a word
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
// WHAT IS WRONG: at the pause over the aimed point the screen invites two things (round 19, toast and notes): "drag
// to look around it" and "Fly down goes on". Doing both in that order - the whole point of the pause - sends the
// flight on along the line the eye now looks (the flight is steered by the view). After a drag of 150 px (the eye
// about 70 degrees round the point) it goes out through the SIDE of the scan and stops where the eye can go no
// further (v3FlyRun: `still > 1`). The flight is then over: the button is up, the pause's notes are gone, the
// picture is the empty background with the centre mark on nothing - and no word. The end-of-flight note of round
// 19 ("The eye is below the scan: Reset view goes back") is tied to the eye's HEIGHT (camBelow), so it comes only
// when the flight happens to leave through the bottom; the same flight untouched says it (the last check's
// premise). A drag of 40 px still ends below; from about 60 degrees on it does not (the turning point is held at
// 1.5 radii from the centre, whatever the scan).
//  - here (1440 x 900, looked at): the 3D panel black, "S3 CT VOL axial / 64x64x40 ..." over it, nothing else; a tap
//    on Fly down then starts a new flight down the EDGE of the scan's box (over where the eye ended).
// WHO IT HURTS: the owner at the end of his route (pause over the canal, look at it from the side, go on), a newcomer
// the same: the 3D is suddenly empty, nothing says the eye has left the scan or that Reset view brings it back - it
// looks broken. The words exist; they are shown in the wrong cases (fable_d3_r20_below_in_sight) and not in this one.
// EXPECTED: when a flight ends with the eye outside the scan and nothing of it in the picture - below, beside or
// above - the screen says so and names Reset view, for as long as it is so.
// WHERE: public/dicom/app.js v3FlyNotes (`camBelow` is the only test for "the flight is over, the eye is out"),
// v3FlyRun (the end by `still > 1` says nothing).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold } from './fable_d3_r15_lib.mjs';
import { drag, said, eye, english } from './fable_d3_r20_lib.mjs';

const TELLS = /Reset view/;   // any words that name the way back (the notes and the toast only: not the button)
const ok = await openPhantom('VOL axial');
await english();
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);
// press, fly to the pause over the point; then (around > 0) look around it as invited; then go on to the flight's end
async function route(around) {
  await click('vReset'); await settle();
  await hold(x, y);
  await evalJs(`(${H}.v3.flyTest = 3, 1)`);
  await click('vFly');
  const paused = await until(`!${H}.v3.fly && ${H}.v3.flyPaused && !!${H}.v3.flyAt && ${H}.v3.flyAt.passed`, 90000);
  const invited = await said();
  if (around) await drag(0, -around);
  await click('vFly');
  const flew = await until(`!!${H}.v3.fly`, 5000);
  const ended = await until(`!${H}.v3.fly`, 90000);
  await evalJs(`(${H}.v3.flyTest = 0, 1)`);
  await sleep(2200); await settle();   // the person looks at what is left (any toast of the moment has gone)
  return { ok: paused && flew && ended && /drag to look around it/.test(invited) && /Fly down goes on/.test(invited), e: await eye(), said: (await said()).trim() };
}
const a = await route(150);
check('premise: the pause invites "drag to look around it" and "Fly down goes on"; after both the flight has ended by itself with nothing of the scan in the picture',
  ok && a.ok && !a.e.fly && !a.e.paused && a.e.drawn < 0.005, JSON.stringify(a.e));
check('...and the screen says the eye has left the scan and names Reset view', TELLS.test(a.said), `all the words over the empty picture: ${JSON.stringify(a.said)}`);
const b = await route(0);
check('premise: the same flight not turned ends below the scan, as empty - and that end is told', b.ok && !b.e.fly && b.e.drawn < 0.005 && TELLS.test(b.said), JSON.stringify(b));
await click('vReset');
done();
