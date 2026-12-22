// ClearEvo.com DICOM Viewer - review round 9 (reviewer S): hint_cut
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
// WHAT IS WRONG: #vHint is the only place that tells how to use the 3D view (drag to turn, pinch / wheel / + - to swim,
// two fingers or arrows to move, tap = go to that slice, double-tap = start again). It is one nowrap line with
// text-overflow:ellipsis: the English text needs 685 px, so even on a 1440 x 900 desktop (panel 624 px) its last phrase
// is cut ("... double-tap to start ag..."), and on a tablet or a phone too tall to be 'tight' (701 x 700, 800 x 900) only
// the first phrase or two are readable: a patient is never told how to move the picture or reset it. (It goes at the
// first touch, so the cut text is seen exactly once.)
// EXPECTED: the whole hint is readable wherever it is shown (it wraps, or is shortened), in English and Thai.
// WHERE: public/dicom/index.html #vHint{white-space:nowrap;max-width:94%;overflow:hidden;text-overflow:ellipsis}.
// Data: the vol_* phantoms (test/browser/gen_dicom.py).
import { session } from './sonnet_d3_r6_lib.mjs';

let c;
for (const [w, h, mobile, lang] of [[1440, 900, false, 'en'], [800, 900, false, 'en'], [701, 700, true, 'en'], [701, 700, true, 'th']]) {
  c = await session(w, h, mobile, { lang, c });
  const r = await c.evalJs(`(() => { const e = document.getElementById('vHint'), cs = getComputedStyle(e);
    const shown = !e.hidden && cs.display !== 'none' && e.getClientRects().length > 0;
    return { shown, cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1, need: e.scrollWidth, have: e.clientWidth }; })()`);
  c.check(`${w}x${h} ${lang}: the 3D hint is shown whole, not cut with an ellipsis`, r.shown && !r.cut, JSON.stringify(r));
}
c.finish();
