// ClearEvo.com DICOM Viewer - review round 21 (reviewer F, the merge): arrows_after_toolbar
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
// WHAT IS WRONG: on the site version before the merge (19fb77c) the arrow keys step the slices wherever the keyboard
// is. Since round 2 the window keydown handler returns for a key from any <button> on the page, not only from the 3D
// panel's own controls. A mouse click leaves the keyboard on the button clicked, so after a click on ANY toolbar
// button of the 2D viewer (Browse, Brightness, Zoom, Measure, Reset, the slice row's next / previous, and Open file:
// the keyboard comes back to it when the file dialog closes) ArrowDown / ArrowUp do nothing until the person clicks
// on the picture - which in Measure sets a measure point. Nothing on screen says why the keys stopped.
// Measured on the built page: click Browse, ArrowDown: 21/40 stays 21/40; the same on 19fb77c: 22/40 -> 23/40.
// WHO IT HURTS: everyone on a PC who scrolls a scan with the arrow keys: the first thing they do is click Open file
// or a tool, and the keys that work on clearevo.com/dicom/ today are dead after the deploy.
// EXPECTED: as before the merge: an arrow key steps the slice unless the control that has the keyboard uses the
// arrows itself (a slider, a select, a text field, the 3D panel). A toolbar button of the 2D viewer does not.
// WHERE: public/dicom/app.js window 'keydown': tg.closest('input, select, textarea, button, #vol3d') - 'button'
// reaches every button of the page (the 3D panel's own buttons are inside #vol3d already).
//
// Runner: test/review/fable_d3_r21_run.sh. Data: gen_dicom.py's vol_ax phantom (synthetic).
import { H, built, load, drop, dataFiles, until, evalJs, sleep, check, done, mouseClick, key } from './fable_d3_r11_lib.mjs';

await load('this');
await drop(dataFiles('vol_ax'));
const ok = await until(`${H}.series().length === 1`) && await until(built, 90000);
await sleep(400);
check('setup: the axial phantom opens (40 slices)', ok);
if (ok) {
  const at = () => evalJs(`${H}.idx`);
  const focus = () => evalJs(`(document.activeElement && (document.activeElement.id || document.activeElement.tagName))`);
  const down = async () => { await key('ArrowDown', 'ArrowDown', 40); await sleep(500); };
  let i0 = await at();
  await down();
  check('premise: ArrowDown steps one slice with the keyboard on the page', await at() === i0 + 1, `${i0} -> ${await at()}`);
  for (const [id, name] of [['tBrowse', 'Browse'], ['tWL', 'Brightness'], ['tZoom', 'Zoom'], ['bReset', 'Reset']]) {
    await mouseClick(id); await sleep(400);
    i0 = await at();
    await down();
    const i1 = await at();
    check(`after a click on ${name}, ArrowDown still steps one slice (as on the site before the merge)`, i1 === i0 + 1, `slice index ${i0} -> ${i1}, keyboard on #${await focus()}`);
  }
  await mouseClick('bNext'); await sleep(500);
  i0 = await at();
  await key('ArrowUp', 'ArrowUp', 38); await sleep(500);
  check('after a click on the next-slice button, ArrowUp steps one slice back', await at() === i0 - 1, `slice index ${i0} -> ${await at()}`);
  // the round 2 rule stays: an arrow on the 3D panel's level slider is the slider's
  await evalJs(`(document.getElementById('vLevel').focus(), 1)`);
  i0 = await at();
  await key('ArrowRight', 'ArrowRight', 39); await sleep(500);
  check('kept: an arrow on the 3D level slider does not step the slice', await at() === i0, `slice index ${i0} -> ${await at()}`);
}
done();
