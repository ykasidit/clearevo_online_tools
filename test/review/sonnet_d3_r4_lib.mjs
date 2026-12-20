// ClearEvo.com DICOM Viewer - review round 4 (reviewer S): helpers for the sonnet_d3_r4_*.mjs browser checks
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
// Runner: test/review/sonnet_d3_r4_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
// Data: test/browser/gen_dicom.py's vol_* phantoms (synthetic, no patient data).
import './sonnet_d3_r4_env.mjs';
import { readdirSync } from 'node:fs';
import { connect, DATA, H, built, sleep } from './fable_d3_r1b_lib.mjs';
export { H, built, sleep, DATA, connect };
export const volFiles = () => readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
// a fresh page at the given size, the three phantom series dropped, "VOL axial" picked.
// opts: c (a connection to reuse), lang ('en' | 'th'), delay (ms per slice, a slow link), wait ('built' | 'building' | 'none')
export async function session(w, h, mobile, opts = {}) {
  const c = opts.c || await connect();
  await c.load(w, h, mobile, opts.lang ? { ce_lang: opts.lang } : {});
  if (opts.delay) await c.evalJs(`${H}.v3.testDelay = ${opts.delay}`);
  if (opts.before) await opts.before(c);
  await c.drop(DATA, volFiles());
  await c.until(`${H}.series().length === 3`);
  await c.pickSeries('VOL axial');
  const wait = opts.wait || 'built';
  if (wait === 'built') await c.until(built, 90000);
  if (wait === 'building') await c.until(`${H}.v3.done >= 6 && !!${H}.v3.job`, 60000);
  await sleep(500);
  return c;
}
