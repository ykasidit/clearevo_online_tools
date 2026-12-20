// ClearEvo.com DICOM Viewer - review round 1, reviewer A: CDP harness for the browser proofs (the page with ?test)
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
// Needs a headless Chrome with WebGL on CDP (default 9440) and public/ served (default 8440), as test/review/run.sh
// starts them, and the data of test/browser/gen_dicom.py + test/review/fable_d3_r1a_gen.py in test/browser/data/.
import { readFileSync, readdirSync } from 'node:fs';

const PORT = process.env.PORT || 8440, CDP = process.env.CDP || 9440;
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const DATA = new URL('../browser/data/', import.meta.url);
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) {
    const { ok, err } = pending.get(d.id);
    pending.delete(d.id);
    if (d.error)
      err(new Error(JSON.stringify(d.error)));
    else
      ok(d.result);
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
// a fresh page, 3D on, the given source ("this" | "all")
export async function load(src = 'this') {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${BASE}/dicom/?test` });
  await until(`!!${H}`);
  await evalJs(`localStorage.removeItem('ce_3d'); localStorage.setItem('ce_3d_src', ${JSON.stringify(src)}); 1`);
  await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}` });
  await until(`!!${H} && !!document.getElementById('b3d')`);
}
export const dataFiles = (prefix) => readdirSync(DATA).filter((f) => f.startsWith(prefix)).sort();
export async function drop(names) {
  await evalJs('window.__dcm = {}');
  for (const n of names) {
    const b64 = readFileSync(new URL(n, DATA)).toString('base64');
    await evalJs(`(() => { const bin = atob('${b64}'); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) { a[i] = bin.charCodeAt(i); } window.__dcm[${JSON.stringify(n)}] = a; return 1; })()`);
  }
  await evalJs(`(() => { const dt = new DataTransfer(); for (const [n, a] of Object.entries(window.__dcm)) { dt.items.add(new File([a], n)); } document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
}
export const pickSeries = (desc) => evalJs(`(() => { const s = ${H}.series().find((x) => x.desc === ${JSON.stringify(desc)}); s.el.click(); return 1; })()`);
export const redraw = () => evalJs(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1))))`, true);
const results = [];
export function check(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
}
export function done() {
  ws.close();
  process.exit(results.every(Boolean) ? 0 : 1);
}
