// ClearEvo.com DICOM Viewer - review round 19 (reviewer Opus): "the aimed point: -3 mm below the eye"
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
// WHAT IS WRONG. Round 18 (0ff6cbd) made the line under the info ("the aimed point: N mm below the eye") follow every
// move of the eye, drags too. A drag swings the eye around the turning point, on an arm of 0.3 of the radius; the pause
// test asks only about the turning point. Drag up a flight paused shortly above the point, to look at the place from the
// side or from below, and the eye comes down past the point's height while the turning point has not: the line counts
// through 0 and says "the aimed point: -3 mm below the eye" (to about -30 mm here, -37 mm on the owner's whole series). The
// point is then ABOVE the eye.
// WHO IT HURTS. The person looking around the canal on the way down: which way the canal lies is the one thing the line
// is there to say, and it is the wrong way round. TH the same ("อยู่ต่ำกว่าตา -3 mm").
// EXPECTED. "N mm above the eye" (or no line) once the eye is under the point; never a minus sign.
// WHERE. public/dicom/app.js v3FlyAtStep (below = e[2] - P[2]), v3SetInfo; public/dicom/i18n.js v3FlyBelow (EN, TH).
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { send } from './fable_d3_r1a_cdp_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);
await hold(x, y);
const P = await aimed();
await evalJs(`(${H}.v3.flyTest = 1, 1)`);
await click('vFly');
const near = await until(`!!${H}.v3.fly && ${H}.v3.cam.target[2] - ${H}.v3.flyAt.p[2] <= 7`, 90000);
await click('vFly');
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await settle();
const line = () => evalJs(`(document.getElementById('vNotes').textContent.split('\\n').find((l) => /aimed point/.test(l)) || '')`);
const l0 = await line();
check('premise: the flight is paused shortly above the pressed point and says how far below the eye it is', ok && !!P && near && /: \d+ mm below the viewpoint/.test(l0), l0);
// a real drag up the picture, on the free part above its middle
const [cx, cy, h] = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 60, r.height]; })()`);
const px = Math.min(320, h - 120);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
for (let i = 1; i <= 16; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy - (px * i) / 16, button: 'left', buttons: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy - px, button: 'left', clickCount: 1 });
await sleep(500);
const eye = await evalJs(`${H}.v3.cam.pos[2]`), l1 = await line();
const waits = await evalJs(`!!${H}.v3.flyAt && !${H}.v3.flyAt.passed`);
check('premise: the drag brought the eye under the pressed point, the flight still waits above it', eye < P[2] - 1 && waits, JSON.stringify({ eye, P }));
check('the line does not call a point above the eye "below" it', !/below the viewpoint/.test(l1), `"${l1}" with the point ${(P[2] - eye).toFixed(1)} mm ABOVE the eye`);
await click('vReset');
done();
