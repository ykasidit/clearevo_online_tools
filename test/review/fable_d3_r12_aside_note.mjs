// ClearEvo.com DICOM Viewer - review round 12 (reviewer F): aside_note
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
// WHAT IS WRONG: round 11 takes the slice layer out of the picture for a flight, "dimmed, with a note". The note
// ("Set aside while flying ...") is only a title attribute on the <div> around the Slice checkbox and its slider:
//  - a phone has no hover, so a title is never shown: the person taps Fly down, the slice they had in the 3D is gone
//    and no word on the screen says why or that it comes back (the viewer is made for a patient's phone);
//  - a screen reader does not read the title of a plain <div>: the checkbox is announced "Slice, checked" and the
//    slider "100 %" while the slice is not drawn - the controls say the opposite of the picture, with nothing else.
// The controls also stay live: ticking, unticking or sliding them during a flight changes nothing that can be seen.
// EXPECTED: while a flight has set the slice layer aside, (1) the panel says so in words on the screen, and (2) the
// Slice checkbox or its slider tells assistive technology (a description, or disabled / aria-disabled).
// WHERE: public/dicom/app.js v3FlyButton (el.title = T.v3FlyAside on .vop and #vCut only); index.html #vCtl .aside.
// Data: gen_dicom.py's phantom. The flight is slowed to a crawl with the test hook v3.flyTest.
import { H, openPhantom, click, send, sleep, evalJs, check, done } from './fable_d3_r11_lib.mjs';

// the Slice checkbox and its slider as assistive technology gets them
async function axSlice() {
  const out = [];
  for (const id of ['vSlOn', 'vOpS']) {
    const { result } = await send('Runtime.evaluate', { expression: `document.getElementById('${id}')` });
    const { nodes } = await send('Accessibility.getPartialAXTree', { objectId: result.objectId, fetchRelatives: false });
    const n = nodes.find((x) => !x.ignored) || {};
    const prop = (k) => ((n.properties || []).find((p) => p.name === k) || { value: {} }).value.value;
    out.push({ id, role: n.role && n.role.value, name: n.name && n.name.value, description: (n.description && n.description.value) || '', disabled: prop('disabled') === true });
  }
  return out;
}
// the words a person can read in the panel now (the orientation letters, "inside the scan" and the first-use hint
// change with the flight for other reasons and are left out)
const words = () => evalJs(`(() => { const skip = new Set(['vAxes', 'vWhere', 'vHint']), out = [];
  const walk = (el) => { if (skip.has(el.id) || el.hidden || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden') return;
    for (const n of el.childNodes) { if (n.nodeType === 3) { const t = n.textContent.replace(/\\s+/g, ' ').trim(); if (t) out.push(t); } else if (n.nodeType === 1 && n.tagName !== 'OPTION') walk(n); } };
  walk(document.getElementById('vol3d')); return out.join(' | '); })()`);

if (await openPhantom('VOL sagittal')) {
  await send('Accessibility.enable');
  const before = await words();
  await evalJs(`(${H}.v3.flyTest = 0.0005, 1)`);
  await click('vFly');
  await sleep(500);
  const st = await evalJs(`({ fly: !!${H}.v3.fly, opS: ${H}.v3.opS, aside: document.getElementById('vSlOn').closest('.vop').classList.contains('aside') })`);
  check('premise: a flight runs, the Slice layer (100 %) is set aside and its controls are dimmed', st.fly && st.opS === 1 && st.aside, JSON.stringify(st));
  const during = await words();
  check('a phone (no hover): the panel says in words on the screen that the slice is set aside', during !== before,
    `the panel's text is the same before and during the flight: "${during.slice(0, 90)}..."`);
  const ax = await axSlice();
  check('a screen reader: the Slice checkbox or its slider says it is set aside (a description, or disabled)', ax.some((a) => a.description || a.disabled),
    ax.map((a) => `${a.role} "${a.name}" description "${a.description}" disabled ${a.disabled}`).join('; '));
  await evalJs(`(document.getElementById('vReset').click(), ${H}.v3.flyTest = 0, 1)`);
}
done();
