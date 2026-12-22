// ClearEvo.com DICOM Viewer - review round 10 (reviewer S): hint_note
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
//
// WHAT IS WRONG: #vHint (how to turn, swim, move, tap, reset) sits at a fixed top:40px of the 3D panel, and #vInfo grows
// down from top:6px. With no note the info is two lines and the hint clears it; the moment a note is shown (a CD without
// position tags: "orientation unknown (no position tags)...", or "N slices could not be read", "No other series...") the
// info is three or more lines tall and the hint is drawn ON TOP of the note: on a 1440 x 900 desktop the hint (y 126-154)
// covers the note (y 124-137), on a tablet (800 x 900, 701 x 900 Thai) the whole note line (y 151-179) lies under the
// hint's first lines (y 153-229). Both texts are unreadable until the first touch takes the hint away, i.e. the one place
// that says why the picture has no L/R letters is hidden exactly when the patient first looks.
// EXPECTED: the hint and the info's note lines do not overlap (the hint starts below the info, or moves aside).
// WHERE: public/dicom/index.html #vHint{top:40px} against #vInfo (grows with its notes).
// Data: ct1-5 (five slices without position tags: the orientation note is always there).
import { connect, sleep, H, DATA, built } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
const names = ['ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm'];
const geo = `(() => { const h = document.getElementById('vHint'); if (h.hidden || !h.getClientRects().length) return { hint: null };
  const a = h.getBoundingClientRect(), out = [];
  for (const s of document.getElementById('vInfo').querySelectorAll('span')) {
    if (!s.textContent.trim()) continue;
    const r = document.createRange(); r.selectNodeContents(s);
    for (const b of r.getClientRects()) if (b.width > 0 && b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top) out.push({ t: s.textContent.slice(0, 24), top: Math.round(b.top), bottom: Math.round(b.bottom), hintTop: Math.round(a.top) });
  }
  return { hint: true, hit: out }; })()`;
for (const [w, h, mobile, lang] of [[1440, 900, false, 'en'], [1440, 900, false, 'th'], [800, 900, false, 'en'], [701, 900, true, 'th']]) {
  await c.load(w, h, mobile, lang === 'th' ? { ce_lang: 'th' } : {});
  await c.drop(DATA, names);
  await c.until(`${H}.series().length === 1`);
  await c.until(built, 60000);
  await sleep(600);
  const r = await c.evalJs(geo);
  c.check(`${w}x${h} ${lang}: the hint does not lie over the info lines`, r.hint === true && r.hit.length === 0, JSON.stringify(r.hit && r.hit[0] ? r.hit[0] : r));
}
c.finish();
