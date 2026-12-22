// ClearEvo.com DICOM Viewer - review round 19 (reviewer Opus): a browser without WebAssembly has no viewer at all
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
// Runner: test/review/opus_d3_r19_run.sh (own Chrome with WebGL on CDP 9520, own page server on 8520).
//
// WHAT IS WRONG. app.js imports vol-logic.js statically, and vol-logic.js instantiates the 3D engine at module load
// (`await WebAssembly.instantiate(bytes)`, then `call('consts')`). In a browser where WebAssembly is switched off (a
// lockdown / no-JIT security mode, a policy, about:config; V8 --jitless) that line throws, the whole module graph fails
// and nothing of app.js runs: no button has its label or its click, a dropped scan does nothing, no word says why.
// Before this branch the 2D viewer opened CT / MRI / ultrasound there (WebAssembly was only ever loaded on the first
// JPEG 2000 slice, and a failure was said for that slice). decodeInstance() also asks the engine for a tag's numbers now
// (dsNums), so every 2D slice needs it.
// WHO IT HURTS. The person who hardened their phone or whose office policy did, opening their own scan: the tool that
// worked last week is a dead page, for a 3D view they never asked for.
// EXPECTED. Without the engine only the 3D is missing (said on the 3D button, as without WebGL 2); the 2D viewer loads
// and shows the slices as before.
// WHERE. public/dicom/vol-logic.js lines 26-28, 62-64 (module load); public/dicom/app.js line 19 and decodeInstance
// (dsNums); v3Unavailable() has no case for it.
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic).
import { send, evalJs, until, sleep, check, done, drop, dataFiles } from './fable_d3_r1a_cdp_lib.mjs';

const BASE = process.env.BASE;
const files = dataFiles('vol_ax_');
// what a person sees after dropping the scan: the 2D overlay line and the slice label (no test hook: it is app.js's own)
async function openScan(wasm) {
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errs = []; addEventListener('error', (e) => __errs.push(e.message)); addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason)));${wasm ? '' : 'delete globalThis.WebAssembly;'}` });
  await send('Page.navigate', { url: `${BASE}/dicom/?test&w=${wasm ? 1 : 0}` });
  await until('document.readyState === "complete"');
  await sleep(1500);
  const has = await evalJs('typeof WebAssembly');
  const label = await evalJs(`document.querySelector('#bZip .lbl').textContent`);
  await drop(files);
  const shown = await until(`/\\/${files.length}$/.test(document.getElementById('sliceLbl').textContent) && /VOL axial/.test(document.getElementById('ovBL').textContent)`, 15000);
  const errs = await evalJs('__errs.slice(0, 2)');
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  return { has, label, shown, slice: await evalJs(`document.getElementById('sliceLbl').textContent`), errs };
}
const a = await openScan(true);
check('premise: with WebAssembly the page loads and a dropped scan is on the slice view', a.has === 'object' && a.label.length > 0 && a.shown, JSON.stringify(a));
const b = await openScan(false);
check('premise: the second page has no WebAssembly', b.has === 'undefined');
check('without WebAssembly the 2D viewer still loads (its buttons have their labels)', b.label.length > 0, JSON.stringify(b));
check('without WebAssembly a dropped scan is still on the slice view', b.shown, JSON.stringify(b));
done();
