// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): title_truth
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
// WHAT IS WRONG: the Fly button's own words (title, EN and TH) say where the flight starts: "Start just above the head
// and fly straight down through it" / "เริ่มจากเหนือศีรษะเล็กน้อย". The flight starts just above the top of the SCAN
// (cam_top: the box's highest point + 0.15 radius). That is above the head only when the scan holds the top of the
// head. Most do not: every series of the owner's own CD is a temporal-bone scan about 13 cm tall
// whose top slice cuts through the brain, so his flight starts inside his head at the level the scan begins,
// not "from the top of my skull" - and the page tells him otherwise. A neck, chest or knee scan gets the same words.
// Public text is to be true for what the page does (CLAUDE.md section 6).
// EXPECTED: the words name what happens (the top of the scan), or say "above the head" only when the scan's top slice
// is outside the body.
// WHERE: public/dicom/i18n.js v3FlyTitle (en, th); rust/dicom3d/src/lib.rs cam_top.
// Data: ten slices from the middle of gen_dicom.py's ball (vol_ax_10..19, z -20..-2): the scan's top slice is a full
// disc of tissue.
import { H, built, load, drop, dataFiles, until, sleep, click, evalJs, check, done } from './fable_d3_r11_lib.mjs';

await load('this');
await drop(dataFiles('vol_ax_1'));
const ok = await until(`!!${H}.cur && ${H}.series().length === 1`) && await until(built, 60000);
await sleep(400);
// the share of the scan's top layer that is tissue (at or above the see-through look's skin level)
const top = await evalJs(`(() => { const v3 = ${H}.v3, { nx, ny, nz } = v3.grid.dims, up = v3.grid.m[10] > 0, k = up ? nz - 1 : 0, lv = v3.glass.levels[0] * 255;
  let n = 0; for (let i = 0; i < nx * ny; i++) if (v3.buf.vol[k * nx * ny + i] >= lv) n++; return n / (nx * ny); })()`);
await evalJs(`(${H}.v3.flyTest = 0.05, 1)`);
await click('vFly');
await sleep(300);
const s = await evalJs(`(() => { const v3 = ${H}.v3, m = v3.grid.m; let hi = -Infinity; for (let c = 0; c < 8; c++) hi = Math.max(hi, m[2] * (c & 1) + m[6] * ((c >> 1) & 1) + m[10] * ((c >> 2) & 1) + m[14]);
  return { title: document.getElementById('vFly').title, eyeAboveScanTop: v3.cam.pos[2] - hi, fly: !!v3.fly }; })()`);
check('premise: the scan ends inside the body (its top slice is tissue) and the flight starts just above that slice', ok && top > 0.15 && s.fly && s.eyeAboveScanTop > 0 && s.eyeAboveScanTop < 30,
  `tissue in the top slice ${(top * 100).toFixed(0)} %, the eye ${s.eyeAboveScanTop.toFixed(1)} mm above the scan's top`);
check('the button does not say the flight starts above the head when it starts inside the body', !/above the head/i.test(s.title), `title: "${s.title}"`);
await evalJs(`(${H}.v3.fly && document.getElementById('vFly').click(), ${H}.v3.flyTest = 0, 1)`);
done();
