// ClearEvo.com DICOM Viewer - review round 19 (reviewer F): at the pause over the aimed point the screen says so for 1.7 s only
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
// Runner: test/review/fable_d3_r19_run.sh (own Chrome with WebGL on CDP 9510, own page server on 8510).
//
// WHAT IS WRONG: the flight to a pressed point counts down in the 3D panel's notes ("the aimed point: N mm below the
// eye") and pauses once with the point under the centre mark. What the pause IS is told only by a toast: "The aimed
// point is at the centre mark - drag to look around it, or look at the slice view; tap Fly down to go on" - 25 words,
// shown for 1.7 s (toast(): 1700 ms), drawn at the foot of the SLICE view. Then it is gone, and so is the
// count-down line (flyAt.passed). What the screen says from then on, for as long as the person looks around:
// "Flying: the slice and the cut are set aside until Reset view" (nothing flies), and a Fly down button that is not
// pressed. Nothing says that the flight is paused and not over, that the mark is on the aimed point (it stays on it
// through every drag: the eye turns around it), how far ahead the point is, or that Fly down goes on.
//  - the owner's own CT at 1440 x 900 (S7, bone look, long press on image 279 at col 351, row 204, Detail here, Fly
//    down; looked at, not part of this check): the eye is on the 3D picture, the left half of the screen; the toast
//    comes up 600 px to the right, under the slice. The screenshot taken about 2 s after the pause shows a lit bone
//    surface, the mark, and "Flying: ..." - the last line said "16 mm below the eye". At 412 x 915 and 820 x 1180 the
//    toast is nearer the picture and is gone as fast.
// WHO IT HURTS: the owner's route ends at this pause - it is the moment the whole flight is for. A person who watched
// the picture, read slowly (a patient; Thai is the longer text) or looked up after 2 s sees a flight that stopped
// for no stated reason over an unnamed spot, in a scan read for a dehiscence where the screen must say what the mark
// is on and what it is not.
// EXPECTED: while the flight is paused for the aimed point and the mark is on it, words on the screen say so and
// stay (e.g. the notes line that counted down goes on as "the aimed point: at the centre mark, N mm ahead - Fly
// down goes on"), until the eye is moved off it, the flight goes on or Reset view.
// WHERE: public/dicom/app.js v3FlyAtStep (`toast(say)` is the only telling) and v3SetInfo (the notes drop the aimed
// point once `flyAt.passed`; `v3Aside() ? T.v3FlyAsideNote` says "Flying" while paused).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, send, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed, dist } from './fable_d3_r15_lib.mjs';

const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);   // a point of the ball's water, 10 mm left of the middle, on the slice on view
await hold(x, y);
const P = await aimed();
// every word a person can read on the page now (the 3D panel, the slice view and its toast)
const said = () => evalJs(`(() => { const t = document.getElementById('toast'); return document.getElementById('vol3d').innerText + '\\n' + (t && t.style.display !== 'none' ? t.textContent : ''); })()`);
await evalJs(`(${H}.v3.flyTest = 4, 1)`);
await click('vFly');
const counted = await until(`!!${H}.v3.fly && !!${H}.v3.flyAt && ${H}.v3.flyAt.shown !== null`, 20000) && /the aimed point: \d+ mm below the viewpoint/.test(await said());
let atPause = '';
const paused = await until(`!${H}.v3.fly`, 90000) && await evalJs(`${H}.v3.flyPaused && !!${H}.v3.flyAt && ${H}.v3.flyAt.passed`);
atPause = await said();
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
const on = dist(await evalJs(`${H}.v3.cam.target`), P);
check('premise: a long press aims, the flight counts down in the notes, pauses with the mark on the aimed point and says so at that moment',
  ok && !!P && counted && paused && on < 1 && /aimed point is at the centre mark/.test(atPause), JSON.stringify({ counted, paused, on, atPause: atPause.split('\n').slice(-2) }));
// three seconds later: the person is still looking (nothing was touched)
await sleep(3000);
const later = await said();
const tells = (s) => /aimed point|centre mark/i.test(s);
check('3 s after the pause the screen still says where the aimed point is (the flight is paused over it, nothing was touched)', tells(later),
  `all the 3D panel says: ${JSON.stringify(later.split('\n').map((l) => l.trim()).filter((l) => l && !/^[+−▲▼◀▶\d]|%$/.test(l)).join(' | '))}`);
// looking around as the pause invited: the eye turns around the point, the mark stays on it - and the screen?
const c = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c[0], y: c[1], button: 'left', clickCount: 1 });
for (let i = 1; i <= 6; i++)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c[0] + 10 * i, y: c[1] - 10 * i, button: 'left', buttons: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c[0] + 60, y: c[1] - 60, button: 'left', clickCount: 1 });
await sleep(450); await settle();
const still = dist(await evalJs(`${H}.v3.cam.target`), P);
const after = await said();
check('...and after a drag to look around it (the mark is still on the point) the screen says so', still < 1 && tells(after),
  `the mark's point is ${still.toFixed(2)} mm from the aimed point; of the aimed point the screen says nothing (the flight's note: ${JSON.stringify((after.match(/Flying[^\n]*/) || [''])[0])})`);
await click('vReset');
done();
