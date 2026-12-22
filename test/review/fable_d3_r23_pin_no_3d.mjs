// ClearEvo.com DICOM Viewer - review round 23 (reviewer F): the "Share place" pin opens the paste box, without a word, whenever there is no 3D to share from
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
// Runner: test/review/fable_d3_r23_run.sh (own Chrome with WebGL on CDP 9650, own page server on 8650).
//
// WHAT IS WRONG: the toolbar's pin is named "Share place" (its label on a tablet / PC, its only name for a screen
// reader besides the title) and it is the only share button a small phone has (the 3D strip's "Share this place" is
// hidden there). It shares only while a finished 3D of the series on view is on screen; in every other state it opens
// "Paste the link to a shared place" - the receiver's box - and says nothing about sharing: with the 3D switched off
// (the person who only wants the slices; also the state the 3D button's second press leaves a phone in), before the
// first slices of a build are in, with a series that is not part of the 3D, where the browser has no WebGL 2. The sender looks
// at a slice, taps "Share place" and gets a box asking for a link they do not have; nothing tells them that a place
// is shared from the 3D and that the 3D button brings it. (The strip's own button did say why: "the 3D is not built
// yet" / "the series on view is not part of the 3D".)
//  - looked at, 360 x 640 and 1440 x 900: scan open, 3D off, pin -> the paste box alone; no toast, no other text.
// WHO IT HURTS: the owner who keeps the 3D off (round 19: the 2D viewer never needs the engine) and wants to show a
// relative a slice; anyone on a phone or tablet whose browser gives no 3D.
// EXPECTED: with a scan open and no 3D to share from, the pin shares anyway, or says why it cannot and what to do
// (switch the 3D on / wait for it), beside or instead of the paste box.
// WHERE: public/dicom/app.js $('bPlace').onclick (the else branch is placeAsk() for every reason alike).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, drop, dataFiles, click, settle, until, evalJs, txt, shot, H, check, done, errors } from './fable_d3_r22_lib.mjs';

const said = () => evalJs(`(() => { const t = document.getElementById('toast'), g = document.getElementById('gotoDlg');
  return (getComputedStyle(t).display !== 'none' ? t.textContent : '') + ' ' + (g.open ? g.innerText : ''); })()`);
for (const [w, h, mobile] of [[360, 640, true], [1440, 900, false]]) {
  await person({ w, h, mobile, keep: { ce_3d: '0' } });
  await drop(dataFiles('vol_'));
  check(`setup (${w} x ${h}): the scan opens on its slices, the 3D switched off`, await until(`${H}.series().length === 3 && !!${H}.frame`) && !(await evalJs(`${H}.v3.on`)));
  await settle();
  check('premise: the pin is the button named "Share place"', (await evalJs(`document.querySelector('#bPlace .lbl').textContent`)) === 'Share place');
  await click('bPlace'); await settle(); await shot(`pin_no_3d_${w}`);
  const shareUp = await evalJs(`document.getElementById('shareDlg').open`), words = await said();
  check('premise: it opened the box that asks for a link', /paste/i.test(await txt('gtLbl')) && await evalJs(`document.getElementById('gotoDlg').open`));
  check(`${w} x ${h}: with a scan open and the 3D off, "Share place" shares, or says that sharing needs the 3D`, shareUp || /3D/i.test(words), `on screen: "${words.trim().replace(/\s+/g, ' ')}"`);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
