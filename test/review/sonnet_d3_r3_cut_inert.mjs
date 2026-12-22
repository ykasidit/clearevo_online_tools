// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): Cut at slice is lit and does nothing in the default look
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
// WHAT IS WRONG: "Cut at slice" starts pressed (class on, aria-pressed=true) and stays enabled in every look, but app.js v3Paint
// passes cut only when the look is a surface (`cut: v3.cut && !!pl && l.kind === 'surface'`). In the default See-through look
// (and X-ray / MIP) toggling it changes nothing: the button says "I am cutting" while the picture is not cut, and pressing it
// does nothing. A doctor who wants the slice clear of the skin presses it, sees no change, and cannot tell why.
// EXPECTED: either the toggle changes the picture in the See-through look, or the button is disabled / hidden there.
// WHERE: app.js v3Paint (cut: ... l.kind === 'surface'), index.html #vCut.
import { session, H } from './sonnet_d3_r3_lib.mjs';

const c = await session(1440, 900, false);
const sig = () => c.evalJs(`(() => { const gl = ${H}.v3.vs.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); let s = 0; for (let i = 0; i < p.length; i++) s = (s * 31 + p[i]) >>> 0; return s; })()`);
await c.evalJs(`${H}.face(0.6, 0.3)`);   // a slanted view: the slice plane cuts the ball
await c.redraw(); await c.redraw();
const st = await c.evalJs(`({ look: ${H}.v3.looks[${H}.v3.look].key, plane: !!${H}.plane(), pressed: document.getElementById('vCut').getAttribute('aria-pressed') })`);
const a = await sig();
await c.evalJs(`document.getElementById('vCut').click()`);
await c.redraw(); await c.redraw();
const b = await sig();
const dis = await c.evalJs(`(() => { const e = document.getElementById('vCut'); return e.disabled || e.getAttribute('aria-disabled') === 'true' || e.hidden || getComputedStyle(e).display === 'none'; })()`);
c.check('premise: the default look is see-through, a slice plane is in the volume, Cut starts pressed', st.look === 'glass' && st.plane && st.pressed === 'true', JSON.stringify(st));
c.check('toggling Cut at slice in the see-through look changes the picture, or the button is disabled / hidden there', a !== b || dis, `same pixels: ${a === b}, disabled: ${dis}`);
c.finish();
