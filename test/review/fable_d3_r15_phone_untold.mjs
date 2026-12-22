// ClearEvo.com DICOM Viewer - review round 15 (reviewer F): on a phone nothing says "press and hold on the slice view"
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
// Runner: test/review/fable_d3_r15_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// WHAT IS WRONG: the long press on the slice view (a2b8d55) is the one exact way to aim the 3D: at a pixel of a slice,
// where the centre mark can only take the first thing the picture shows. The only place that tells of it is the last
// clause of the usage hint #vHint. A phone's panel is "tight" (under 330 px high: every phone upright, and sideways),
// and `#vol3d.tight #vHint{display:none}`: on a phone the hint is never shown. The buttons' titles do not name the
// gesture (and a phone shows no titles); the toasts of Detail here ("turn or move it there first") name the drag
// only. A long press on a picture is not a gesture a person tries by himself - and it works on the phone (premise).
// WHO IT HURTS: the owner's goal says "on a phone and on a PC": on the phone's 200 px panel, turning by finger until
// the mark sits on the petrous bone is the hard way; the easy way (find the canal on a slice, press on it) is there
// and untold. Patients on phones are most of a free viewer's visitors.
// EXPECTED: some words a phone shows say it: e.g. a short hint line of its own in the tight panel, or the gesture
// named in the Detail here / Fly down toasts, or in the slice view's own gesture demo while the 3D is on.
// WHERE: public/dicom/index.html `#vol3d.tight #vHint{display:none}`; public/dicom/i18n.js v3Hint (the only text that
// names the gesture before it is used; v3Aimed comes after).
import { H, built, until, sleep, click, openPhantom, load, drop, dataFiles, settle, evalJs, send, check, done } from './fable_d3_r11_lib.mjs';
import { aimed } from './fable_d3_r15_lib.mjs';

// every text on screen now (an element's own text, laid out and not hidden) that names the gesture, EN or TH
const told = () => evalJs(`[...document.querySelectorAll('body *')].filter((el) => {
  const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ');
  if (!/press and hold|กดค้าง/i.test(own)) return false;
  const st = getComputedStyle(el), r = el.getBoundingClientRect();
  return el.getClientRects().length > 0 && st.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).map((el) => el.id || el.tagName)`);
let ok = await openPhantom('VOL axial');
await settle();
const pc = await told();
check('premise: on a PC (1440x900) the hint on the 3D names the long press on the slice view', ok && pc.includes('vHint'), JSON.stringify(pc));
for (const [w, h] of [[390, 844], [360, 740]]) {
  // a fresh page on the phone, the scan opened there: all it says by itself, then what the two buttons the gesture
  // serves say
  await load('this');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await drop(dataFiles('vol_'));
  await sleep(600);
  ok = await until(`${H}.series().length === 3 && !!${H}.cur && ${built}`, 90000);
  await sleep(400);
  const seen = new Set();
  const look = async (ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) for (const id of await told()) seen.add(id); };
  await look(4500);   // past the slice view's own gesture demo (3.2 s)
  const tight = await evalJs(`document.getElementById('vol3d').classList.contains('tight')`);
  // the 3D layer off, the mark on nothing: the toasts that say how to aim
  await evalJs(`(document.getElementById('v3On').click(), 1)`);
  await click('vDetail'); await look(600);
  await evalJs(`(document.getElementById('v3On').click(), 1)`);
  await evalJs(`(${H}.face(0, 1.5), 1)`);
  await evalJs(`(() => { const v = ${H}.v3; v.cam = { ...v.cam, target: [v.cam.target[0] + 5 * v.grid.radius, v.cam.target[1], v.cam.target[2]] }; return 1; })()`);
  await click('vDetail'); await look(600);
  await evalJs(`(${H}.v3.flyTest = 0.0005, 1)`);
  await click('vFly'); await look(600);
  await evalJs(`(${H}.v3.flyTest = 0, 1)`);
  await click('vReset');
  // the gesture itself works on the phone: a finger held on the slice view
  const [x, y] = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width * 0.55, r.top + r.height * 0.5]; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await sleep(800);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(300);
  check(`premise: ${w}x${h} phone: the 3D builds in a tight panel, and a finger held on the slice view aims it`, ok && tight && !!(await aimed()));
  check(`${w}x${h} phone: before the gesture is used, some text on screen names it (opened, Detail here with nothing to aim at, Fly down)`, seen.size > 0, `shown: ${JSON.stringify([...seen])}`);
}
await send('Emulation.setTouchEmulationEnabled', { enabled: false });
done();
