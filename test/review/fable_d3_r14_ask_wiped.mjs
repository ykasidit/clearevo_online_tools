// ClearEvo.com DICOM Viewer - review round 14 (reviewer F): the Detail question asked while the scan still builds vanishes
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
// Runner: test/review/fable_d3_r14_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// WHAT IS WRONG: over HTTP (a shared link, the site's own demo) Detail here asks before it reads ("The 3D view reads N
// slices of this scan from the server (about X MB). [Build 3D]", round 13). Detail here works as soon as one slice of
// the whole scan is placed, so a person can tap it while the whole scan is still building (over a link that takes
// minutes on a phone: the owner's S7 is 494 slices, 180 MB). The question then stands over a build that goes on
// reading behind it (its progress bar and Cancel are hidden by the question). When that build ends it clears the
// panel's message (v3Finish -> v3SetMsg(null)) - the question is gone before it was answered, but v3.detailAsk stays
// set. The next tap on Detail here is read as "no" to a question nobody can see: nothing happens, no toast, no
// change on screen. Only the tap after that asks again. The same happens when the build ends in "N slices could not
// be read": that message replaces the question.
// WHO IT HURTS: a patient or doctor on the demo or a shared link who aims and taps Detail here before the progress
// bar is through: a question that disappears while they read it, then a button that does nothing.
// EXPECTED: a question the panel asked stays until it is answered (yes, no, or what it was about is gone); a tap on
// Detail here always shows on screen what it did. (Not asking until the build is done, with words that say so, would
// also do.)
// WHERE: public/dicom/app.js v3Finish / v3Fill (v3SetMsg over a standing v3.detailAsk), $('vDetail').onclick
// (`if (v3.detailAsk) { ...; return; }` with nothing on screen).
// Needs the Range server of the runner (fable_d3_r1b_serve.py: /__data/r1b_vol.zip). Synthetic data.
import { H, send, until, sleep, click, pickSeries, evalJs, check, done } from './fable_d3_r11_lib.mjs';

const BASE = `http://127.0.0.1:${process.env.PORT || 8500}`;
const asked = `(!!${H}.v3.msg && ${H}.v3.msg.t === 'v3Remote' && !document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden)`;
const state = () => evalJs(`({ pending: !!${H}.v3.detailAsk, question: ${asked}, building: !!${H}.v3.job, done: ${H}.v3.done, of: ${H}.v3.plan.length, detail: !!${H}.v3.detail })`);
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${BASE}/dicom/?test` });
await until(`!!${H}`);
await evalJs(`localStorage.removeItem('ce_3d'); localStorage.setItem('ce_3d_src', 'this'); localStorage.removeItem('ce_lang'); 1`);
await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}#load=/__data/r1b_vol.zip` });
let ok = await until(`!!${H} && ${H}.series().length === 3 && !document.getElementById('slice').disabled`, 30000);
await pickSeries('VOL axial');
ok = ok && await until(`!!${H}.cur && ${H}.cur.desc === 'VOL axial' && ${asked}`, 20000);
await evalJs(`(${H}.v3.testDelay = 250, 1)`);   // a slow link: the build takes a while
await click('vGo');
ok = ok && await until(`${H}.v3.done >= 6 && !!${H}.v3.job`, 30000);
await click('vDetail');
await sleep(400);
const mid = await state();
check('premise: Detail here, tapped while the whole scan still builds over HTTP, asks before it reads', ok && mid.building && mid.pending && mid.question && mid.done < mid.of, JSON.stringify(mid));
await evalJs(`(${H}.v3.testDelay = 0, 1)`);
await until(`!${H}.v3.job`, 30000);
await sleep(500);
const end = await state();
check('the build behind the question ends: the question is still there to answer', end.done === end.of && end.pending === end.question && end.question, JSON.stringify(end));
// whatever stands now, one tap on Detail here must show on screen what it did (the question goes, or it comes)
await click('vDetail');
await sleep(500);
const tap = await state();
check('a tap on Detail here after that changes what the screen shows (no dead tap)', tap.question !== end.question || tap.detail, `before ${JSON.stringify(end)} after ${JSON.stringify(tap)}`);
done();
