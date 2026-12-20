// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): after Cancel by keyboard the focus falls to the top of the page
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
// WHAT IS WRONG: Cancel is pressed with the keyboard (Enter on the focused button); v3's Cancel handler hides #vProg (hidden
// attribute) and shows #vMsg with the Continue button, and focus is not moved: the focused button disappeared, so
// document.activeElement becomes <body>. A keyboard or switch user must tab through the whole toolbar again to reach
// "Continue", and a screen reader reads the new message without a place to act. The same happens when the build ends under a
// focused Cancel.
// EXPECTED: focus lands on the Continue button (or stays inside the 3D panel) when Cancel hides itself.
// WHERE: app.js $('vCancel').onclick / v3SetProg(null) / v3SetMsg.
import { session } from './sonnet_d3_r3_lib.mjs';

const c = await session(1440, 900, false, { delay: 300, wait: 'building' });
await c.evalJs(`document.getElementById('vCancel').focus()`);
const before = await c.evalJs(`document.activeElement.id`);
await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await c.until(`!document.getElementById('vMsg').hidden`, 5000);
await c.redraw(); await c.redraw();   // the browser drops the focus of a hidden element at its next style pass
const after = await c.evalJs(`(() => { const a = document.activeElement; return { id: a.id || a.tagName, inPanel: !!a.closest('#vol3d') }; })()`);
c.check('premise: Cancel had the focus', before === 'vCancel', before);
c.check('after Cancel the focus is still inside the 3D panel (on Continue)', after.inPanel, JSON.stringify(after));
c.finish();
