// Bluetooth GNSS live viewer - review_share1: a tab the browser froze, back in front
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
// Android freezes a tab in the background and hands it the queued socket messages when it is back in front. The phone
// went out of coverage 30 s ago: its last states, waiting in the queue, are 30 s old and must not read "Live"
// (BatRay met this: live-logic.js staleEnvelope). Run: node test/browser/review_share1_frozen.mjs
import { A, view, start, sleep, until } from './review_share1_harness.mjs';

const h = await start();
let fails = 0;
const fail = (m) => { console.log(`FAIL: ${m}`); fails++; };
try {
  await h.publish(A, 'gnss', view(13.75, 100.5));
  const p = await h.page();
  const status = () => p.evaluate(() => document.getElementById('pstatus').textContent);
  if (!(await until(async () => (await status()) === 'Live'))) fail('premise: live');
  for (let i = 0; i < 3; i++) { await h.publish(A, 'gnss', view(13.75, 100.5)); await sleep(500); }   // ordinary live ones first
  const cdp = await h.ctx.newCDPSession(p);
  await cdp.send('Debugger.enable');
  const had = await p.evaluate(() => window.__btgnssView.devices[0].received);
  // the page's thread stands still (what a freeze does; headless Chrome does not freeze a visible page)
  await cdp.send('Debugger.pause');
  await sleep(500);
  for (let i = 1; i <= 5; i++) { await h.publish(A, 'gnss', view(13.75 + i / 1000, 100.5)); await sleep(200); }
  await sleep(30000);                                              // the phone sends nothing more
  await cdp.send('Debugger.resume');
  if (!(await until(async () => (await p.evaluate(() => window.__btgnssView.devices[0].received)) === had + 5, 3000))) fail(`premise: the queued states came at the wake: ${had} ${await p.evaluate(() => window.__btgnssView.devices[0].received)}`);
  await sleep(1200);
  const s = await status();
  if (s === 'Live') fail('states 30 s old, queued while the tab was frozen, are shown as "Live"');
} finally { await h.end(); }
if (!fails) console.log('ok: queued states are shown with their age');
process.exit(fails ? 1 : 0);
