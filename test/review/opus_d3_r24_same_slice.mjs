// ClearEvo.com DICOM Viewer - review round 24 (reviewer O): a second share from the same slice sends the first point again, out of sight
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
// WHAT IS WRONG: from the slice view "Share place" sends the ringed point when there is one on the slice on view
// (markOnSlice) - also when the person has zoomed in and moved on, so that the ring is not on the screen at all. A share
// with nothing pressed makes the ring itself (the middle, and it says so). So: zoom in, share the first spot, pan to a
// second spot on the same slice, share again - the second message has the first point, and this time not even the
// sentence "The point is the middle of this slice" (there is a ring, middle = false).
// WHO IT HURTS: somebody showing two things on one slice, zoomed in, on a phone (3D on or off alike); whoever pressed a
// spot earlier, zoomed in elsewhere and shares. The one who opens the link is taken to the wrong spot.
// EXPECTED: a point that is not in the part of the slice on the screen is not what the person is sharing: take what is in
// the middle (and say so), as without a ring - or say that the ringed point, out of sight, is the one sent.
// WHERE: public/dicom/app.js placeShare (`q = at || sliceAt(...)`), markOnSlice (tests the image's edges, not the view's).
//
// Runner: test/review/opus_d3_r24_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, PHONE, person, openVol, until, click, evalJs, shareLink, send, sleep, check, done } from './opus_d3_r22_lib.mjs';
import { parsePlace } from '../../public/dicom/place-logic.js';

const unlocked = `!document.getElementById('slice').disabled`;
async function drag(dx, dy) {
  const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width / 2 - ${dx / 2}, r.top + r.height / 2 - ${dy / 2}]; })()`);
  const ev = (type, k) => send('Input.dispatchMouseEvent', { type, x: x + dx * k, y: y + dy * k, button: 'left', buttons: 1, clickCount: 1 });
  await ev('mousePressed', 0);
  for (let i = 1; i <= 20; i++) await ev('mouseMoved', i / 20);
  await ev('mouseReleased', 1);
  await sleep(500);
}
const note = () => evalJs(`document.getElementById('plNote').textContent`);
for (const off of [false, true]) {
  const w = off ? '3D switched off' : '3D on';
  await person(PHONE);
  await openVol('VOL axial');
  await until(unlocked);
  if (off) { await click('b3d'); await sleep(300); }
  else { await click('vwSlice'); await sleep(300); }
  check(`setup (${w}): the slice view is on the screen`, (await evalJs(`${H}.v3.shown`)) === 'slice');
  await click('tZoom'); await drag(0, -260); await click('tPan');   // zoomed in, the Pan tool
  const one = parsePlace(await shareLink());
  check('setup: the first share is the middle of the view, and says so', Math.hypot(one.p[0], one.p[1]) < 3 && /middle/.test(await note()), `point ${one.p}`);
  await drag(0, -300); await drag(0, -300);
  const zoom = await evalJs(`document.getElementById('ovBR').textContent.replace(/\\s+/g, ' ')`);
  // the ring (v3.mark), 126 mm of image across 412 px at zoom 1: is it on the screen?
  const ring = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(), z = parseFloat(${JSON.stringify(zoom)}.match(/zoom (\\d+)/)[1]) / 100; return { far: 600 > r.height / 2 + 11, z, h: r.height }; })()`);
  check('premise: the first point, 600 px up from the middle now, is off the screen', ring.far && ring.z > 3, JSON.stringify(ring));
  const two = parsePlace(await shareLink()), said = await note();
  const moved = Math.hypot(...two.p.map((v, k) => v - one.p[k]));
  check(`${w}: panned to another spot of that slice, the second share is not the first point again (or says so)`, moved > 5 || /ring|sight|marked/i.test(said),
    `${zoom}; first ${one.p}, second ${two.p}; the dialog's note: "${said.slice(0, 90)}..."`);
}
done();
