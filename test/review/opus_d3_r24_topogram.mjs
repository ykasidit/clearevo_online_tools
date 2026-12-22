// ClearEvo.com DICOM Viewer - review round 24 (reviewer O): the share dialog says how to choose another point, and that way is refused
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
// WHAT IS WRONG: in "All series" a picture that is no stack (a topogram) keeps the 3D of the others beside it. "Share
// place" there sends the middle of the picture and says "For another one: close this, press and hold the spot on the
// slice, then share." Doing that is answered with "This series is not part of the 3D on screen, so the 3D cannot aim at
// it", nothing is marked, and the next share is the middle again. (With "This series" the same press marks the point.)
// WHO IT HURTS: anybody with "All series" chosen who wants to show a spot on the topogram or another single picture: no
// way to do it, while the page tells them how.
// EXPECTED: the press rings the point there too (Share place sends it), whatever the 3D holds.
// WHERE: public/dicom/app.js v3AimAt (`if (!v3Panel().hidden && v3.grid && v3.done) { toast(T.v3AimOther); return; }`).
//
// Runner: test/review/opus_d3_r24_run.sh. Data: gen_dicom.py's vol_* phantom, one image of its sagittal series alone (a
// series of one picture, as a topogram is).
import { H, PHONE, DESK, person, openVol, pickSeries, until, evalJs, shareLink, send, sleep, check, done, dist, VOL } from './opus_d3_r22_lib.mjs';
import { parsePlace } from '../../public/dicom/place-logic.js';

const FILES = VOL.filter((f) => /vol_ax/.test(f)).concat(VOL.filter((f) => /vol_sag/.test(f)).slice(14, 15));
for (const [name, screen] of [['phone', PHONE], ['PC', DESK]]) {
  await person(screen, '', 'all');
  await openVol('VOL axial', FILES);
  await until(`!document.getElementById('slice').disabled`);
  await pickSeries('VOL sagittal');
  check(`setup (${name}): the single picture is on view, the 3D of the axial series is kept`, await until(`${H}.cur.desc === 'VOL sagittal' && !!${H}.frame && ${H}.frame.iop.startsWith('0') && !!${H}.v3.grid && ${H}.v3.shown !== '3d'`));
  await sleep(500);
  const one = parsePlace(await shareLink()), note = await evalJs(`document.getElementById('plNote').textContent`);
  check('setup: the first share is the middle, and tells to press and hold for another', /middle.*press and hold/.test(note), note.slice(0, 120));
  const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(), k = Math.min(r.width, r.height); return [r.left + r.width / 2 + k * 0.2, r.top + r.height / 2 + k * 0.15]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(900);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  const said = await evalJs(`document.getElementById('toast').textContent`);
  const two = parsePlace(await shareLink());
  check(`${name}: after a press and hold elsewhere on it, the share is of that spot`, dist(one.p, two.p) > 10, `first ${one.p}, then ${two.p}; the press was answered: "${said}"`);
}
done();
