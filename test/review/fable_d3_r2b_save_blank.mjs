// ClearEvo.com DICOM Viewer - review round 2 (reviewer B) of the 3D panel: "Save 3D image" saves an empty picture and says saved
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
// WHAT IS WRONG: "Save 3D image" is live as soon as the panel has a grid. While nothing is drawn yet - a streamed
// CD waiting at "The 3D view reads N slices ... [Build 3D]" is the plain case - v3Paint() returns early (no
// looks yet), the canvas is still the browser's untouched 300x150 default, and the button downloads that: a
// fully transparent PNG named <patient>_3d.png, with the toast "3D image saved - check your Downloads folder".
// WHO IT HURTS: the patient who taps Save to keep / send a picture of the head: the file in Downloads is empty
// and the app said it was saved.
// EXPECTED: no file and no "saved" toast while there is no picture (the button disabled, or a toast that says
// there is nothing to save yet).
// Needs fable_d3_r2b_run.sh (the Range server: /__data/r1b_vol.zip).
import { connect, H, BASE, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
await fetch(`${BASE}/__set?delay=0&fail=0`);
await c.load(1440, 900, false, {}, '#load=/__data/r1b_vol.zip');
await c.until(`${H}.series().length === 3 && !document.getElementById('slice').disabled`, 30000);
await c.until(`!document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden`, 10000);
await sleep(2500);   // the "Ready" toast of the open has gone
// catch the download instead of writing a file
await c.evalJs(`(() => { window.__saved = []; const k = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__saved.push({ name: this.download, href: this.href }); return; } k.call(this); }; return 1; })()`);
const before = await c.evalJs(`JSON.stringify({ done: ${H}.v3.done, msg: document.getElementById('vMsgTxt').textContent, disabled: document.getElementById('vSave').disabled })`);
c.check('setup: the panel waits at the question, nothing built', JSON.parse(before).done === 0 && /Build|reads/.test(JSON.parse(before).msg), before);
await c.evalJs(`document.getElementById('vSave').click()`);
await sleep(300);
const r = await c.evalJs(`(async () => { const s = window.__saved.at(-1); const t = document.getElementById('toast'); const toast = t.style.display !== 'none' ? t.textContent : ''; if (!s) return { saved: false, toast };
  const im = new Image(); im.src = s.href; await im.decode(); const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const g = cv.getContext('2d'); g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height).data; let lit = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) lit++; return { saved: true, name: s.name, w: im.width, h: im.height, drawnPixels: lit, toast }; })()`, true);
c.check('Save 3D image with nothing drawn downloads no empty picture', !r.saved || r.drawnPixels > 0, JSON.stringify(r));
c.check('and does not say "3D image saved"', !/saved/i.test(r.toast) || (r.saved && r.drawnPixels > 0), `toast: "${r.toast}"`);
c.finish();
