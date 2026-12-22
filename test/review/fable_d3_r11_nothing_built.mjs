// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): nothing_built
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
// WHAT IS WRONG: over HTTP (a shared link, the site's own demo) the panel first asks "The 3D view reads N slices of
// this scan from the server ... Build 3D". Nothing is built yet, the picture is empty. The Fly down button is there
// and enabled; a tap starts a flight through the empty box: the button turns to "Stop flying", the eye flies for ten
// seconds over a blank picture and ends below the scan, while the question still stands. The button already has the
// answer for this ("Nothing to show yet", v3NothingYet), but only checks that a grid and a camera exist - they do, from
// the moment the plan is made. The same holds after Cancel at 0 slices.
// EXPECTED: with no slice of the volume built, Fly down starts no flight (it says there is nothing yet, as it does
// before the plan).
// WHERE: public/dicom/app.js $('vFly').onclick: `if (!v3.grid || !v3.cam) { toast(T.v3NothingYet); return; }`.
// Data: r1b_vol.zip (the phantom as one zip, fable_d3_r1b_gen.py) read through the page server's Range path.
import { H, send, until, click, sleep, evalJs, check, done } from './fable_d3_r11_lib.mjs';

const BASE = `http://127.0.0.1:${process.env.PORT || 8500}`;
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${BASE}/dicom/?test` });
await until(`!!${H}`);
await evalJs(`localStorage.removeItem('ce_3d'); localStorage.setItem('ce_3d_src', 'this'); localStorage.removeItem('ce_lang'); 1`);
await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}#load=/__data/r1b_vol.zip` });
const asked = await until(`!!${H} && ${H}.series().length === 3 && !!${H}.v3.msg && ${H}.v3.msg.t === 'v3Remote'`, 30000);
await sleep(400);
const pre = await evalJs(`({ done: ${H}.v3.done, job: !!${H}.v3.job, msg: document.getElementById('vMsg').textContent, shown: document.getElementById('vFly').getClientRects().length > 0 })`);
check('premise: the panel asks before reading, nothing is built, the Fly down button is on screen', asked && pre.done === 0 && !pre.job && pre.shown, JSON.stringify(pre));
await click('vFly');
await sleep(1200);
const s = await evalJs(`({ fly: !!${H}.v3.fly, btn: document.getElementById('vFly').textContent, pressed: document.getElementById('vFly').getAttribute('aria-pressed'), done: ${H}.v3.done })`);
check('with nothing built, Fly down starts no flight', !s.fly && s.pressed === 'false', JSON.stringify(s));
await evalJs(`(${H}.v3.fly && document.getElementById('vFly').click(), 1)`);
done();
