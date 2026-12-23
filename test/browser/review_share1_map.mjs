// Bluetooth GNSS live viewer - review_share1: the full map in the viewer offers nothing that acts on the phone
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
//
// Run: node test/browser/review_share1_map.mjs
import { A, view, start, inner, until } from './review_share1_harness.mjs';

const h = await start();
let fails = 0;
const fail = (m) => { console.log(`FAIL: ${m}`); fails++; };
try {
  await h.publish(A, 'gnss', view(13.75, 100.5));
  const p = await h.page();
  if (!(await until(() => inner(p).evaluate(() => document.getElementById('connto').getClientRects().length > 0), 15000))) fail('premise: the phone\'s screen');
  await inner(p).evaluate(() => { document.getElementById('mapopen').click(); });
  if (!(await until(() => inner(p).evaluate(() => document.getElementById('fmzin').getClientRects().length > 0)))) fail('premise: the full map is open');
  await p.waitForTimeout(2500);
  const t = await inner(p).evaluate(() => document.body.innerText);
  if (/Long press the map to move the position/.test(t)) fail('the viewer\'s map says "Long press the map to move the position for a test": a long press does nothing here, and the position is the phone\'s');
} finally { await h.end(); }
if (!fails) console.log('ok: the viewer\'s map offers nothing it cannot do');
process.exit(fails ? 1 : 0);
