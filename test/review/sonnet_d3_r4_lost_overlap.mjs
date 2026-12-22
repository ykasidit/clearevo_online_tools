// ClearEvo.com DICOM Viewer - review round 4 (reviewer S): a graphics reset during a build stacks its message on top of the progress box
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
// WHAT IS WRONG: v3GlLost(true) puts "The graphics reset - redrawing the 3D view…" into #vMsg, but a running build keeps
// its #vProg box (text, bar, Cancel) up. Both are placed at the same spot (left 50 %, top 42 %): the message is drawn
// over the middle of the progress box, so the "Building 3D: N of M slices" text and the bar are covered or garbled
// while the message is up (a phone that drops its GL context under memory pressure mid-build, the case this handler is
// for). Everywhere else the panel shows ONE box at a time (v3SetProg / v3SetMsg are used one after the other).
// EXPECTED: the two boxes never overlap (the progress box steps aside while the reset message is up, or they stack).
// WHERE: public/dicom/app.js v3GlLost (does not hide #vProg); index.html #vProg,#vMsg share top:42%.
import { session, connect, H, sleep } from './sonnet_d3_r4_lib.mjs';

const c = await connect();
await session(1440, 900, false, { c, delay: 300, wait: 'building' });
await c.evalJs(`(() => { window.__lose = document.getElementById('vcv').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__lose.loseContext(); return 1; })()`);
await c.until(`!document.getElementById('vMsg').hidden`, 10000);
await sleep(300);
const r = await c.evalJs(`(() => { const o = {}; for (const id of ['vProg', 'vMsg']) { const e = document.getElementById(id), b = e.getBoundingClientRect(); o[id] = { shown: !e.hidden, t: b.top, b: b.bottom, l: b.left, r: b.right }; } return o; })()`);
const both = r.vProg.shown && r.vMsg.shown;
const overlap = both && r.vProg.t < r.vMsg.b && r.vMsg.t < r.vProg.b && r.vProg.l < r.vMsg.r && r.vMsg.l < r.vProg.r;
c.check('the reset message is up', r.vMsg.shown);
c.check('the progress box and the reset message do not overlap', !overlap, JSON.stringify(r));
await c.evalJs(`window.__lose.restoreContext()`);
c.finish();
