// ClearEvo.com DICOM Viewer - review round 16 (reviewer Opus): Fly down with the 3D layer off says "Nothing to save yet"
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
// WHAT IS WRONG. Round 15 (7b79646) made the long press a way that works with the 3D layer off: press and hold a point on
// the slice view, then Detail here builds its box there (it no longer asks to tick 3D first), and the toast says "Detail
// here and Fly down go there". Fly down from that same state refuses with T.v3NothingYet, Save 3D image's text:
// "Nothing to save yet: the 3D view has no picture." (TH: "ยังไม่มีอะไรให้บันทึก: ภาพ 3 มิติยังไม่มีภาพ"). Nobody asked
// to save, and the 3D view has a picture: the slice layer is drawn in it. The refusal (a flight sets the slice aside,
// so with the 3D layer off there would be nothing to fly through) is right; what it says is not, and it does not
// name the way on (tick 3D), which the Detail here refusal next to it does.
// WHO IT HURTS. The owner following the toast's own words after a long press on the canal with 3D unticked (to see the
// slice alone): Fly down answers about saving, and he cannot tell what to do.
// EXPECTED. Fly down's refusal with the 3D layer off says why in Fly down's terms (tick 3D first), EN and TH; it never
// speaks of saving.
// WHERE. public/dicom/app.js $('vFly').onclick: `if (... || !(v3.op3 > 0)) { toast(T.v3NothingYet); return; }`;
// public/dicom/i18n.js (a Fly down text, like v3DetailNeeds3d).
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, built, load, drop, dataFiles, until, evalJs, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

for (const lang of ['en', 'th']) {
  await load('this');
  await evalJs(`(() => { const s = document.getElementById('lang'); s.value = ${JSON.stringify(lang)}; s.dispatchEvent(new Event('change')); return 1; })()`);
  await drop(dataFiles('vol_ax_'));
  let ok = await until(`${H}.series().length === 1`) && await until(built, 60000);
  await sleep(400);
  // the 3D layer unticked: the slice alone in the 3D view
  await evalJs(`(() => { const b = document.getElementById('v3On'); b.checked = false; b.dispatchEvent(new Event('change')); return 1; })()`);
  await sleep(300);
  const layers = await evalJs(`[${H}.v3.op3, ${H}.v3.opS]`);
  const [x, y] = await imgAt(32, 32);
  await hold(x, y);
  const P = await aimed();
  const aimSaid = await evalJs(`document.getElementById('toast').textContent`);
  ok = ok && layers[0] === 0 && layers[1] > 0 && !!P;
  check(`${lang}: setup: 3D layer off, slice layer on, a long press aims ("${aimSaid}")`, ok, JSON.stringify({ layers, P }));
  await evalJs(`(document.getElementById('toast').textContent = '', 1)`);
  await evalJs(`(document.getElementById('vFly').click(), 1)`);
  await sleep(200);
  const said = await evalJs(`document.getElementById('toast').textContent`);
  const flying = await evalJs(`!!${H}.v3.fly`);
  check(`${lang}: Fly down refused with the 3D layer off says why in its own terms, not about saving`,
    !flying && !!said && !/save|บันทึก/i.test(said) && !/has no picture|ยังไม่มีภาพ/.test(said), `flying ${flying}, toast "${said}"`);
}
done();
