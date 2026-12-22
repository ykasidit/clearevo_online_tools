// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): marking the link with the mouse closes the dialog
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
// WHAT IS WRONG: a click on the backdrop closes the dialogs. A drag that starts in the text and ends outside the dialog is
// such a click for the browser (a click goes to what press and release have in common: the dialog itself). Marking the
// link by hand, one overshoots the edge easily: the dialog is gone; in "Go to" the pasted or half typed text with it.
// (Not new in round 22: the <div>s did the same. It is the way the dialog itself points to where Copy is refused:
// "copy by hand".)
// WHO IT HURTS: desktop users who mark the text instead of pressing Copy.
// EXPECTED: only a press AND release on the backdrop closes a dialog.
// WHERE: public/dicom/app.js `for (const id of ['shareDlg', 'gotoDlg']) $(id).onclick`.
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { DESK, person, openVol, until, click, send, evalJs, sleep, check, done } from './opus_d3_r22_lib.mjs';

const open = (id) => evalJs(`document.getElementById('${id}').open`);
async function drag(from, to) {
  const ev = (type, k) => send('Input.dispatchMouseEvent', { type, x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k, button: 'left', buttons: 1, clickCount: 1 });
  await ev('mousePressed', 0);
  for (let k = 1; k <= 10; k++) await ev('mouseMoved', k / 10);
  await ev('mouseReleased', 1);
  await sleep(200);
}
await person(DESK);
await openVol('VOL axial');
for (const [button, dlg, text] of [['vShare', 'shareDlg', 'plTxt'], ['vGoto', 'gotoDlg', 'gtTxt']]) {
  await click(button);
  await until(`document.getElementById('${dlg}').open`, 8000);
  await evalJs(`(document.getElementById('gtTxt').value = 'half of a link', 1)`);
  const [l, y, r] = await evalJs(`(() => { const b = document.getElementById('${text}').getBoundingClientRect(); return [b.left, b.top + 20, b.right]; })()`);
  await drag([(l + r) / 2, y], [l - 90, y + 20]);
  check(`${dlg}: marking its text from the middle out past the edge leaves it open`, await open(dlg));
  if (!(await open(dlg))) await click(button);
  await until(`document.getElementById('${dlg}').open`, 8000);
  await drag([l - 90, y], [l - 90, y]);
  check(`setup: ...and a click beside it closes it`, !(await open(dlg)));
}
done();
