// ClearEvo.com DICOM Viewer - review round 14 (reviewer F): on a phone the info lines lie over the centre mark and the picture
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
// Runner: test/review/fable_d3_r14_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// WHAT IS WRONG: the owner's route on a phone is "aim the centre mark, Fly down, pause, Detail here, fly again through
// the box". A phone's 3D panel is short (245 px of picture at 390 x 844, the controls on top of it), and the info
// lines sit over the picture's top left with no background. With the whole scan they are two or three lines. In a
// Detail box they gain "detail: a N mm box around the chosen point", and a flight (running or paused) adds "Flying:
// the slice and the cut are set aside until Reset view"; each wraps on a phone. The block then reaches down over the
// middle of the picture: the text runs through the centre mark (#vAim, new in 1833187) and through what the mark is
// on - the one place the person is asked to look at and aim with. Light text over a bone picture: neither can be read.
// Seen on the owner's own CT (S7, a Detail box over the left inner ear, flight paused): at 390 x 844 the block covers
// the top half of the picture and the mark; at 360 x 640 (the panel beside the slice view, 179 px wide) its nine
// lines cover the picture from the controls down to the move pad - nothing of the 3D is left to see.
// WHO IT HURTS: the owner on his phone at the very step he is after (the Detail box around the canal, flying in it).
// EXPECTED: the info lines never lie over the centre mark (the aim) - in every layout, also in a Detail box and
// while flying. How (a shorter note, the lines stepping aside as they do in the shortest panels, a place beside the
// picture) is the writer's choice.
// WHERE: public/dicom/index.html #vInfo / #vol3d.tight #vInfo (top under the controls, no height limit);
// public/dicom/app.js v3SetInfo (the notes), v3Paint (#vAim at the canvas centre).
// Data: gen_dicom.py's phantom (synthetic).
import { H, built, send, until, sleep, click, openPhantom, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

let ok = await openPhantom('VOL axial');
const lay = () => evalJs(`(() => { const a = document.getElementById('vAim').getBoundingClientRect(), i = document.getElementById('vInfo'), b = i.getBoundingClientRect(), c = document.getElementById('vcv').getBoundingClientRect();
  const shown = getComputedStyle(i).display !== 'none' && b.height > 0;
  return { tight: document.getElementById('vol3d').classList.contains('tight'), picture: [Math.round(c.width), Math.round(c.height)], mark: a.width > 0 ? [Math.round(a.top), Math.round(a.bottom)] : null,
    info: shown ? [Math.round(b.top), Math.round(b.bottom)] : null, lines: i.textContent.split('\\n').length,
    over: shown && a.width > 0 && b.top < a.bottom && b.bottom > a.top && b.left < a.right && b.right > a.left }; })()`);
for (const [w, h] of [[390, 844], [360, 640]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  await settle(); await settle();
  const whole = await lay();
  check(`premise ${w} x ${h}: the mark is shown (one view at a time since 1.10: the panel is no longer short), and with the whole scan the info lines are clear of it`, ok && !!whole.mark && !whole.over, JSON.stringify(whole));
  // the owner's step: Detail here (a local file builds at once), then a flight, paused
  await click('vDetail');
  ok = await until(`!!${H}.v3.detail && ${built}`, 30000);
  await evalJs(`(${H}.v3.flyTest = 0.0005, 1)`);
  await click('vFly'); await sleep(300); await click('vFly');
  await settle();
  const s = await lay();
  const paused = await evalJs(`${H}.v3.flyPaused && !!${H}.v3.detail`);
  check(`${w} x ${h}, a Detail box, the flight paused: the info lines do not lie over the centre mark`, ok && paused && !!s.mark && !s.over,
    `mark at y ${s.mark}, info lines from y ${s.info && s.info[0]} to ${s.info && s.info[1]} (${s.lines} lines before wrapping), picture ${s.picture}`);
  await click('vReset'); await click('vDetail');
  ok = await until(`!${H}.v3.detail && ${built}`, 30000);
  await settle();
}
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
done();
