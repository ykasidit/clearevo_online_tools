// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): real_scan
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
// The owner's goal on the owner's own CT: "fly through under the brain and see the whole ... coming into the superior
// semicircular" canal. This check flies his temporal-bone series (S7 "IAC Lt cor obl 0.6mm", 494 images, the series
// that holds the left inner ear at 0.3 mm steps) with the DEFAULTS and measures what stands between the eye and the
// bone. It is the evidence on real data for two findings that the phantom checks also show:
//  - fable_d3_r11_slice_wall: See-through, Slice layer at 100 %: the current (middle) coronal slice is a wall beside the
//    flight path and hides a large part of the picture;
//  - fable_d3_r11_cut_swallows: Bone look, "Cut at slice" on (default): the eye's half of the scan is cut away and the
//    flight shows no bone surface at all.
// EXPECTED: mid-flight over the temporal bone, the slice layer hides at most a quarter of the picture, and the Bone
// look draws at least 80 % of the bone the same eye sees with the cut off.
// Data: the owner's own CT, PRIVATE, never in the repo: read from D3_REAL_DIR (the runner links small.zip into its page
// server when the file exists). The check SKIPS (exit 0) when it is not there. Only shares of the picture are
// printed, never pixels. The build takes about a minute through SwiftShader.
import { existsSync } from 'node:fs';
import { H, built, send, until, sleep, click, setLook, flyTo, picture, drawnShare, diffShare, lostShare, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';

const dir = process.env.D3_REAL_DIR || '';
if (!dir || !existsSync(`${dir}/small.zip`)) {
  console.log('SKIP  the real scan (D3_REAL_DIR/small.zip) is not on this machine');
  done();
}
const BASE = `http://127.0.0.1:${process.env.PORT || 8500}`;
await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${BASE}/dicom/?test` });
await until(`!!${H}`);
await evalJs(`localStorage.removeItem('ce_3d'); localStorage.setItem('ce_3d_src', 'this'); localStorage.removeItem('ce_lang'); 1`);
await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}#load=/__data/small.zip` });
const asked = await until(`!!${H} && ${H}.series().length === 1 && !!${H}.v3.msg && ${H}.v3.msg.t === 'v3Remote'`, 60000);
await click('vGo');
const ok = asked && await until(built, 600000);
await sleep(500);
const g = await evalJs(`(() => { const v3 = ${H}.v3, m = v3.grid.m; let lo = Infinity, hi = -Infinity;
  for (let c = 0; c < 8; c++) { const z = m[2] * (c & 1) + m[6] * ((c >> 1) & 1) + m[10] * ((c >> 2) & 1) + m[14]; lo = Math.min(lo, z); hi = Math.max(hi, z); }
  return { lo, hi, radius: v3.grid.radius, idx: ${H}.idx, n: v3.plan.length, look: v3.looks[v3.look].key, opS: v3.opS, cut: v3.cut }; })()`);
check('setup: the series builds; defaults: See-through, Slice 100 %, Cut on, the middle slice', ok && g.look === 'glass' && g.opS === 1 && g.cut, JSON.stringify(g));
console.log(`INFO  the scan is ${(g.hi - g.lo).toFixed(0)} mm tall (patient z ${g.lo.toFixed(0)} to ${g.hi.toFixed(0)}): a flight takes ${((g.hi - g.lo + 0.3 * g.radius) / (0.14 * g.radius)).toFixed(1)} s at ${(0.14 * g.radius).toFixed(0)} mm/s`);
// a third of the way down: over the floor of the skull, above the petrous bone
const z = g.hi - (g.hi - g.lo) / 3;
const flying = await flyTo(z);
const withSlice = await picture();
await click('vSlOn');
await settle();
const noSlice = await picture();
const wall = diffShare(withSlice, noSlice);
check('See-through, defaults, mid-flight: the slice layer hides at most a quarter of the picture', flying && wall <= 0.25, `${(wall * 100).toFixed(0)} % of the picture is the slice wall`);
await setLook('bone');
await settle();
const def = await picture();
await click('vCut');
await settle();
const uncut = await picture();
const lost = lostShare(uncut, def);
check('Bone look, defaults (Slice unticked), mid-flight: at least 80 % of the bone the eye would see is drawn', await evalJs(`!!${H}.v3.fly`) && drawnShare(uncut) > 0.3 && lost <= 0.2,
  `${(lost * 100).toFixed(0)} % of the bone surface seen with the cut off is empty with the cut on (drawn: cut off ${(drawnShare(uncut) * 100).toFixed(0)} %, cut on ${(drawnShare(def) * 100).toFixed(0)} %)`);
await evalJs(`(${H}.v3.fly && document.getElementById('vFly').click(), ${H}.v3.flyTest = 0, 1)`);
await send('Page.navigate', { url: 'about:blank' });   // let the volume go
done();
