// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): shared harness for the fable_d3_r11_*.mjs checks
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
// Runner: test/review/fable_d3_r11_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
// Data: gen_dicom.py's vol_* phantoms (synthetic); the real-scan check reads the owner's own CT from outside the repo
// and skips when it is not there.
export * from './fable_d3_r1a_cdp_lib.mjs';
import { H, built, load, drop, dataFiles, until, evalJs, send, sleep, check, pickSeries } from './fable_d3_r1a_cdp_lib.mjs';

export const BG = [7, 15, 24];   // the shader's background
// the three phantom series of one scan dropped, the named one picked and built
export async function openPhantom(desc, src = 'this') {
  await load(src);
  await drop(dataFiles('vol_'));
  let ok = await until(`${H}.series().length === 3`);
  await pickSeries(desc);
  ok = ok && await until(`!!${H}.cur && ${H}.cur.desc === ${JSON.stringify(desc)}`) && await until(built, 90000);
  // both layers start at 70 % since 1.10; these scenarios are about full ones (KEEP_OP=1: as the page starts)
  if (!process.env.KEEP_OP) await evalJs(`(() => { for (const id of ['vOp3', 'vOpS']) { const s = document.getElementById(id); s.value = '100'; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('blur')); } return 1; })()`);
  await sleep(400);
  check(`setup: "${desc}" opens and its 3D builds`, ok);
  return ok;
}
export const setLook = (key) => evalJs(`(() => { const v3 = ${H}.v3, j = v3.looks.findIndex((l) => l.key === ${JSON.stringify(key)});
  const sel = document.getElementById('vLook'); sel.value = String(j); sel.dispatchEvent(new Event('change')); return j; })()`);
export const click = (id) => evalJs(`(document.getElementById(${JSON.stringify(id)}).click(), 1)`);
// a real mouse click in the middle of an element (it takes the focus, as a person's click does)
export async function mouseClick(id) {
  const [x, y] = await evalJs(`(() => { const b = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
  for (const type of ['mousePressed', 'mouseReleased'])
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
export async function key(k, code, vk) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: code || k, windowsVirtualKeyCode: vk || 0 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code || k, windowsVirtualKeyCode: vk || 0 });
}
// start the flight as the button does, let it reach the eye height z (patient mm), then hold it there: the test
// hook v3.flyTest slows it to a crawl (the flight goes on: v3.fly stays set)
export async function flyTo(z) {
  await evalJs(`(${H}.v3.flyTest = 4, 1)`);
  await click('vFly');
  // watched in the page: over the wire, on a busy machine, the eye was through the ball before the hold arrived
  const ok = await evalJs(`new Promise((done) => { const t0 = performance.now(), t = setInterval(() => { const v = ${H}.v3, there = !v.fly || v.cam.pos[2] <= ${z};
    if (there || performance.now() - t0 > 60000) { clearInterval(t); v.flyTest = 0.0005; done(there); } }, 5); })`, true);
  await settle();
  return ok && await evalJs(`!!${H}.v3.fly`);
}
export const settle = async () => { await sleep(350); await evalJs(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1))))`, true); await sleep(250); };
// the picture as drawn (the GL drawing buffer), thinned to at most 160 columns: [r, g, b] per sample
export const picture = () => evalJs(`(() => { const gl = ${H}.v3.vs.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const st = Math.max(1, Math.ceil(w / 160)), out = [];
  for (let y = 0; y < h; y += st) for (let x = 0; x < w; x += st) { const i = (y * w + x) * 4; out.push(px[i], px[i + 1], px[i + 2]); }
  return out; })()`);
const far = (p, i, q, j, d) => Math.abs(p[i] - q[j]) + Math.abs(p[i + 1] - q[j + 1]) + Math.abs(p[i + 2] - q[j + 2]) > d;
// share of the picture that is not background
export const drawnShare = (p) => { let n = 0; for (let i = 0; i < p.length; i += 3) if (far(p, i, BG, 0, 12)) n++; return n / (p.length / 3); };
// share of the picture that differs between two pictures
export const diffShare = (p, q) => { let n = 0; for (let i = 0; i < p.length; i += 3) if (far(p, i, q, i, 24)) n++; return n / (p.length / 3); };
// of the samples drawn in p (not background), the share that is background in q
export const lostShare = (p, q) => { let n = 0, m = 0; for (let i = 0; i < p.length; i += 3) if (far(p, i, BG, 0, 12)) { m++; if (!far(q, i, BG, 0, 12)) n++; } return m ? n / m : 0; };
