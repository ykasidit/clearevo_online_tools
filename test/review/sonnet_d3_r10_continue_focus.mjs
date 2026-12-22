// ClearEvo.com DICOM Viewer - review round 10 (reviewer S): continue_focus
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
//
// WHAT IS WRONG: round 3 moved the keyboard from Cancel to Continue when Cancel hides itself (the $('vCancel').onclick
// "had" rule). The way back is not covered: Continue (#vGo) is pressed with Enter, its handler hides #vMsg (the focused
// button disappears) and shows #vProg with Cancel, and the focus is not moved: document.activeElement falls to <body>.
// A keyboard or switch user who pressed Continue must tab through the whole toolbar again to reach Cancel of the build
// they just resumed (and a screen reader loses its place). Same for the remote question's "Build" button (same #vGo).
// EXPECTED: after Enter on Continue the focus is still inside the 3D panel (on Cancel).
// WHERE: public/dicom/app.js $('vGo').onclick (no focus move, unlike $('vCancel').onclick).
// Data: the vol_* phantoms (test/browser/gen_dicom.py).
import { session } from './sonnet_d3_r6_lib.mjs';

const c = await session(1440, 900, false, { delay: 300, wait: 'building' });
const enter = async () => {
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
};
await c.evalJs(`document.getElementById('vCancel').focus()`);
await enter();
await c.until(`!document.getElementById('vMsg').hidden`, 5000);
await c.redraw(); await c.redraw();
const onGo = await c.evalJs(`document.activeElement.id`);
await enter();   // Continue
await c.until(`document.getElementById('vMsg').hidden && !document.getElementById('vProg').hidden`, 5000);
await c.redraw(); await c.redraw();
const after = await c.evalJs(`(() => { const a = document.activeElement; return { id: a.id || a.tagName, inPanel: !!a.closest('#vol3d') }; })()`);
c.check('premise: Cancel by keyboard put the focus on Continue', onGo === 'vGo', onGo);
c.check('after Continue the focus is still inside the 3D panel (on Cancel)', after.inPanel, JSON.stringify(after));
c.finish();
