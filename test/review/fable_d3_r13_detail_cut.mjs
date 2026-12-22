// ClearEvo.com DICOM Viewer - review round 13 (reviewer F): detail_cut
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
// WHAT IS WRONG: "Detail here" builds a box around what the centre of the picture shows and puts the eye back at the
// default place outside it. "Cut at slice" (on by default in the Bone, Skin and Surface looks) takes away the part of
// the 3D on the eye's side of the current slice. A detail box is small (28 to 57 mm on the owner's scans): the current
// slice often does not pass through it at all, and when the slice lies beyond the box as seen from that default eye,
// the cut takes away the WHOLE box. The picture is empty: "Detail here" is pressed, the info line says "detail: a 64 mm
// box around the chosen point", and nothing is drawn. Nothing on the panel says why (the Cut button looks as it always
// does). The slice itself is not drawn either: it lies outside the box.
// The way there is the owner's own: Bone look, Fly down (the slice and the cut step aside), pause over the bone to look
// at, Detail here - the flight ends with the new volume and the cut comes back. Also without a flight: Detail here in
// See-through (which has no cut), then the Bone look.
// On the owner's own CT (S7 "IAC Lt cor obl 0.6mm", desktop budget: box of slices 151 to 342, 0.22 mm voxels), Bone
// look, Cut on: the picture is 12 to 14 % bone with the 2D view on slice 120 or 246, and 0 % on slice 400 or 480.
// WHO IT HURTS: the owner on the way to his superior canal, a doctor who looks at one slice and wants the bone around
// another place in detail: the feature made for the sharpest look gives an empty panel.
// EXPECTED: a detail box that the current slice does not pass through is drawn (the cut has nothing to show inside
// it), at least half of what the same eye sees with the cut off.
// WHERE: public/dicom/app.js v3CutOn / v3Plane (the cut applies whatever the plane's place to the grid) and
// $('vDetail').onclick -> v3Run (camDefault for the new grid).
// Data: fable_d3_r13_gen.py (a water rod 160 mm long with a bone ball near its top; synthetic).
import { H, built, load, drop, dataFiles, until, sleep, click, setLook, flyTo, settle, picture, drawnShare, evalJs, check, done } from './fable_d3_r11_lib.mjs';

await load('this');
await drop(dataFiles('r13_tall_'));
let ok = await until(`${H}.series().length === 1`) && await until(built, 120000);
await sleep(400);
await setLook('bone');
await settle();
const s0 = await evalJs(`({ idx: ${H}.idx, cut: ${H}.v3.cut, n: ${H}.v3.plan.length })`);
check('setup: the tall series builds; Bone look, Cut at slice on (the default), the middle slice on view', ok && s0.cut && Math.abs(s0.idx - 80) <= 1, JSON.stringify(s0));
// fly down to just above the upper bone ball (its top is at z 136), pause, and ask for the detail there
const flying = await flyTo(150);
await click('vFly');
await settle();
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await click('vDetail');
ok = await until(`!!${H}.v3.detail && ${built}`, 60000);
await settle();
const d = await evalJs(`(() => { const v3 = ${H}.v3, m = v3.grid.m; return { center: v3.detail.center.map((x) => Math.round(x)), half: v3.detail.half, zLo: m[14], zHi: m[14] + m[10], idx: ${H}.idx, cut: v3.cut,
  look: v3.looks[v3.look].key, pressed: document.getElementById('vDetail').getAttribute('aria-pressed'), info: document.getElementById('vInfo').textContent.split('\\n').pop() }; })()`);
check('setup: paused above the ball, Detail here builds a box around the ball that the slice on view (z 80) does not reach',
  flying && ok && d.pressed === 'true' && d.zLo < 124 && d.zHi > 136 && d.zLo > 81, JSON.stringify(d));
const withCut = drawnShare(await picture());
await click('vCut');
await settle();
const noCut = drawnShare(await picture());
check('the detail box is drawn with the defaults (Bone look, Cut at slice on): at least half of what the eye sees with the cut off',
  noCut > 0.01 && withCut >= 0.5 * noCut, `drawn share of the picture: ${(withCut * 100).toFixed(1)} % with the cut on, ${(noCut * 100).toFixed(1)} % with it off; the panel says "${d.info}"`);
done();
