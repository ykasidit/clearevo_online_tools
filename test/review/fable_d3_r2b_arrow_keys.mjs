// ClearEvo.com DICOM Viewer - review round 2 (reviewer B) of the 3D panel: arrow keys on the 3D controls also step the 2D slice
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
// WHAT IS WRONG: the page's window keydown handler turns every arrow key into "next / previous slice", whatever
// has the focus. The 3D panel added three keyboard-operated controls (the surface-level slider #vLevel and the
// select boxes #vLook and #vSrc): with the focus on one of them an arrow key changes the control AND steps the
// slice view. Three presses of Right on the level slider move the surface level by three notches and the 2D
// viewer three slices away.
// WHO IT HURTS: the doctor (or any keyboard user) who is looking at one slice and tunes the 3D skin / bone level
// or changes the look with the keyboard: the slice under study walks away, and with "Cut at slice" on the 3D
// cut moves too - the thing being adjusted changes under the adjustment.
// EXPECTED: an arrow key pressed inside a form control of the 3D panel (slider, select) belongs to that control
// only; the slice does not move.
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
await c.load(1440, 900, false);
await c.drop(DATA, vol);
await c.until(`${H}.series().length === 3`);
await c.until(built);
await sleep(300);
const key = async (k, vk) => {
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: vk });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk });
};
const st = async () => JSON.parse(await c.evalJs(`JSON.stringify({ idx: ${H}.idx, level: ${H}.v3.level, look: ${H}.v3.look })`));
await c.evalJs(`document.getElementById('vLevel').focus()`);
const a = await st();
for (let i = 0; i < 3; i++)
  await key('ArrowRight', 39);
await sleep(300);
const b = await st();
c.check('setup: the arrow keys move the focused level slider', b.level > a.level, `level ${a.level} -> ${b.level}`);
c.check('arrow keys on the level slider leave the 2D slice where it is', b.idx === a.idx, `slice ${a.idx + 1} -> ${b.idx + 1} after 3x ArrowRight on #vLevel`);
await c.evalJs(`document.getElementById('vLook').focus()`);
await key('ArrowDown', 40);
await sleep(300);
const d = await st();
c.check('setup: ArrowDown changes the focused look select', d.look !== b.look, `look ${b.look} -> ${d.look}`);
c.check('an arrow key on the look select leaves the 2D slice where it is', d.idx === b.idx, `slice ${b.idx + 1} -> ${d.idx + 1} after ArrowDown on #vLook`);
c.finish();
