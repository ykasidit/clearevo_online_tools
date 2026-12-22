// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): a browser without WebGL 2 loses half the slice view to a panel that can never draw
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
// WHAT IS WRONG: where canvas.getContext('webgl2') gives nothing (older iPhones / Android WebViews, WebGL
// switched off or blocklisted), v3Sync() writes "The 3D view needs WebGL 2, which this browser does not offer."
// into the panel - and the panel, on by default, keeps half of the image area on every CD and every series for
// that sentence. The person has to find the 3D toolbar button to get the 1.8.0 slice view back.
// WHO IT HURTS: the patient on an old phone: the slice view is 189 px high instead of 379 px (360x740).
// EXPECTED: without WebGL 2 the panel does not take room from the slice view (say it once - a toast, the 3D
// button's title - and stay folded).
import { readdirSync } from 'node:fs';
import { connect, H, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_ax_')).sort();
const size = () => c.evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()`);
const { identifier } = await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const g = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t === 'webgl2' ? null : g.call(this, t, ...a); }; })()` });
await c.load(360, 740, true);
await c.drop(DATA, vol);
await c.until(`${H}.series().length === 1 && ${H}.frame && !document.getElementById('slice').disabled`, 20000);
await sleep(500);
const on = await size();
const msg = await c.evalJs(`document.getElementById('vol3d').hidden ? '(panel hidden)' : document.getElementById('vMsgTxt').textContent`);
await c.evalJs(`document.getElementById('b3d').click()`);
await sleep(400);
const off = await size();
await c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
c.check('phone 360x740 without WebGL 2: the slice view keeps (nearly) its whole area by default', on.w * on.h >= 0.9 * off.w * off.h, `slice view ${on.w}x${on.h} px with the default (panel: "${msg}"), ${off.w}x${off.h} px with 3D off`);
c.finish();
