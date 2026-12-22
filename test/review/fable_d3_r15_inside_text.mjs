// ClearEvo.com DICOM Viewer - review round 15 (reviewer F): inside bone, the info lines and the direction letters fade into the picture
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
// WHAT IS WRONG: the info lines (#vInfo: the series, the voxel size, "detail: a N mm box ...", "Flying: the slice and
// the cut are set aside ...") and the direction letters (#vAxes: A P L R H F) are light text (#8fe3ff, #ffd24a) drawn
// straight on the picture, with a 1 px shadow and no backing. Outside the scan the picture behind them is the dark
// background. On the flight the eye is inside the scan, and in the bone look (the look that shows a canal's bony
// roof) the picture behind them is lit bone, near white: light on light (this phantom: 1.4 to 3.4 : 1). "inside the scan" beside them
// (#vWhere) and the hint have a dark backing for this very reason; these two do not.
//  - the owner's own CT, bone look, Detail box, flying down past the pressed point: the four info lines and the A / L
//    / P letters cannot be read at the phone's size (seen on a screenshot; not part of this check).
// WHO IT HURTS: the owner's route is exactly this view: while flying through the petrous bone the screen's true
// statements (how coarse a voxel is; that the slice and the cut are set aside) and which way is front / left are the
// ones he cannot read.
// EXPECTED: the house rule's 4.5 : 1 for text against what is behind it, inside the scan as outside (a backing as
// #vWhere has is enough: this check takes an element's own background into account).
// WHERE: public/dicom/index.html `.ov{color:#8fe3ff;...text-shadow:0 1px 2px #000}` / `#vInfo` and `#vAxes span`
// (no background), against `#vWhere{...background:rgba(7,15,24,.7)}`.
import { H, openPhantom, setLook, flyTo, click, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

// per text box: its colour against the middle (median) of what is behind it - the picture there, under the box's
// own background if it has one - as a WCAG contrast ratio
const ratios = () => evalJs(`(() => { const gl = ${H}.v3.vs.gl, cv = document.getElementById('vcv'), cr = cv.getBoundingClientRect();
  const W = gl.drawingBufferWidth, Hh = gl.drawingBufferHeight, px = new Uint8Array(W * Hh * 4);
  gl.readPixels(0, 0, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const rgba = (s) => { const m = s.match(/[\\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1]; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const out = [];
  const boxes = [...document.querySelectorAll('#vInfo span, #vAxes span')].filter((el) => el.textContent.trim() && el.getClientRects().length);
  for (const el of boxes) {
    const r = el.getBoundingClientRect(), ls = [];
    for (let y = r.top; y <= r.bottom; y += 2) for (let x = r.left; x <= Math.min(r.right, r.left + 240); x += 2) {
      const bx = Math.round(((x - cr.left) / cr.width) * W), by = Math.round((1 - (y - cr.top) / cr.height) * Hh);
      if (bx < 0 || by < 0 || bx >= W || by >= Hh) continue;
      let c = [px[(by * W + bx) * 4], px[(by * W + bx) * 4 + 1], px[(by * W + bx) * 4 + 2]];
      for (const b of [el.parentElement, el]) { const g = rgba(getComputedStyle(b).backgroundColor); c = c.map((v, i) => v * (1 - g[3]) + g[i] * g[3]); }
      ls.push(lum(c));
    }
    if (!ls.length) continue;
    ls.sort((a, b) => a - b);
    const lb = ls[ls.length >> 1], lt = lum(rgba(getComputedStyle(el).color));
    out.push({ what: (el.closest('#vAxes') ? 'letter ' : 'info: ') + el.textContent.trim().split('\\n')[0].slice(0, 24), ratio: +((Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05)).toFixed(2) });
  }
  return out; })()`);
let ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const outside = await ratios();
const infoOut = outside.filter((r) => r.what.startsWith('info'));
check('premise: seen from outside, the info lines stand on the dark background (4.5 : 1 or more)', ok && infoOut.length > 0 && infoOut.every((r) => r.ratio >= 4.5), JSON.stringify(infoOut));
// the flight, held inside the ball: bone (the shell) all around the eye
ok = await flyTo(10);
const inside = await ratios();
check('premise: the flight is held inside the scan, info lines and direction letters on the picture', ok && inside.some((r) => r.what.startsWith('info')) && inside.some((r) => r.what.startsWith('letter')), JSON.stringify(inside.map((r) => r.what)));
const bad = inside.filter((r) => r.ratio < 4.5);
check('inside bone, every info line and direction letter keeps 4.5 : 1 against what is behind it', bad.length === 0, bad.map((r) => `${r.what} ${r.ratio} : 1`).join('; '));
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
await click('vReset');
done();
