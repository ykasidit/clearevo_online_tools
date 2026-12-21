// ClearEvo.com DICOM Viewer - review round 19 (reviewer Opus): Detail here at the aimed point goes somewhere else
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
// Runner: test/review/opus_d3_r19_run.sh (own Chrome with WebGL on CDP 9520, own page server on 8520).
//
// WHAT IS WRONG. The flight to a pressed point pauses with "The aimed point is at the centre mark - drag to look around
// it". The centre mark is what Detail here goes for, and the long press had promised "Detail here and Fly down go
// there". But the snap (v3FlyAtStep) and the flight made new cameras, so v3.aimP.cam !== v3.cam and v3AimPoint() no
// longer knows the point: Detail here takes the first surface on the way from the eye, and the eye hangs 0.3 of the
// volume's radius above the point (30 mm here; 37 mm on the owner's S7 series, more than half his 57 mm Detail box, so
// there the box can miss the point altogether). The info line then says "a box around the chosen point", and Fly down
// in the box pauses on that other surface and says again "The aimed point is at the centre mark".
// WHO IT HURTS. The owner's route in its other order: press on the canal, Fly down over it, pause at it, and only now
// Detail here to see it sharp. The sharp box is centred on bone up to 37 mm above the canal, and the next flight stops at
// that bone and calls it the aimed point. He looks for the dehiscence in the wrong place.
// EXPECTED. At that pause, the eye not moved since, Detail here builds its box around the aimed point (and Fly down in it
// goes there).
// WHERE. public/dicom/app.js v3FlyAtStep (the branch that sets the turning point onto the point): v3.aimP = { p: P,
// cam: v3.cam, press: false } there (press false: in a Detail box the button stays the way back to the whole scan).
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, until, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed, dist } from './fable_d3_r15_lib.mjs';

const toast = () => evalJs(`document.getElementById('toast').textContent`);
const clear = () => evalJs(`(document.getElementById('toast').textContent = '', 1)`);
const built = `!${H}.v3.job && ${H}.v3.done > 0 && ${H}.v3.done === ${H}.v3.plan.length`;
const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);
await hold(x, y);
const P = await aimed();
await evalJs(`(${H}.v3.flyTest = 2, 1)`);
await clear();
await click('vFly');
await until(`!${H}.v3.fly`, 60000);
await settle();
const said = await toast(), t = await evalJs(`${H}.v3.cam.target`);
check('premise: the flight to the pressed point pauses and says it is at the centre mark, and it is', ok && !!P && /at the centre mark/.test(said) && dist(t, P) < 0.5, JSON.stringify({ P, t, said }));
await click('vDetail');
await until(`!!${H}.v3.detail && ${built}`, 60000);
await settle();
const d = await evalJs(`${H}.v3.detail`), note = await evalJs(`document.getElementById('vNotes').textContent`), vox = await evalJs(`${H}.v3.grid.voxel`);
check('premise: Detail here builds a box "around the chosen point"', !!d && /around the chosen point/.test(note), JSON.stringify({ d, note }));
check('the box is around the point that was at the centre mark', !!d && dist(d.center, P) <= 3 * vox, d && `its centre is ${dist(d.center, P).toFixed(1)} mm from the aimed point (the box is ${d.half} mm each way, a voxel ${vox.toFixed(1)} mm)`);
await clear();
await click('vFly');
await until(`!${H}.v3.fly`, 60000);
await settle();
const said2 = await toast(), t2 = await evalJs(`${H}.v3.cam.target`);
check('the flight in the box says "the aimed point is at the centre mark" at the aimed point only', !/at the centre mark/.test(said2) || dist(t2, P) <= 3 * vox, `"${said2}" with the pressed point ${dist(t2, P).toFixed(1)} mm from the mark's point`);
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await click('vReset');
done();
