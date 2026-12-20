// ClearEvo.com DICOM Viewer - review round 6 (reviewer S): helpers for the sonnet_d3_r6_*.mjs browser checks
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
import './sonnet_d3_r6_env.mjs';
// Runner: test/review/sonnet_d3_r6_run.sh. Data: test/browser/gen_dicom.py's vol_* phantoms (synthetic).
import { connect, DATA, H, built, sleep } from './fable_d3_r1b_lib.mjs';
import { readdirSync } from 'node:fs';
export { H, built, sleep, DATA, connect };
export const volFiles = () => readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
// a fresh page at the given size (opts.zoom = the A+ setting in percent, opts.lang, opts.delay ms per slice,
// opts.wait 'built' | 'building'), the three phantom series dropped, "VOL axial" picked.
export async function session(w, h, mobile, opts = {}) {
  const c = opts.c || await connect();
  const store = {};
  if (opts.lang) store.ce_lang = opts.lang;
  if (opts.zoom) store.ce_zoom = String(opts.zoom);
  await c.load(w, h, mobile, store);
  if (opts.delay) await c.evalJs(`${H}.v3.testDelay = ${opts.delay}`);
  await c.drop(DATA, volFiles());
  await c.until(`${H}.series().length === 3`);
  await c.pickSeries('VOL axial');
  const wait = opts.wait || 'built';
  if (wait === 'built') await c.until(built, 90000);
  if (wait === 'building') await c.until(`${H}.v3.done >= 6 && !!${H}.v3.job`, 60000);
  await sleep(500);
  return c;
}
