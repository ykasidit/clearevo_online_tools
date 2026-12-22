// ClearEvo.com DICOM Viewer - review round 24 (reviewer F): big text on a PC takes the words off every tool - "Open file", which the start page tells the person to press, is nowhere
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
// Runner: test/review/fable_d3_r24_run.sh (own Chrome with WebGL on CDP 9680, own page server on 8680).
//
// WHAT IS WRONG: the compact page of round 23 (body.lowpage: the window under 520 px high after A+) hides the word
// under every toolbar button, whatever the width. It was made for phones, which never had the words; but a PC window
// gets there with nothing but A+: 1366 x 768 laptop (about 650 px of page) from 130 %, 1440 x 900 from 160 %. The
// toolbar is then twelve bare icons in a row with a third or more of its width empty. The start page still says:
// Download a demo below, then press "Open file" and pick the zip - and no button says "Open file" any more. That button (#bZip) has no tooltip either (no title, no aria-label), so not even a
// mouse held over it gives its name; the others have only the tooltip.
//  - looked at: 1366 x 650 at 150 % (start page and a scan open). At 100 % - and at 150 % before round 23 (e847278) -
//    each tool has its word: Open file, Open folder, 3D, Brightness, Browse, Zoom, Measure, Play, Reset, Share place...
// WHO IT HURTS: the person who presses A+ because they cannot read small text - on a first visit, with their own CD -
// is the one who needs the words most, and is the one who loses them.
// EXPECTED: where the window is wide enough for the words beside or under the icons (a PC, a tablet: the 700 px rule
// the page already has), big text keeps them; at the least the button the page names can be found by that name.
// WHERE: public/dicom/index.html `body.lowpage .tbtn .lbl{display:none}`; app.js v3Layout() (low = innerHeight / zoom
// < 520, no look at the width); index.html #bZip (no title).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, settle, evalJs, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

// the tools on screen and whether their word shows: [[id, word, shown, tooltip]]
const tools = () => evalJs(`[...document.querySelectorAll('.tbtn')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const l = b.querySelector('.lbl'), r = l && l.getBoundingClientRect();
  return [b.id, l ? l.textContent : '', !!r && r.width > 0 && r.height > 0, b.title || b.getAttribute('aria-label') || '']; })`);
const named = (t) => t.filter((x) => x[1]).every((x) => x[2]);
const hint = () => evalJs(`document.getElementById('emptyTxt').textContent`);
await person({ w: 1366, h: 650, mobile: false });
let t = await tools();
check('premise: in a 1366 x 650 PC window every tool has its word under it', t.length >= 8 && named(t), t.filter((x) => !x[2]).map((x) => x[0]).join(' '));
check('premise: the start page tells the person to press "Open file", and that is the word on #bZip', /"Open file"/.test(await hint()) && t.some((x) => x[0] === 'bZip' && x[1] === 'Open file' && x[2]));
for (const zoom of [130, 150]) {
  await person({ w: 1366, h: 650, mobile: false, zoom }); await settle();
  await shot(`tool_names_start_${zoom}`);
  t = await tools();
  const zip = t.find((x) => x[0] === 'bZip');
  check(`A+ ${zoom} %: the start page says press "Open file" - a button on screen has that name (its word, or a tooltip)`, !/"Open file"/.test(await hint()) || (!!zip && (zip[2] || /open/i.test(zip[3]))), `#bZip: word shown ${zip && zip[2]}, tooltip "${zip ? zip[3] : ''}"`);
  check(`setup, A+ ${zoom} %: the scan opens`, await openScan()); await settle();
  await shot(`tool_names_open_${zoom}`);
  t = await tools();
  const room = await evalJs(`(() => { const b = [...document.querySelectorAll('.tbtn')].filter((x) => x.getBoundingClientRect().width > 0), r = b[b.length - 1].getBoundingClientRect(); return Math.round(innerWidth - r.right); })()`);
  check(`A+ ${zoom} %: in a window ${Math.round(1366 / (zoom / 100))} CSS px wide the tools keep their words`, named(t), `${t.filter((x) => x[1] && !x[2]).length} of ${t.length} tools are bare icons (${t.filter((x) => x[1] && !x[2]).map((x) => x[1]).join(', ')}); ${room} px of the window are free right of the last tool`);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
