// ClearEvo.com DICOM Viewer - review round 4 (reviewer S): picking a clip or a scout after a built stack leaves the old series' 3D picture frozen under 'this series is one picture'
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
// WHAT IS WRONG: a CD's first series is very often a one-image scout (the owner's own CD: series 1 and 2 are single
// "Topogram" images) or a clip. Pick one after a built series and v3Sync frees the volume (volFree: dims = null) and the
// panel says "This series is one picture or a clip - the 3D view needs a stack of slices". But volDraw returns early
// without a volume and nothing clears the canvas (it is created with preserveDrawingBuffer: true), so the PREVIOUS
// series' 3D picture, its slice plane and its cyan outline stay on screen under the message - frozen: drag, pinch and the
// pad do nothing (no grid), Save says "nothing to save". A patient or a doctor sees a 3D model of one series beside the
// slice view of another and no way to tell it is stale.
// EXPECTED: the canvas is blank (or the panel is hidden) while the message is up.
// WHERE: public/dicom/app.js v3Free / v3Paint (a freed volume never clears the canvas); vol.js volFree / volDraw (return
// early with nothing drawn).
import { connect, H, sleep, volFiles, DATA } from './sonnet_d3_r4_lib.mjs';

const c = await connect();
// the same CD with the US clip beside the three stacks
await c.load(1440, 900, false, {});
await c.drop(DATA, [...volFiles(), 'us_clip.dcm']);
await c.until(`${H}.series().length === 4`);
await c.pickSeries('VOL axial');
await c.until(`${H}.v3.grid && !${H}.v3.job && ${H}.v3.plan.length > 0 && ${H}.v3.done === ${H}.v3.plan.length`, 90000);
await sleep(500);
// how much of the canvas differs from its own corner pixel
const ink = () => c.evalJs(`(() => { const v = document.getElementById('vcv'), o = document.createElement('canvas'); o.width = v.width; o.height = v.height;
  const g = o.getContext('2d'); g.drawImage(v, 0, 0); const d = g.getImageData(0, 0, o.width, o.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 24) n++;
  return n / (o.width * o.height); })()`);
const before = await ink();
await c.pickSeries('US clip test');
await c.until(`!!${H}.v3.msg && ${H}.v3.msg.t === 'v3NoStack'`, 20000);
await sleep(600);
const after = await ink();
const st = await c.evalJs(`JSON.stringify({ grid: !!${H}.v3.grid, hidden: document.getElementById('vol3d').hidden })`);
c.check('premise: the built volume drew a picture (> 2 % of the canvas)', before > 0.02, `${(before * 100).toFixed(1)} %`);
c.check('premise: the panel says "one picture or a clip" and holds no volume', JSON.parse(st).grid === false, st);
c.check('the old series\' 3D picture is gone from the canvas while that message is up (< 0.5 % ink, or the panel hidden)', JSON.parse(st).hidden || after < 0.005, `${(after * 100).toFixed(1)} % of the canvas still drawn`);
c.finish();
