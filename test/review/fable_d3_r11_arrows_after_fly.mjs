// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): arrows_after_fly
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
// WHAT IS WRONG: the Fly down button says (its title, EN and TH) "The pad, arrows, drag and fingers steer while it flies".
// The arrow keys are handled on the picture (#vcv keydown) only. A click or Enter / Space on "Fly down" leaves the
// keyboard on that button, so on a desktop the natural sequence - click Fly down, steer with the arrows - does nothing:
// the eye flies straight on, ArrowLeft / ArrowUp / Shift+arrows / + / - are swallowed. To steer by keys the person
// must first click the picture (a click there is a tap: it jumps to another slice, and a double click resets the view
// and ends the flight) or Tab past Reset and Save. A keyboard-only user has to leave the button that stops the flight.
// EXPECTED: while a flight runs the arrows steer it wherever the keyboard is in the panel (on the Fly button too), as
// the button's own title says.
// WHERE: public/dicom/app.js $('vcv').addEventListener('keydown', ...) (the only place the arrows turn / move the eye);
// $('vFly').onclick keeps the focus on the button; the window keydown handler ignores keys from buttons and #vol3d.
import { H, openPhantom, mouseClick, key, send, sleep, evalJs, check, done } from './fable_d3_r11_lib.mjs';

if (await openPhantom('VOL axial')) {
  const state = `({ fly: !!${H}.v3.fly, focus: document.activeElement && document.activeElement.id, yaw: ${H}.v3.cam.yaw, pitch: ${H}.v3.cam.pitch, x: ${H}.v3.cam.pos[0], y: ${H}.v3.cam.pos[1], idx: ${H}.idx })`;
  await evalJs(`(${H}.v3.flyTest = 0.05, 1)`);   // a slow flight: it is still running at the end of the check
  await mouseClick('vFly');
  await sleep(300);
  const a = await evalJs(state);
  check('premise: a mouse click on Fly down starts the flight (the keyboard is then on that button)', a.fly && a.focus === 'vFly', JSON.stringify(a));
  await key('ArrowUp', 'ArrowUp', 38);
  await key('ArrowLeft', 'ArrowLeft', 37);
  await sleep(300);
  const b = await evalJs(state);
  check('the arrows steer the flight right after the click on Fly down', b.fly && (Math.abs(b.yaw - a.yaw) > 1e-6 || Math.abs(b.pitch - a.pitch) > 1e-6),
    `yaw ${a.yaw.toFixed(3)} -> ${b.yaw.toFixed(3)}, pitch ${a.pitch.toFixed(3)} -> ${b.pitch.toFixed(3)}, still flying ${b.fly}`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, modifiers: 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, modifiers: 8 });
  await sleep(300);
  const c = await evalJs(state);
  check('...and Shift+arrow moves it sideways', c.fly && Math.hypot(c.x - b.x, c.y - b.y) > 0.5, `moved ${Math.hypot(c.x - b.x, c.y - b.y).toFixed(2)} mm sideways`);
  await evalJs(`(${H}.v3.fly && document.getElementById('vFly').click(), ${H}.v3.flyTest = 0, 1)`);
}
done();
