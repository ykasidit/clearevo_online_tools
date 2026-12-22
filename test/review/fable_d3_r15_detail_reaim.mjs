// ClearEvo.com DICOM Viewer - review round 15 (reviewer F): a long press while a Detail box is on view - the aim is lost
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
// Runner: test/review/fable_d3_r15_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// WHAT IS WRONG: with a Detail box on view, a long press on the slice view still says "Aimed: ... Detail here and Fly
// down go there". The Detail here button does not go there: pressed while a box is on view it means "the whole scan
// again", and the way back re-frames the eye on the scan's middle (camNext target: null), which drops the pressed
// point. A second tap then builds a box around whatever the whole scan shows at its centre from that direction - not
// around the pressed point. No number of taps gets the box the toast promised; the person must find the slice and
// press again, and nothing says so.
// WHO IT HURTS: the owner's route, second try: the first box sits a little off the canal (the first press was by eye
// on a small slice view), he finds the canal on a slice, presses there, taps Detail here - and gets the whole scan,
// then a box somewhere else.
// EXPECTED: what the toast says: after the press, Detail here ends with a box around the pressed point - at once, or
// (the whole scan first, the button's old meaning) at the next tap, the aim kept across the way back.
// WHERE: public/dicom/app.js $('vDetail').onclick: `if (v3.detail) { v3.camNext = { ..., target: null, eye: null } ...`
// taken before v3AimPoint is looked at; v3AimAt's toast is the same in both states.
import { H, built, until, click, openPhantom, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed, dist } from './fable_d3_r15_lib.mjs';

let ok = await openPhantom('VOL axial');
// a first box, around what the centre mark is on
await click('vDetail');
ok = await until(`!!${H}.v3.detail && ${built}`, 60000) && ok;
await settle();
const first = await evalJs(`${H}.v3.detail`);
// the press: inside the ball, 15 mm in front of and 13 mm beside its middle, on the slice on view
const [x, y] = await imgAt(38.5, 24.5);
await hold(x, y);
const P = await aimed();
const said = await evalJs(`(() => { const t = document.getElementById('toast'); return t && t.style.display !== 'none' ? t.textContent : ''; })()`);
check('premise: a Detail box is on view; a long press inside it aims there and the toast says Detail here goes there',
  ok && !!first && !!P && [0, 1, 2].every((i) => Math.abs(P[i] - first.center[i]) < first.half) && /Detail here/.test(said), JSON.stringify({ P, box: first, said }));
const steps = [];
let got = null;
for (let n = 1; n <= 2 && !got; n++) {
  await click('vDetail');
  await until(built, 60000);
  await settle();
  const d = await evalJs(`${H}.v3.detail`), keeps = await aimed();
  steps.push(`tap ${n}: ${d ? `a box ${dist(d.center, P).toFixed(1)} mm from the pressed point` : `the whole scan, the aim ${keeps ? 'kept' : 'lost'}`}`);
  if (d && dist(d.center, P) < 1)
    got = d;
}
check('...and Detail here, tapped (twice at most), builds its box around the pressed point', !!got, steps.join('; '));
if (await evalJs(`!!${H}.v3.detail`))
  await click('vDetail');
done();
