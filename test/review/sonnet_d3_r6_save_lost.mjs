// ClearEvo.com DICOM Viewer - review round 6 (reviewer S): Save 3D image while the graphics are lost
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
// WHAT IS WRONG: Save 3D image refuses a blank picture (nothing built, both layers off) but not a lost WebGL context
// (a phone under memory pressure, a tab in the background): the drawing buffer is then cleared, the saved PNG is fully
// transparent and the toast says "3D image saved". The patient or doctor gets an empty file they think is their image.
// EXPECTED: while the graphics are lost Save downloads nothing (it says so), or at least the file is not uniform.
// WHERE: public/dicom/app.js $('vSave').onclick checks v3.grid / done / hidden / layers, never v3.vs.lost.
import { session, connect, H, sleep } from './sonnet_d3_r6_lib.mjs';

const c = await connect();
await session(1440, 900, false, { c });
await c.evalJs(`window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.href); }; 1`);
await c.evalJs(`window.__ext = ${H}.v3.vs.gl.getExtension('WEBGL_lose_context'); window.__ext.loseContext(); 1`);
await sleep(800);
await c.evalJs(`document.getElementById('vSave').click(); 1`);
const r = await c.evalJs(`new Promise(async (ok) => { const u = window.__dl[window.__dl.length - 1];
  if (!u) { ok({ saved: false }); return; }
  const im = new Image(); im.src = u; await im.decode(); const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
  const x = cv.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, cv.width, cv.height).data, s = new Set();
  for (let i = 0; i < d.length; i += 4 * 97) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2] + ',' + d[i + 3]);
  ok({ saved: true, colors: s.size, toast: (document.getElementById('toast') || {}).textContent }); })`, true);
c.check('graphics lost: Save does not hand over an empty picture', !r.saved || r.colors > 1, JSON.stringify(r));
c.finish();
