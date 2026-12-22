// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): the share dialog leaves the keyboard to the page behind it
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
// WHAT IS WRONG: the dialogs say aria-modal="true", but the keyboard is not kept in them: with the focus on Copy the arrow
// keys step the slice view behind the dialog, Tab walks out of it to the toolbar, and after Escape the focus is on the
// page's body, not on the button that opened it.
// WHO IT HURTS: keyboard and screen reader users: after closing they start again at the top of the page, and an arrow key
// in the dialog moves the scan off the image being shared.
// EXPECTED: the image on view stays while the dialog is open, and the focus is back on Share when it closes.
// WHERE: public/dicom/app.js placeShare / placeAsk / placeClose, the window keydown handler.
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, person, openVol, send, evalJs, sleep, until, check, done } from './opus_d3_r22_lib.mjs';

const key = async (k, vk, text) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: vk, text });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk });
  await sleep(250);
};
const focus = () => evalJs(`document.activeElement.id || document.activeElement.tagName`);
await person(DESK);
await openVol('VOL axial');
await until(`!document.getElementById('slice').disabled`);
await evalJs(`(document.getElementById('vShare').focus(), 1)`);
await key('Enter', 13, '\r');
await until(`document.getElementById('shareDlg').style.display === 'flex'`, 5000);
check('setup: Share with the keyboard opens the dialog, the focus in it', await focus() === 'plCopy');
const i0 = await evalJs(`${H}.idx`);
await key('ArrowDown', 40);
const i1 = await evalJs(`${H}.idx`);
check('an arrow key in the dialog leaves the image behind it as it is', i1 === i0, `image ${i0 + 1} -> ${i1 + 1}`);
await key('Escape', 27);
check('closed with Escape: the focus is back on Share', await focus() === 'vShare', `focus on ${await focus()}`);
done();
