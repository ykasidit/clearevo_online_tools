// ClearEvo.com DICOM Viewer - review round 3 (geometry): helpers of the opus_d3_r3_*.mjs browser checks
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
// On top of fable_d3_r1a_cdp_lib.mjs (CDP / PORT from the environment: opus_d3_r3_run.sh sets 9490 / 8490): the
// engine module in the page (the same instance app.js uses), the volume's own camera, the GL framebuffer's pixels.
export * from './fable_d3_r1a_cdp_lib.mjs';
import { H, built, load, drop, dataFiles, until, evalJs, redraw, check } from './fable_d3_r1a_cdp_lib.mjs';

// the phantom ball (gen_dicom.py vol_ax: water ball r 30 mm, bone shell, CT padding outside a 60 mm circle), built
export async function openBall() {
  await load('this');
  await drop(dataFiles('vol_ax_'));
  const ok = await until(`!!${H}.cur && ${H}.series().length === 1`) && await until(built, 60000);
  await evalJs(`import('/dicom/vol-logic.js').then((m) => { window.__V = m; return 1; })`, true);
  check('setup: the phantom series opens and its 3D builds', ok);
  return ok;
}
// set the look by key, the layers' opacity (0..100), and the camera; then paint
export async function setView({ look, op3, opS, cam, cut }) {
  await evalJs(`(() => { const v3 = ${H}.v3;
    ${look ? `const j = v3.looks.findIndex((l) => l.key === ${JSON.stringify(look)}); const sel = document.getElementById('vLook'); sel.value = String(j); sel.dispatchEvent(new Event('change'));` : ''}
    ${cut === undefined ? '' : `v3.cut = ${cut};`}
    ${cam ? `v3.cam = ${cam};` : ''}
    for (const [id, v] of [['vOp3', ${op3 ?? 'null'}], ['vOpS', ${opS ?? 'null'}]]) if (v !== null) { const r = document.getElementById(id); r.value = String(v); r.dispatchEvent(new Event('input')); }
    document.getElementById('vOpS').dispatchEvent(new Event('input'));
    return 1; })()`);
  await redraw();
  await redraw();
}
// the RGB of the drawing buffer at (fx, fy) (fractions of its width / height from the top left)
export const pixelAt = (fx, fy) => evalJs(`(() => { const gl = ${H}.v3.vs.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(4); gl.readPixels(Math.floor(${fx} * w), Math.floor((1 - ${fy}) * h), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [px[0], px[1], px[2]]; })()`);
export const diff = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
