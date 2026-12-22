// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): lost_context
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
// WHAT IS WRONG: a flight goes on while the picture is gone. When the browser takes the WebGL context away (a phone
// does it when the tab goes to the background or memory is short) the panel says the graphics reset and nothing is
// drawn, but v3FlyRun keeps moving the eye, the button keeps saying "Stop flying", and the flight runs to its end
// below the scan. When the picture comes back the person is under the scan looking at nothing, the flight they
// started is over, and Fly down starts again from the top: the part they wanted to see passed unseen.
// EXPECTED: a flight nobody can see does not advance: with the context lost the eye stays where it is (or the flight
// stops and the button says so).
// WHERE: public/dicom/app.js v3FlyRun (its loop checks only signal / grid / cam); v3GlLost does not touch v3.fly.
import { H, openPhantom, click, sleep, until, evalJs, check, done } from './fable_d3_r11_lib.mjs';

if (await openPhantom('VOL axial')) {
  await evalJs(`(${H}.v3.flyTest = 0.3, 1)`);
  await click('vFly');
  await sleep(400);
  await evalJs(`(() => { window.__lose = ${H}.v3.vs.gl.getExtension('WEBGL_lose_context'); window.__lose.loseContext(); return 1; })()`);
  const lost = await until(`!!${H}.v3.msg && ${H}.v3.msg.t === 'v3Lost'`, 5000);
  const z0 = await evalJs(`${H}.v3.cam.pos[2]`);
  await sleep(2000);
  const s = await evalJs(`({ z: ${H}.v3.cam.pos[2], fly: !!${H}.v3.fly, btn: document.getElementById('vFly').textContent, msg: document.getElementById('vMsg').textContent })`);
  check('premise: the context is lost mid-flight and the panel says so', lost, s.msg);
  check('with the picture lost the eye does not fly on', Math.abs(s.z - z0) < 0.01, `the eye went ${(z0 - s.z).toFixed(1)} mm further down in 2 s behind "${s.msg}" (button: "${s.btn}")`);
  await evalJs(`(window.__lose.restoreContext(), ${H}.v3.fly && document.getElementById('vFly').click(), ${H}.v3.flyTest = 0, 1)`);
}
done();
