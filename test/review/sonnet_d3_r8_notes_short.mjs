// ClearEvo.com DICOM Viewer - review round 8 (reviewer S): notes_short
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
// WHAT IS WRONG: the 3D panel's only statements about what its picture is NOT - "orientation unknown (no position tags):
// no L/R letters", "N slices could not be read", "No other series of this scan lines up - showing it alone" - live in
// #vInfo (v3SetInfo). Round 7 hides #vInfo wholesale in a 'short' panel (#vol3d.short #vInfo{display:none}), which is
// every phone held sideways and every narrow side-by-side phone layout at A+ zoom. A doctor or patient looking at a CD
// without position tags on a sideways phone gets a 3D picture with no letters and no word why; a volume with unreadable
// slices shows no warning at all.
// EXPECTED: wherever the panel is shown, a caveat note is somewhere visible (the head and size lines may step aside, the
// caveats may not - e.g. as a short line, or on the toast / tag the panel already has).
// WHERE: public/dicom/index.html #vol3d.short #vInfo{display:none}; app.js v3SetInfo (notes only exist there).
// Data: ct1-5 (five slices, no position tags: fast build).
import { connect, sleep, H, DATA, built } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
const names = ['ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm'];
const NOTE = 'orientation unknown';
const visibleNote = `(() => { const N = ${JSON.stringify(NOTE)}; const out = [];
  for (const e of document.querySelectorAll('body *')) {
    if (e.children.length || !e.textContent.includes(N)) continue;
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    let hidden = cs.display === 'none' || cs.visibility === 'hidden' || r.width < 1 || r.height < 1;
    for (let p = e.parentElement; p && !hidden; p = p.parentElement) if (getComputedStyle(p).display === 'none') hidden = true;
    out.push({ id: e.id || e.tagName, hidden, cls: document.getElementById('vol3d').className });
  }
  return out; })()`;
for (const [w, h, mobile] of [[1440, 900, false], [640, 360, true], [844, 390, true]]) {
  await c.load(w, h, mobile, {});
  await c.drop(DATA, names);
  await c.until(`${H}.series().length === 1`);
  await c.until(built, 60000);
  await sleep(800);
  const r = await c.evalJs(visibleNote);
  c.check(`${w}x${h}: the "orientation unknown" note is visible somewhere`, r.some((x) => !x.hidden), JSON.stringify(r));
}
c.finish();
