// ClearEvo.com DICOM Viewer - review round 5 (reviewer S): Save 3D image with both layers off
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
// WHAT IS WRONG: the code says "never an empty picture" ($('vSave').onclick) and only checks that a volume exists. With the
// 3D and the Slice ticks both off (each is the opacity 0) the canvas shows nothing, yet Save 3D image downloads a PNG of
// that empty canvas and says "3D image saved - check your Downloads folder". A patient who unticked both to look at the
// scan, then saves to send it to someone, sends a black rectangle.
// EXPECTED: with nothing showing, Save does not download an empty picture (it says there is nothing yet, as for a volume
// that is not built); with a layer showing, it saves a picture that is not uniform.
// WHERE: public/dicom/app.js $('vSave').onclick.
import { session, connect, sleep } from './sonnet_d3_r5_lib.mjs';

const c = await connect();
await session(1440, 900, false, { c });
// catch what would be downloaded: the data URL of the 3D canvas at the click
await c.evalJs(`(() => { window.__dl = []; const o = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.href); else o.call(this); }; return 1; })()`);
const uniform = (n) => c.evalJs(`new Promise((ok) => { const u = window.__dl[${n}]; if (!u) return ok(null); const im = new Image();
  im.onload = () => { const k = document.createElement('canvas'); k.width = im.width; k.height = im.height; const x = k.getContext('2d'); x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, k.width, k.height).data; let same = true; for (let i = 4; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) { same = false; break; } ok(same); }; im.src = u; })`, true);
await c.evalJs(`document.getElementById('vSave').click()`);
await sleep(300);
c.check('with the layers on, Save downloads a picture that is not one flat colour', (await uniform(0)) === false);
await c.evalJs(`(() => { for (const id of ['v3On', 'vSlOn']) document.getElementById(id).click(); return 1; })()`);
await sleep(300);
await c.evalJs(`document.getElementById('vSave').click()`);
await sleep(300);
const n = await c.evalJs('window.__dl.length');
const flat = n > 1 ? await uniform(1) : null;
c.check('with both layers off, Save does not download an empty (one-colour) picture', !(n > 1 && flat === true), `downloads: ${n}, second one flat: ${flat}`);
c.finish();
