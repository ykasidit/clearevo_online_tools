// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): "All series" never follows the series the person selects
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
// WHAT IS WRONG: v3Sync() keeps the volume key for good once it starts with "all:" - a series switch in
// "All series" never rebuilds, whatever series the volume was started from.
//   (1) Started on a series that is not a stack (a topogram, a clip): the panel says "This series is one picture
//       or a clip ... Pick another series." and keeps saying it after the person picks a real stack. No 3D at all.
//   (2) Started on scan A: selecting a series of ANOTHER scan on the CD (its own frame of reference, so it is not
//       in the merged set) leaves scan A's volume on screen, labelled as scan A, with the cyan slice plane / cut
//       computed from scan B's coordinates.
// WHO IT HURTS: the patient (1) follows the instruction on screen and nothing happens; the doctor (2) sees a 3D
// view of a different scan than the slice beside it, with a slice marker that means nothing in that volume.
// EXPECTED: in "All series" the volume always holds the selected series (rebuild when the selection is not in the
// merged set), and "not a stack" goes away once a stack is selected.
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const files = readdirSync(DATA).sort();
const vol = files.filter((f) => f.startsWith('vol_')), other = files.filter((f) => f.startsWith('r1b_other_'));
const setSrc = (v) => c.evalJs(`(() => { const s = document.getElementById('vSrc'); s.value = '${v}'; s.dispatchEvent(new Event('change')); return 1; })()`);
const state = () => c.evalJs(`(() => { const v = ${H}.v3; return { key: v.key, set: v.set, cur: ${H}.series().indexOf(${H}.cur), desc: ${H}.cur.desc,
  msg: document.getElementById('vMsg').hidden ? null : document.getElementById('vMsgTxt').textContent, info: document.getElementById('vInfo').textContent.split('\\n')[0], built: !!${built} }; })()`);

await c.load(1440, 900, false);
await c.drop(DATA, [...vol, ...other, 'us_clip.dcm']);
await c.until(`${H}.series().length === 5`);
await c.until(built);

// (1) All series chosen while a clip is selected, then a real stack is picked
await c.evalJs(`${H}.series().find((s) => s.modality === 'US').el.click()`);
await c.until(`!document.getElementById('vMsg').hidden`, 5000);
await setSrc('all');
await sleep(500);
await c.pickSeries('VOL axial');
await c.until(built, 8000);
const a = await state();
c.check('(1) All series: after picking a real stack the "one picture or a clip" message is gone', a.msg === null, JSON.stringify(a));
c.check('(1) All series: the picked stack is built', a.built && a.set.includes(a.cur), JSON.stringify(a));

// (2) All series built on scan A, then a series of another scan (other frame of reference) is picked
await setSrc('this');
await c.pickSeries('VOL axial');
await c.until(built);
await setSrc('all');
await c.until(built);
const before = await state();
await c.pickSeries('R1B other scan');
await c.until(`${H}.frame && ${H}.cur.desc === 'R1B other scan'`, 5000);
await c.until(built, 8000);
await c.redraw();
const b = await state();
c.check('(2) setup: All series joined the three series of scan A', before.set.length === 3, JSON.stringify(before));
c.check('(2) All series: the volume holds the selected series (not another scan)', b.set.includes(b.cur), JSON.stringify(b));
c.finish();
