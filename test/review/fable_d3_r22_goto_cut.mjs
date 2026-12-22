// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): "Go to a shared place" is cut off the start page of a phone, and gone with the 3D switched off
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
// Runner: test/review/fable_d3_r22_run.sh (own Chrome with WebGL on CDP 9620, own page server on 8620).
//
// WHAT IS WRONG: someone who has the MESSAGE (LINE shows it as text; the link in it may open another browser, or was
// copied without being tapped) and the viewer open has two places to paste it: "Go to a shared place" on the start
// page and "Go to..." in the 3D panel.
//  1. The start page's link is the last line of a block that is centred in the black area and clipped by it
//     (#empty in #viewport, overflow hidden, nothing scrolls). At 360 x 640 the area is 314 px high and the block
//     about 450: the link's line lies 47 px BELOW the area's lower edge - not on the screen, not reachable. The same
//     at 844 x 390 sideways. (The full-CD demo links beside it were cut before 1.10 too; this one is new.)
//  2. With the 3D switched off (the toolbar's 3D button, remembered) and a scan open there is no "Go to" at all: the
//     start page is gone and the panel that holds the button is hidden. The place still works when the link is opened
//     as an address (checked: it turns the 3D on and goes there) - only the way in by pasting is missing.
//  - looked at: 360 x 640 start page (EN, TH): the big demo button, then the slice row; no "Go to".
// WHO IT HURTS: the receiver on a small phone who opened the viewer first and wants to paste what they were sent; a
// receiver who once switched the 3D off.
// EXPECTED: a way to paste a shared place is on the screen whenever the viewer is: on the start page of any phone,
// and with a scan open whether the 3D is on or off.
// WHERE: public/dicom/index.html (#gotoBtn last in #empty; #vGoto only in #vol3d).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { evalJs, person, drop, dataFiles, until, sleep, box, shot, check, done, H, errors } from './fable_d3_r22_lib.mjs';

// the part of an element that the start area shows (px of its height)
const seen = async (id) => { const b = await box(id), v = await box('viewport'); return b && v ? Math.round(Math.min(b.b, v.b) - Math.max(b.y, v.y)) : 0; };
// since the fix the toolbar has it too (#bPlace: with nothing to share it asks for a link), and the start page scrolls
const tool = async () => { const b = await box('bPlace'); if (!b || b.y < 0 || b.r > await evalJs('innerWidth')) return false; await evalJs(`document.getElementById('bPlace').click()`); for (let i = 0; i < 40 && !(await evalJs(`!!document.querySelector('dialog[open]')`)); i++) await sleep(100);
  // with a scan open it is the share dialog, which has the way too
  await evalJs(`(document.getElementById('shareDlg').open && document.getElementById('plAsk').click(), 1)`); const ok = await evalJs(`document.getElementById('gotoDlg').open`); await evalJs(`document.getElementById('gotoDlg').close()`); return ok; };
await person({ w: 412, h: 915 });
check('premise: on a 412 x 915 phone the start page shows "Go to a shared place" whole', (await seen('gotoBtn')) >= (await box('gotoBtn')).h - 1);
for (const [w, h, lang] of [[360, 640, 'en'], [360, 640, 'th'], [844, 390, 'en']]) {
  await person({ w, h, lang });
  await shot(`goto_cut_${w}_${lang}`);
  const b = await box('gotoBtn'), s = await seen('gotoBtn');
  check(`${w} x ${h} ${lang}: the start page shows "Go to a shared place" whole`, s >= b.h - 1 || await tool(), `${Math.max(0, s)} of its ${Math.round(b.h)} px are inside the start area (it ends at ${Math.round((await box('viewport')).b)}, the link starts at ${Math.round(b.y)})`);
}
// the 3D switched off earlier, a scan open
await person({ w: 412, h: 915, keep: { ce_3d: '0' } });
await drop(dataFiles('vol_'));
check('setup: with the 3D switched off the scan opens on its slice view', await until(`${H}.series().length === 3 && !!${H}.frame && !${H}.v3.on`, 30000));
await sleep(1500);
check('with the 3D off and a scan open there is still a way to paste a shared place', !!(await box('vGoto')) || !!(await box('gotoBtn')) || await tool(), 'neither "Go to..." nor "Go to a shared place" takes any room on the screen');
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
