// ClearEvo.com DICOM Viewer - review round 24 (reviewer O): "Marked - Share place sends this point", and then it sends another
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
// WHAT IS WRONG: with the 3D off a press on the slice rings the point and says "Marked - Share place sends this point"
// (round 23). The person then turns the 3D on, to see the spot there: the new volume knows nothing of the ring (v3.aimP is
// null), the 3D is in sight, and "Share place" sends whatever the 3D's centre mark happens to be on. The ring on the slice
// view then jumps there too. The same while the 3D of a scan is still being prepared (no volume yet: the press marks).
// WHO IT HURTS: the person who did what the page asked, pressed the spot they mean and read that it will be sent: the
// message has another point, some centimetres away, and nothing says so. On a PC the ring is in sight beside the 3D
// when they press the button.
// EXPECTED: the point the page promised to send is the one sent, until another is chosen (e.g. a new volume takes the
// ringed point as its aim, as it takes the place of a link).
// WHERE: public/dicom/app.js v3AimAt (sets v3.mark alone), v3Run (v3.aimP = null without camNext), placeShare.
//
// Runner: test/review/opus_d3_r24_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, PHONE, DESK, built, person, openVol, until, click, evalJs, shareLink, send, sleep, check, done, dist } from './opus_d3_r22_lib.mjs';
import { parsePlace } from '../../public/dicom/place-logic.js';

for (const [name, screen] of [['PC', DESK], ['phone', PHONE]]) {
  await person(screen);
  await openVol('VOL axial');
  await until(`!document.getElementById('slice').disabled`);
  await click('b3d'); await sleep(400);
  check(`setup (${name}): the 3D is switched off`, (await evalJs(`!${H}.v3.on && ${H}.v3.shown === 'slice'`)));
  const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(), k = Math.min(r.width, r.height); return [r.left + r.width / 2 + k * 0.16, r.top + r.height / 2 + k * 0.12]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(900);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  const mark = await evalJs(`${H}.v3.mark && ${H}.v3.mark.p`), said = await evalJs(`document.getElementById('toast').textContent`);
  check('setup: a press on the slice marks the point and promises to send it', !!mark && /Share place sends this point/.test(said), `${mark} "${said}"`);
  const at = parsePlace(await shareLink());
  check('premise: with the 3D off, that point is sent', dist(at.p, mark) < 0.1);
  await click('b3d');
  check('setup: the 3D is switched on and builds', await until(built, 90000));
  await sleep(500);
  const pl = parsePlace(await shareLink());
  check(`${name}: with the 3D on, "Share place" still sends the point that was marked`, dist(pl.p, mark) < 2.5, `marked ${mark.map((v) => v.toFixed(1))}, sent ${pl.p} (${dist(pl.p, mark).toFixed(0)} mm away)`);
}
done();
