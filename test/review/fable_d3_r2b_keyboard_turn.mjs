// ClearEvo.com DICOM Viewer - review round 2 (reviewer B) of the 3D panel: the 3D view cannot be turned or zoomed without a pointer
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
// WHAT IS WRONG: every way to look at the volume is a pointer gesture on the canvas (drag = turn, wheel / pinch =
// zoom, tap = go to the slice). The canvas is not in the tab order (no tabindex) and has no key handler, so with
// a keyboard alone the 3D view shows one fixed angle for ever; "Reset view" is the only view control a keyboard
// reaches. (The 2D viewer next to it does have keys: arrows step slices, Ctrl +/- zoom.)
// WHO IT HURTS: a doctor or patient on a PC who works by keyboard (a motor impairment, a broken mouse, a
// screen-reader user with some sight): the back and the sides of the head cannot be seen at all.
// EXPECTED (WCAG 2.1.1): the canvas takes the focus by Tab and keys turn and zoom it - this check presses the
// arrow keys and + on the focused canvas; if other keys are chosen, change the keys here.
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
await c.load(1440, 900, false);
await c.drop(DATA, vol);
await c.until(`${H}.series().length === 3`);
await c.until(built);
await sleep(300);
const key = async (k, vk, text) => {
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: vk, text });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk });
};
// Tab from the 3D button through the page: does the focus ever land on the canvas?
await c.evalJs(`document.getElementById('b3d').focus()`);
const seen = [];
for (let i = 0; i < 30; i++) {
  await key('Tab', 9);
  seen.push(await c.evalJs(`document.activeElement.id || document.activeElement.tagName`));
}
c.check('setup: Tab reaches the panel controls', seen.includes('vSrc') && seen.includes('vSave'), seen.join(' '));
c.check('Tab reaches the 3D canvas', seen.includes('vcv'), `tab order: ${seen.join(' ')}`);
await c.evalJs(`document.getElementById('vcv').focus()`);
const v0 = JSON.parse(await c.evalJs(`JSON.stringify(${H}.v3.cam)`));
await key('ArrowLeft', 37);
await key('ArrowLeft', 37);
await key('ArrowUp', 38);
await key('+', 187, '+');
await sleep(300);
const v1 = JSON.parse(await c.evalJs(`JSON.stringify(${H}.v3.cam)`));
c.check('keys on the focused canvas turn the view', v1.yaw !== v0.yaw || v1.pitch !== v0.pitch, `view before ${JSON.stringify(v0)} after ${JSON.stringify(v1)}`);
// round 3: the one view has no zoom - + swims in (the eye comes nearer)
c.check('a key on the focused canvas swims the view in', v1.dist < v0.dist, `distance ${v0.dist} -> ${v1.dist}`);
c.finish();
