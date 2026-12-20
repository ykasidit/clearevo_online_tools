// ClearEvo.com DICOM Viewer - review round 9 (reviewer S): note_clip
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
// WHAT IS WRONG: round 8 made the 3D panel's caveat notes (#vInfo second span: "orientation unknown (no position tags):
// no L/R letters", "N slices could not be read", "No other series ... showing it alone") visible in a short panel, but
// #vInfo is `.ov` = white-space:pre, so each note is ONE line as wide as its text (about 360 px in English) while the
// panel is overflow:hidden and, on a phone, only 180-250 px wide (portrait 360 x 640 is already the side-by-side
// layout; sideways 640 x 360 gives 250 px). The sentence is cut off at the panel's edge mid-word: the patient reads
// "orientation unknown (no position tags): " and never why the picture has no L/R letters; a doctor never reads that
// slices were skipped. The same clips the head line of a real description ("S7 CT IAC  Lt cor obl 0.6m|").
// EXPECTED: every line of the info box lies inside the 3D panel (a note wraps instead of running on).
// WHERE: public/dicom/index.html `.ov{white-space:pre}` applied to #vInfo (no max-width, no wrapping); app.js v3SetInfo.
// Data: ct1-5 (five slices without position tags: the orientation note is always there).
import { connect, sleep, H, DATA, built } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
const names = ['ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm'];
const lines = `(() => { const p = document.getElementById('vol3d').getBoundingClientRect(), out = [];
  for (const s of document.getElementById('vInfo').querySelectorAll('span')) {
    if (!s.textContent.trim()) continue;
    const r = document.createRange(); r.selectNodeContents(s);
    for (const b of r.getClientRects()) if (b.width > 0) out.push({ t: s.textContent.slice(0, 30), right: Math.round(b.right), panelRight: Math.round(p.right) });
  }
  return out; })()`;
for (const [w, h, lang] of [[360, 640, 'en'], [360, 640, 'th'], [640, 360, 'en'], [844, 390, 'th']]) {
  await c.load(w, h, true, lang === 'th' ? { ce_lang: 'th' } : {});
  await c.drop(DATA, names);
  await c.until(`${H}.series().length === 1`);
  await c.until(built, 60000);
  await sleep(800);
  const r = await c.evalJs(lines);
  const bad = r.filter((x) => x.right > x.panelRight + 1);
  c.check(`${w}x${h} ${lang}: the info lines stay inside the 3D panel`, r.length > 0 && bad.length === 0, JSON.stringify(bad.length ? bad[0] : r));
}
c.finish();
