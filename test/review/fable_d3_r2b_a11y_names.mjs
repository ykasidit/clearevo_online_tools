// ClearEvo.com DICOM Viewer - review round 2 (reviewer B) of the 3D panel: controls without a name, a box nobody announces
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
// WHAT IS WRONG (the accessibility tree Chrome gives a screen reader, read over CDP):
//   - the two select boxes of the 3D panel (#vSrc "This series / All series", #vLook "Skin / Bone / X-ray") have
//     no accessible name: no label, no aria-label, no title. TalkBack says "combo box, This series" at best.
//   - the 3D picture (#vcv) is a canvas without a name or a role: a screen reader meets an anonymous canvas.
//   - on a phone (and in every short "tight" panel) the level slider's only label (#vLevelName) is display:none,
//     so the slider is named by its value alone ("-300 HU"): neither a sighted nor a blind user is told that it
//     sets the surface level.
//   - the progress box (#vProg "Building 3D: d of n", "Reading slice positions") and the message box (#vMsg: the
//     remote question, "3D stopped", "not a stack", "3D view failed") are plain divs: no role=status / aria-live,
//     so the question a streamed CD waits on is never spoken.
// WHO IT HURTS: a patient or doctor using a screen reader (TalkBack on Android Chrome is the phone case), and on
// the phone every user for the unlabeled slider.
// EXPECTED: each control of the panel has a name in the page's language; the canvas says what it is; the
// progress / message boxes are live regions (role=status or aria-live=polite).
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
await c.send('Accessibility.enable');
const ax = async (id) => {
  const { result } = await c.send('Runtime.evaluate', { expression: `document.getElementById('${id}')` });
  const r = await c.send('Accessibility.getPartialAXTree', { objectId: result.objectId, fetchRelatives: false });
  return { role: r.nodes[0].role?.value, name: r.nodes[0].name?.value || '' };
};
await c.load(1440, 900, false);
await c.drop(DATA, vol);
await c.until(`${H}.series().length === 3`);
await c.until(built);
// (round 3: the default look is See-through since the owner's one-view decision; this test picks the look it is about)
await c.evalJs(`(() => { const s = document.getElementById('vLook'); s.value = String(${H}.v3.looks.findIndex((l) => l.key === 'skin')); s.dispatchEvent(new Event('change')); return 1; })()`);
await sleep(300);
const cut = await ax('vCut'), src = await ax('vSrc'), look = await ax('vLook'), cv = await ax('vcv'), lvl = await ax('vLevel');
c.check('setup: the Cut at slice toggle has a name (the tree is readable)', cut.name === 'Cut at slice', JSON.stringify(cut));
c.check('setup: on desktop the level slider is named by its label', /Surface level/.test(lvl.name), JSON.stringify(lvl));
c.check('the This / All series select has an accessible name', src.name.trim().length > 0, JSON.stringify(src));
c.check('the look select (Skin / Bone / X-ray) has an accessible name', look.name.trim().length > 0, JSON.stringify(look));
c.check('the 3D canvas has an accessible name', cv.name.trim().length > 0, JSON.stringify(cv));
const live = await c.evalJs(`JSON.stringify(['vProg', 'vMsg'].map((id) => { const e = document.getElementById(id); return [id, e.getAttribute('role'), e.getAttribute('aria-live')]; }))`);
c.check('the progress and message boxes are live regions', JSON.parse(live).every((x) => x[1] === 'status' || x[1] === 'alert' || x[2] === 'polite' || x[2] === 'assertive'), live);
// the phone: 390 x 780, the panel under the slice view
await c.load(390, 780, true);
await c.drop(DATA, vol);
await c.until(`${H}.series().length === 3`);
await c.until(built);
await sleep(500);
const lvlPhone = await ax('vLevel');
c.check('on a phone the level slider still says what it sets', /level|surface|bright|layer/i.test(lvlPhone.name), `its name is ${JSON.stringify(lvlPhone.name)}`);
c.finish();
