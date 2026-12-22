// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): shared harness for the fable_d3_r22_*.mjs checks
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
// Runner: test/review/fable_d3_r22_run.sh (own Chrome with WebGL on CDP 9620, own page server on 8620).
// Two people on one page, one after the other: the sender shares a place (the link is read from the dialog), the
// receiver is a fresh page (storage cleared) of any size and language. Data: gen_dicom.py's vol_* phantoms (synthetic).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const PORT = process.env.PORT || 8620, CDP = process.env.CDP || 9620;
export const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const DATA = new URL('../browser/data/', import.meta.url);
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
export const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) {
    const { ok, err } = pending.get(d.id);
    pending.delete(d.id);
    if (d.error)
      err(new Error(JSON.stringify(d.error)));
    else
      ok(d.result);
  } else if (d.method === 'Runtime.exceptionThrown') {
    errors.push(d.params.exceptionDetails.exception?.description || 'exception');
  }
};
export const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((ok) => { ws.onopen = ok; });
await send('Runtime.enable');
await send('Page.enable');
export async function evalJs(expr, awaitP = false) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: awaitP, returnByValue: true });
  if (r.exceptionDetails)
    throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}
export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
export async function until(expr, ms = 60000) {
  const t0 = Date.now();
  for (;;) {
    if (await evalJs(expr))
      return true;
    if (Date.now() - t0 > ms)
      return false;
    await sleep(200);
  }
}
export const H = 'window.__dicom3d';
export const built = `(${H}.v3.grid && !${H}.v3.job && ${H}.v3.plan.length > 0 && ${H}.v3.done === ${H}.v3.plan.length)`;
// a fresh person: nothing stored, the given screen, language ('en' | 'th'), A+ zoom (percent) and link (the part from #)
export async function person({ w = 412, h = 860, mobile = true, hash = '', lang = 'en', zoom = 0, keep = {} } = {}) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  await send('Page.navigate', { url: `${BASE}/dicom/?test` });
  await until(`!!${H}`);
  await evalJs(`(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('ce_lang', ${JSON.stringify(lang)});
    ${zoom ? `localStorage.setItem('ce_zoom', '${zoom}');` : ''}
    for (const [k, v] of Object.entries(${JSON.stringify(keep)})) localStorage.setItem(k, v); return 1; })()`);
  await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}${hash}` });
  await until(`!!${H} && !!document.getElementById('b3d')`);
}
export const dataFiles = (prefix) => readdirSync(DATA).filter((f) => f.startsWith(prefix)).sort();
// files dropped on the page; as: the name the page sees for each (a renamed copy), in the order of names
export async function drop(names, as = null) {
  await evalJs('window.__dcm = []');
  for (const [j, n] of names.entries()) {
    const b64 = readFileSync(new URL(n, DATA)).toString('base64');
    await evalJs(`(() => { const bin = atob('${b64}'); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) { a[i] = bin.charCodeAt(i); } window.__dcm.push([${JSON.stringify(as ? as[j] : n)}, a]); return 1; })()`);
  }
  await evalJs(`(() => { const dt = new DataTransfer(); for (const [n, a] of window.__dcm) { dt.items.add(new File([a], n)); } document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
}
export const pickSeries = (desc) => evalJs(`(() => { const s = ${H}.series().find((x) => x.desc === ${JSON.stringify(desc)}); s.el.click(); return 1; })()`);
export const redraw = () => evalJs(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1))))`, true);
export const click = (i) => evalJs(`(document.getElementById(${JSON.stringify(i)}).click(), 1)`);
export const txt = (i) => evalJs(`document.getElementById(${JSON.stringify(i)}).textContent`);
export const shownCss = (i) => evalJs(`getComputedStyle(document.getElementById(${JSON.stringify(i)})).display !== 'none'`);
// the box of an element in screen pixels (A+ zoom counted in), or null when it takes no room
export const box = (i) => evalJs(`(() => { const e = document.getElementById(${JSON.stringify(i)}); if (!e) return null; const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return null;
  const z = (document.body.style.zoom && parseFloat(document.body.style.zoom) / 100) || 1;
  return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom, z }; })()`);
// the vol_* phantom (three series of one scan) opened and its axial series built, as a person on a phone has it
export async function openScan(names = dataFiles('vol_'), desc = 'VOL axial') {
  await drop(names);
  let ok = await until(`${H}.series().length >= 1 && !!${H}.cur`);
  if (desc) { await until(`${H}.series().some((x) => x.desc === ${JSON.stringify(desc)})`); await pickSeries(desc); ok = ok && await until(`!!${H}.cur && ${H}.cur.desc === ${JSON.stringify(desc)}`); }
  return ok && await until(built, 120000);
}
// a long press on the slice view at a fraction of it (the aim)
export async function hold(fx, fy) {
  const p = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width * ${fx}, r.top + r.height * ${fy}]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p[0], y: p[1], button: 'left', clickCount: 1 }); await sleep(800);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p[0], y: p[1], button: 'left', clickCount: 1 });
}
// Share this place: the message in the dialog (its last line is the link)
export async function share() {
  await click('vShare');
  await until(`getComputedStyle(document.getElementById('shareDlg')).display !== 'none'`, 8000);
  return evalJs(`document.getElementById('plTxt').value`);
}
export const linkOf = (msg) => msg.split('\n').pop();
export const hashOf = (msg) => { const l = linkOf(msg); return l.slice(l.indexOf('#')); };
export const state = () => evalJs(`(() => { const v = ${H}.v3; return { desc: ${H}.cur && ${H}.cur.desc, idx: ${H}.idx, pos: v.cam && v.cam.pos, target: v.cam && v.cam.target, p: v.aimP && v.aimP.p, detail: !!v.detail, o: [v.op3, v.opS],
  look: v.looks[v.look] && v.looks[v.look].key, level: v.level, src: v.src, set: v.set.length, shown: v.shown, key: v.key, on: v.on }; })()`);
export const near = (a, b, d) => !!a && !!b && a.every((v, k) => Math.abs(v - b[k]) <= d);
// the 3D picture as drawn (the GL drawing buffer), thinned: [r, g, b] per sample
export const picture = () => evalJs(`(() => { const gl = ${H}.v3.vs.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const st = Math.max(1, Math.ceil(w / 160)), out = [];
  for (let y = 0; y < h; y += st) for (let x = 0; x < w; x += st) { const i = (y * w + x) * 4; out.push(px[i], px[i + 1], px[i + 2]); }
  return out; })()`);
export const settle = async () => { await sleep(350); await redraw(); await sleep(250); };
export async function shot(file) {
  if (!process.env.SHOTS) return;
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${process.env.SHOTS}/${file}.png`, Buffer.from(r.data, 'base64'));
}
const results = [];
export function check(name, ok, detail) {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
}
export function done() {
  ws.close();
  process.exit(results.every(Boolean) ? 0 : 1);
}
