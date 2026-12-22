// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): shared harness for the opus_d3_r22_*.mjs checks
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
// Runner: test/review/opus_d3_r22_run.sh (own Chrome with WebGL on CDP 9610, own page server on 8610).
// Data: gen_dicom.py's vol_* phantoms (synthetic).
export * from './fable_d3_r1a_cdp_lib.mjs';
import { H, built, drop, dataFiles, until, evalJs, send, sleep, check, pickSeries } from './fable_d3_r1a_cdp_lib.mjs';

const BASE = process.env.BASE || `http://127.0.0.1:${process.env.PORT || 8610}`;
export const PHONE = [412, 860, true], DESK = [1440, 900, false];
export const VOL = dataFiles('vol_');
export const size = ([width, height, mobile]) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
// a person's fresh page on that screen, with the link they were sent (hash) or none
export async function person(screen, hash = '', src = 'this') {
  await size(screen);
  await send('Page.navigate', { url: `${BASE}/dicom/?test` });
  await until(`!!${H}`);
  await evalJs(`localStorage.removeItem('ce_3d'); localStorage.setItem('ce_3d_src', ${JSON.stringify(src)}); sessionStorage.clear(); 1`);
  await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}${hash}` });
  await until(`!!${H} && !!document.getElementById('b3d')`);
}
export async function openVol(desc, files = VOL) {
  await drop(files);
  let ok = await until(`${H}.series().length > 1 && !!${H}.cur`);
  await pickSeries(desc);
  ok = ok && await until(`${H}.cur.desc === ${JSON.stringify(desc)}`) && await until(built, 90000);
  await sleep(300);
  check(`setup: "${desc}" opens and its 3D builds`, ok);
}
export const click = (id) => evalJs(`(document.getElementById(${JSON.stringify(id)}).click(), 1)`);
export const txt = (id) => evalJs(`document.getElementById(${JSON.stringify(id)}).textContent`);
export const shown = (id) => evalJs(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`);
// "Share this place": the link in the dialog, which is closed again
export async function shareLink() {
  await click('vShare');
  await until(`getComputedStyle(document.getElementById('shareDlg')).display !== 'none'`, 8000);
  const m = await evalJs(`document.getElementById('plTxt').value`);
  await click('plClose');
  return m.split('\n').pop();
}
export const hashOf = (link) => link.slice(link.indexOf('#'));
export const landed = `(${built} && ${H}.v3.aimP && document.getElementById('placeBar').hidden)`;
// a drag on the 3D view by dx, dy pixels, as a finger or a mouse does it (30 steps)
export async function turn(dx, dy = 0) {
  const [x, y] = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2 - ${dx / 2}, r.top + r.height / 2 - ${dy / 2}]; })()`);
  const ev = (type, k) => send('Input.dispatchMouseEvent', { type, x: x + dx * k, y: y + dy * k, button: 'left', buttons: 1, clickCount: 1 });
  await ev('mousePressed', 0);
  for (let i = 1; i <= 30; i++) await ev('mouseMoved', i / 30);
  await ev('mouseReleased', 1);
  await sleep(500);
}
export const v3 = (expr) => evalJs(`(() => { const v3 = ${H}.v3; return ${expr}; })()`);
export const dist = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
export const f1 = (a) => (a ? a.map((v) => v.toFixed(1)).join(' ') : String(a));
