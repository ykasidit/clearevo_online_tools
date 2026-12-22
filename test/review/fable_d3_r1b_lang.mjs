// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): the panel message keeps the old language after a language switch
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
// WHAT IS WRONG: v3Lang() re-labels the 3D controls but not the message box (#vMsgTxt / #vGo) nor the info line:
// "This series is one picture or a clip ...", "3D stopped at N of M slices. [Continue]", the remote
// "reads N slices ... [Build 3D]" prompt and "N series in one view" stay in the language they were written in.
// WHO IT HURTS: the patient who switches to Thai to understand the screen: the one sentence that explains why
// there is no 3D stays in English (every other text of the page switches).
// EXPECTED: a language switch rewrites the panel's message, button and info line.
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
const setLang = (v) => c.evalJs(`(() => { const s = document.getElementById('lang'); s.value = '${v}'; s.dispatchEvent(new Event('change')); return 1; })()`);
const thai = (s) => /[\u0E00-\u0E7F]/.test(s || '');
await c.load(1440, 900, false);
await c.drop(DATA, [...vol, 'us_clip.dcm']);
await c.until(`${H}.series().length === 4`);
await c.until(built);
await c.evalJs(`${H}.series().find((s) => s.modality === 'US').el.click()`);
await c.until(`!document.getElementById('vMsg').hidden`, 5000);
await setLang('th');
await sleep(300);
const m = await c.evalJs(`document.getElementById('vMsgTxt').textContent`);
c.check('Thai chosen: the "not a stack" message is in Thai', thai(m), m);
// stopped build: message + Continue button
await setLang('en');
await c.evalJs(`(() => { const s = ${H}.series().find((x) => x.desc === 'VOL sagittal'); for (const i of s.instances) { const g = i.item.getBytes; i.item.getBytes = async (h) => { await new Promise((r) => setTimeout(r, 120)); return g(h); }; } s.el.click(); return 1; })()`);
await c.until(`${H}.v3.done >= 4`, 20000);
await c.evalJs(`document.getElementById('vCancel').click()`);
await setLang('th');
await sleep(300);
const s = await c.evalJs(`({ msg: document.getElementById('vMsgTxt').textContent, go: document.getElementById('vGo').textContent })`);
c.check('Thai chosen: the stopped message and its Continue button are in Thai', thai(s.msg) && thai(s.go), JSON.stringify(s));
await setLang('en');
c.finish();
