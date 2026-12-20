// ClearEvo.com DICOM Viewer - review round 13 (reviewer F): detail_no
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
// WHAT IS WRONG: over HTTP (#load=, Range reads) the panel asks before it reads: "The 3D view reads N slices of this
// scan from the server (about X MB). [Build 3D]"; a yes is for that volume. "Detail here" is a new volume, so it asks
// too - but by then the built whole scan is already thrown away (v3Sync frees it before v3Run asks). The question has
// one button, Build 3D. The only "no" the panel offers is Detail here again ("Tap again for the whole scan"), and that
// reads the WHOLE scan from the server again, at once, with no question (its key was agreed to earlier).
// On the owner's own CT (S7, 494 slices): the question after Detail here is about 192 slices, 70 MB; saying no that
// way starts a 494-slice, 180 MB read (28 MB had left the server 6 s later; two minutes to have the picture back).
// A person who looks at the question and does not want the download pays 2.5 times what was asked for and loses the
// picture they had while they wait.
// WHO IT HURTS: the patient or doctor on mobile data reading a CD from a link - the reason the question exists
// (fable_d3_r1b_remote_ask: "no surprise reads").
// EXPECTED: asking costs nothing. After Detail here, a tap on Detail here again instead of Build 3D leaves the person
// where they were: nothing more is read from the server without a yes (the whole scan is still there, or it is asked
// for like any other read).
// WHERE: public/dicom/app.js $('vDetail').onclick -> v3Sync (v3Free before the question in v3Run), and the pressed
// Detail here -> v3Sync -> v3Run with v3.agreed holding the whole scan's key.
// Needs the Range server of the runner (fable_d3_r1b_serve.py: /__data/r1b_vol.zip, /__stats). Synthetic data.
import { H, built, send, until, sleep, click, pickSeries, evalJs, check, done } from './fable_d3_r11_lib.mjs';

const BASE = `http://127.0.0.1:${process.env.PORT || 8500}`;
const stats = async () => (await fetch(`${BASE}/__stats`)).json();
const asked = `(!!${H}.v3.msg && ${H}.v3.msg.t === 'v3Remote' && !document.getElementById('vGo').hidden)`;
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${BASE}/dicom/?test` });
await until(`!!${H}`);
await evalJs(`localStorage.removeItem('ce_3d'); localStorage.setItem('ce_3d_src', 'this'); localStorage.removeItem('ce_lang'); 1`);
await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}#load=/__data/r1b_vol.zip` });
let ok = await until(`!!${H} && ${H}.series().length === 3 && !document.getElementById('slice').disabled`, 30000);
await pickSeries('VOL axial');
ok = ok && await until(`!!${H}.cur && ${H}.cur.desc === 'VOL axial' && ${asked}`, 20000);
await click('vGo');
ok = ok && await until(built, 60000);
await sleep(600);
check('setup: the streamed scan asks, and after a yes its 3D builds (40 slices)', ok, await evalJs(`JSON.stringify({ plan: ${H}.v3.plan.length, done: ${H}.v3.done })`));
const s0 = await stats();
await click('vDetail');
const q = await until(asked, 10000);
await sleep(500);
const s1 = await stats();
const ask = await evalJs(`({ text: document.getElementById('vMsgTxt').textContent, done: ${H}.v3.done, pressed: document.getElementById('vDetail').getAttribute('aria-pressed') })`);
// (the whole scan may stay on view while it asks: 'read nothing yet' is the bytes)
check('setup: Detail here asks before it reads, with its own numbers, and has read nothing yet', q && s1.bytes - s0.bytes < 20000, JSON.stringify(ask));
// no: the one way the panel offers - Detail here again
await click('vDetail');
await sleep(3000);
const s2 = await stats();
const after = await evalJs(`({ detail: !!${H}.v3.detail, job: !!${H}.v3.job, done: ${H}.v3.done, plan: ${H}.v3.plan.length, asked: ${asked} })`);
check('saying no to the Detail question (Detail here again) reads nothing more from the server without a yes', !after.detail && s2.bytes - s1.bytes < 20000,
  `${s2.bytes - s1.bytes} bytes in ${s2.ranges - s1.ranges} range requests left the server after the no: ${JSON.stringify(after)}`);
await send('Page.navigate', { url: 'about:blank' });
done();
