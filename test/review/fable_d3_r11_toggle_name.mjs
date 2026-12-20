// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): toggle_name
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
// WHAT IS WRONG: the Fly button is a toggle (aria-pressed) whose NAME also flips: "Fly down", not pressed -> "Stop
// flying", pressed. A screen reader says "Stop flying, toggle button, pressed": pressed "Stop flying" reads as "the
// stopping is on", the opposite of what is happening (the eye is flying). The W3C's button pattern (ARIA Authoring
// Practices, Button, toggle) says a toggle's label does not change with its state; a button that changes its label
// carries no aria-pressed. The panel's other toggle (Cut at slice) keeps its name.
// EXPECTED: either the name stays ("Fly down", pressed while flying) or the name changes and there is no pressed
// state - not both.
// WHERE: public/dicom/app.js v3FlyButton (aria-pressed and textContent both follow v3.fly).
import { H, openPhantom, click, sleep, evalJs, check, done } from './fable_d3_r11_lib.mjs';

if (await openPhantom('VOL axial')) {
  const read = `(() => { const b = document.getElementById('vFly'); return { name: (b.getAttribute('aria-label') || b.textContent).trim(), pressed: b.getAttribute('aria-pressed') }; })()`;
  const a = await evalJs(read);
  await evalJs(`(${H}.v3.flyTest = 0.05, 1)`);
  await click('vFly');
  await sleep(300);
  const b = await evalJs(read);
  check('premise: the flight runs', await evalJs(`!!${H}.v3.fly`), JSON.stringify([a, b]));
  check('the toggle says one thing: its name and its pressed state do not both flip', !(a.name !== b.name && b.pressed === 'true'), `"${a.name}" pressed=${a.pressed} -> "${b.name}" pressed=${b.pressed}`);
  await evalJs(`(${H}.v3.fly && document.getElementById('vFly').click(), ${H}.v3.flyTest = 0, 1)`);
}
done();
