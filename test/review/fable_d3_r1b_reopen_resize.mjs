// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): opening a second CD while a slice of the first is still being read: uncaught TypeError from the new resize observer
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
// WHAT IS WRONG: 1.9.0 added `new ResizeObserver(() => { if (frame) render(); }).observe(vp)` so the slice view
// repaints when the 3D panel shows or hides. render() needs `cur`, the observer only checks `frame`. A new open
// sets frame = null and cur = null and hides the 3D panel (v3Reset -> the slice view resizes -> the observer
// will fire); a show() of the FIRST CD that was still reading its slice then finishes, is still "the latest
// show", and sets frame to the old CD's slice (render() inside show() throws on cur.num and is swallowed into the
// status line). The observer then calls render() with frame set and cur null:
//   TypeError: Cannot read properties of null (reading 'num') at render <- ResizeObserver
// uncaught, on every resize until the new CD's first slice is up. The feature's own suite (dicom_3d.mjs, "no page
// errors") failed on this once in three runs here.
// WHO IT HURTS: the patient who gives up on a slow streamed CD and opens the downloaded file instead (the old
// CD's slice is painted into the new open and the page throws); whoever relies on the "no page errors" gate.
// EXPECTED: no uncaught error; nothing of the previous CD is painted after a new open started (the observer and
// show() must both check the open they belong to).
import { readdirSync, readFileSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
await c.load(1440, 900, false);
await c.drop(DATA, vol.filter((f) => f.startsWith('vol_ax_')));
await c.until(`${H}.series().length === 1`);
await c.until(built);
await c.until(`!document.getElementById('slice').disabled`, 20000);
c.errors.length = 0;
// slice 1 of CD one is not in the cache: its read is held until we let go (a slow CD)
await c.evalJs(`(() => { const it = ${H}.cur.instances[0].item, g = it.getBytes; it.getBytes = async (h) => { const b = await g(h); await new Promise((r) => { window.__rel = r; }); return b; };
  const s = document.getElementById('slice'); s.value = '0'; s.dispatchEvent(new Event('input')); return 1; })()`);
await c.until(`typeof window.__rel === 'function'`, 5000);
// CD two is opened (90 files: its header scan takes a moment); the held read of CD one returns right after
await c.evalJs('window.__dcm = {}');
for (const n of vol) {
  const b64 = readFileSync(new URL(n, DATA)).toString('base64');
  await c.evalJs(`(() => { const bin = atob('${b64}'); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) { a[i] = bin.charCodeAt(i); } window.__dcm[${JSON.stringify(n)}] = a; return 1; })()`);
}
await c.evalJs(`(() => { const dt = new DataTransfer(); for (const [n, a] of Object.entries(window.__dcm)) { dt.items.add(new File([a], n)); }
  document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); window.__rel(); return 1; })()`);
await c.until(`${H}.series().length === 3 && !document.getElementById('slice').disabled`, 30000);
await sleep(500);
c.check('no uncaught page error when a second CD is opened while a slice of the first is still being read', c.errors.length === 0, c.errors.map((e) => e.split('\n').slice(0, 3).join(' ')).slice(0, 2).join(' | '));
c.finish();
