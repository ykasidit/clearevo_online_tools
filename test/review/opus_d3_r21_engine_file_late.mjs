// ClearEvo.com DICOM Viewer - review round 21 (reviewer Opus, the merge): the slice view waits for the 3D engine's file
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
// Runner: test/review/opus_d3_r21_run.sh (own Chrome with WebGL on CDP 9560, own page server on 8560).
//
// WHAT IS WRONG. app.js imports vol-logic.js statically, vol-logic.js imports vol-logic-wasm-bytes.js statically
// (704 KB, 263 KB gzipped: seven tenths of what the page now transfers) and then awaits its instantiation at the top
// level. Nothing of app.js runs until that file is in: the page is painted (0.2 s) but its buttons have no words and no
// clicks, and a scan dropped on it is not taken (the browser's own drop action gets it). When the file does not come at
// all (the connection drops or stalls on the largest file, a filter refuses it) the slice view is a dead page for good
// and nothing says why. Round 19 made the page survive an engine that cannot START; one that does not ARRIVE still
// kills it. Measured (gzip, CDP throttling), when the buttons work, 19fb77c -> ce57520:
//   1.5 Mbit/s, 150 ms: 0.8 s -> 2.6 s;  400 kbit/s, 400 ms: 2.4 s -> 8.7 s;  no throttle: 0.12 s -> 0.15 s.
// WHO IT HURTS. The person on a weak phone or hospital connection opening their own scan: master's viewer worked there
// with 72 KB, this one is dead for seconds, or for good, for a 3D view they have not asked for.
// EXPECTED. CLAUDE.md, "The 2D viewer never needs the engine": the slice view starts without waiting for the file; the 3D
// follows when it is there, and when it cannot be had only the 3D is missing, said on its button.
// WHERE. public/dicom/vol-logic.js line 21 (static import of the bytes) and the top-level await below it;
// public/dicom/app.js line 19; v3Unavailable() / v3Sync() have no "still loading".
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic).
import { send, evalJs, until, check, done, drop, dataFiles } from './fable_d3_r1a_cdp_lib.mjs';

const BASE = process.env.BASE;
const files = dataFiles('vol_ax_');
const LABEL = `document.querySelector('#bZip .lbl')?.textContent || ''`;
// how: null = the file comes; 'held' = it is asked for and no answer comes; 'lost' = the request fails
async function openScan(how) {
  if (how === 'held') await send('Fetch.enable', { patterns: [{ urlPattern: '*/vol-logic-wasm*' }] });
  if (how === 'lost') await send('Network.setBlockedURLs', { urls: ['*/vol-logic-wasm*'] });
  void send('Page.navigate', { url: `${BASE}/dicom/?test&how=${how}` });
  await until(`location.search.includes('how=${how}') && !!document.getElementById('b3d')`);
  const live = await until(`${LABEL} !== ''`, 10000);
  let shown = false;
  if (live) {
    await drop(files);
    shown = await until(`/\\/${files.length}$/.test(document.getElementById('sliceLbl').textContent) && /VOL axial/.test(document.getElementById('ovBL').textContent)`, 15000);
  }
  return { live, shown };
}
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
const a = await openScan(null);
check('premise: with the engine file the page starts and a dropped scan is on the slice view', a.live && a.shown, JSON.stringify(a));
const b = await openScan('held');
check('the engine file is still on its way: the page starts (its buttons have their words) and shows a dropped scan', b.live && b.shown, JSON.stringify(b));
await send('Fetch.disable');   // the held request goes on
check('... and the 3D follows when the file is there', await until(`!!window.__dicom3d && window.__dicom3d.v3.done > 0`, 20000) || !b.live);
const c = await openScan('lost');
check('the engine file cannot be had: the page starts and shows a dropped scan', c.live && c.shown, JSON.stringify(c));
await send('Network.setBlockedURLs', { urls: [] });
done();
