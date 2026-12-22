// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): shared CDP harness for the fable_d3_r1b_*.mjs checks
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
// Runner: test/review/fable_d3_r1b_run.sh (own Chrome with WebGL on CDP 9460, own page server on 8460).
// Data: test/browser/gen_dicom.py's phantoms plus the few made by fable_d3_r1b_gen.py (synthetic, no patient data).
import { readFileSync } from 'node:fs';

export const BASE = process.env.BASE || 'http://127.0.0.1:8460';
const CDP = process.env.CDP || '9460';
export const H = 'window.__dicom3d';
export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map(), errors = [];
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
  const send = (method, params = {}) => new Promise((ok, err) => {
    const i = ++id;
    pending.set(i, { ok, err });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  await new Promise((ok) => { ws.onopen = ok; });
  await send('Runtime.enable');
  await send('Page.enable');
  const evalJs = async (expr, awaitP = false) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: awaitP, returnByValue: true });
    if (r.exceptionDetails)
      throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
    return r.result.value;
  };
  async function until(expr, ms = 60000) {
    const t0 = Date.now();
    for (;;) {
      if (await evalJs(expr))
        return true;
      if (Date.now() - t0 > ms)
        return false;
      await sleep(100);
    }
  }
  // a fresh page with the 3D settings at their defaults (or the given localStorage values)
  async function load(width, height, mobile, store = {}, hash = '') {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await send('Page.navigate', { url: `${BASE}/dicom/?test` });
    await until(`!!${H}`);
    await evalJs(`(() => { for (const k of ['ce_3d', 'ce_3d_src', 'ce_lang', 'ce_zoom', 'ce_mode']) localStorage.removeItem(k);
      for (const [k, v] of Object.entries(${JSON.stringify(store)})) localStorage.setItem(k, v); return 1; })()`);
    await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}${hash}` });
    await until(`!!${H} && !!document.getElementById('b3d')`);
  }
  // hand files to the page as a drop (dir: URL of the folder holding them)
  async function drop(dir, names) {
    await evalJs('window.__dcm = {}');
    for (const n of names) {
      const b64 = readFileSync(new URL(n, dir)).toString('base64');
      await evalJs(`(() => { const bin = atob('${b64}'); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) { a[i] = bin.charCodeAt(i); } window.__dcm[${JSON.stringify(n)}] = a; return 1; })()`);
    }
    await evalJs(`(() => { const dt = new DataTransfer(); for (const [n, a] of Object.entries(window.__dcm)) { dt.items.add(new File([a], n)); } document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
  }
  const results = [];
  const check = (name, ok, detail) => {
    results.push({ name, ok: !!ok });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
  };
  const finish = () => {
    ws.close();
    const bad = results.filter((r) => !r.ok).length;
    console.log(`${results.length - bad}/${results.length} passed`);
    process.exit(bad ? 1 : 0);
  };
  const pickSeries = (desc) => evalJs(`(() => { const s = ${H}.series().find((x) => x.desc === ${JSON.stringify(desc)}); s.el.click(); return 1; })()`);
  const redraw = () => evalJs(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1))))`, true);
  return { send, evalJs, until, load, drop, check, finish, pickSeries, redraw, errors };
}
export const built = `(${H}.v3.grid && !${H}.v3.job && ${H}.v3.plan.length > 0 && ${H}.v3.done === ${H}.v3.plan.length)`;
export const DATA = new URL('../browser/data/', import.meta.url);
