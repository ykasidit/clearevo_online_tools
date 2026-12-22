// ClearEvo.com DICOM Viewer - review round 13 (reviewer Opus): Detail here, tapped while "All series" shows its volume
// beside a series that is no stack, throws the volume away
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
// WHAT IS WRONG. "All series" keeps its volume on screen while the selected series is no stack (a topogram, a clip;
// v3Sync's keepAll in public/dicom/app.js), so the 3D panel shows the volume and its Detail here button. a5b39d7's
// Detail here keeps that volume's base key but rebuilds through v3Start(k, ...) with k = the SELECTED series: v3Run
// asks stackOf(k), gets null and stops at "This series is one picture or a clip ... Pick another series." The volume
// the person was looking at is freed. Tapping Detail here again (back to the whole) does not bring it back: the panel
// is no longer keeping an "All series" volume, so it builds the selected series again and says the same.
// WHO IT HURTS. Anyone in "All series" who glances at the topogram (or a clip) and taps Detail here on what the 3D
// shows: the 3D picture goes and the panel tells them to pick another series; the whole volume returns only after
// they pick a stack again (and wait for a full rebuild).
// EXPECTED. Detail here builds the box from the volume on screen (its own reference stack), or refuses with a word;
// the panel never loses its volume to "pick another series" while a volume was shown.
// Data: gen_dicom.py's vol_* phantoms (one scan, three series) and its US clip (synthetic).
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const files = readdirSync(DATA).sort();
const vol = files.filter((f) => f.startsWith('vol_'));
const setSrc = (v) => c.evalJs(`(() => { const s = document.getElementById('vSrc'); s.value = '${v}'; s.dispatchEvent(new Event('change')); return 1; })()`);
const state = () => c.evalJs(`(() => { const v = ${H}.v3, m = document.getElementById('vMsg'); return { key: v.key, set: v.set, desc: ${H}.cur.desc,
  detail: !!v.detail, grid: !!v.grid, msg: m.hidden ? null : document.getElementById('vMsgTxt').textContent, built: !!${built} }; })()`);

await c.load(1200, 800, false);
await c.drop(DATA, [...vol, 'us_clip.dcm']);
await c.until(`${H}.series().length === 4`);
await c.pickSeries('VOL axial');
await c.until(`!!${H}.cur && ${H}.cur.desc === 'VOL axial'`);
await setSrc('all');
await c.until(`${H}.v3.key && ${H}.v3.key.startsWith('all:') && ${built}`, 90000);
await sleep(300);
// the clip selected: "All series" keeps the volume on screen
await c.evalJs(`${H}.series().find((s) => s.modality === 'US').el.click()`);
await c.until(`${H}.cur.modality === 'US'`, 10000);
await sleep(800);
const kept = await state();
c.check('premise: "All series" keeps its volume while the clip is selected', kept.built && kept.msg === null && kept.key.startsWith('all:'), JSON.stringify(kept));
// Detail here on what the picture shows
await c.evalJs(`(document.getElementById('vDetail').click(), 1)`);
await sleep(300);
await c.until(`!${H}.v3.job`, 90000);
await sleep(500);
const d = await state();
c.check('Detail here keeps a volume on screen (no "pick another series")', d.msg === null && d.grid && d.built, JSON.stringify(d));
// back to the whole
if (d.detail) await c.evalJs(`(document.getElementById('vDetail').click(), 1)`);
await sleep(300);
await c.until(`!${H}.v3.job`, 90000);
await sleep(500);
const w = await state();
c.check('tapped again: the whole "All series" volume is back', w.msg === null && w.built && w.key.startsWith('all:') && !w.detail, JSON.stringify(w));
c.finish();
