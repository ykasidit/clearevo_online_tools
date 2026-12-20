// ClearEvo.com DICOM Viewer - review round 7 (reviewer S): sonnet_d3_r7_lost_msg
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
// WHAT IS WRONG: when the WebGL context is lost during a build the panel says "The graphics reset - redrawing the 3D
// view..." - but the build keeps going on the CPU copy and its end (app.js v3SetProg(null); v3SetMsg(null)) wipes that
// message while the context is STILL lost (a phone under memory pressure may not give it back for a long time). The
// panel is then black and silent: no picture, no progress, no message, no way to tell the build finished or what is wrong.
// EXPECTED: as long as the graphics are lost the panel says so, whatever else ends or starts meanwhile.
// WHERE: public/dicom/app.js v3GlLost / v3SetMsg(null) at the end of the build (and v3Show / series switch).
import { session, connect, H, sleep } from './sonnet_d3_r7_lib.mjs';

const c = await connect();
await session(1440, 900, false, { c, delay: 200, wait: 'building' });   // 40 slices: about 8 s, so the loss lands mid-build under load too
await c.evalJs(`window.__ext = ${H}.v3.vs.gl.getExtension('WEBGL_lose_context'); window.__ext.loseContext(); 1`);
await sleep(500);
const S = `(() => { const m = document.getElementById('vMsg'); return { lost: ${H}.v3.vs.lost, msg: m.hidden ? null : document.getElementById('vMsgTxt').textContent, done: ${H}.v3.done, n: ${H}.v3.plan.length }; })()`;
const a = await c.evalJs(S);
c.check('premise: graphics lost mid-build and the panel says so', a.lost && !!a.msg && a.done < a.n, JSON.stringify(a));
await c.until(`${H}.v3.done === ${H}.v3.plan.length && !${H}.v3.job`, 60000);
await sleep(500);
const b = await c.evalJs(S);
c.check('the build ended while the graphics are still lost: the panel still says so', b.lost && !!b.msg, JSON.stringify(b));
c.finish();
