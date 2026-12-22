// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): a restored WebGL context wipes whatever the panel was telling the person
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
// WHAT IS WRONG: v3GlLost(false) (context restored) calls v3SetMsg(null) unconditionally, and v3GlLost(true)
// overwrites the message box (and hides its button). Whatever the box said before the graphics reset is gone:
//   - "3D stopped at N of M slices. [Continue]" after a Cancel: the Continue button never comes back, the volume
//     stays half built with nothing on screen saying so;
//   - "This series is one picture or a clip ..." : an empty dark panel with no explanation.
//   (the remote CD's "reads N slices ... [Build 3D]" prompt goes the same way: no way left to start the build)
// Phones lose and regain the GL context when the tab goes to the background and returns.
// WHO IT HURTS: the patient - a half-built head with no Continue, or a blank panel; the doctor - a partial volume
// that no longer says it is partial.
// EXPECTED: after the context is restored the panel says what it said before it was lost.
import { readdirSync } from 'node:fs';
import { connect, H, DATA, sleep } from './fable_d3_r1b_lib.mjs';

const c = await connect();
const vol = readdirSync(DATA).filter((f) => f.startsWith('vol_')).sort();
const box = () => c.evalJs(`(() => ({ msg: document.getElementById('vMsg').hidden ? null : document.getElementById('vMsgTxt').textContent, go: !document.getElementById('vMsg').hidden && !document.getElementById('vGo').hidden,
  done: ${H}.v3.done, plan: ${H}.v3.plan.length }))()`);
const loseRestore = async () => {
  await c.evalJs(`(() => { window.__ext = ${H}.v3.vs.gl.getExtension('WEBGL_lose_context'); window.__ext.loseContext(); return 1; })()`);
  await c.until(`${H}.v3.vs.lost === true`, 5000);
  await c.evalJs(`window.__ext.restoreContext()`);
  await c.until(`${H}.v3.vs.lost === false`, 5000);
  await sleep(300);
};

await c.load(1440, 900, false);
await c.drop(DATA, [...vol, 'us_clip.dcm']);
await c.until(`${H}.series().length === 4`);
await c.until(`!${H}.v3.job && ${H}.v3.done > 0`);

// a slow CD: every slice read of the sagittal series takes 120 ms, so Cancel lands mid-build
await c.evalJs(`(() => { const s = ${H}.series().find((x) => x.desc === 'VOL sagittal'); for (const i of s.instances) { const g = i.item.getBytes; i.item.getBytes = async (h) => { await new Promise((r) => setTimeout(r, 120)); return g(h); }; } s.el.click(); return 1; })()`);
await c.until(`${H}.v3.done >= 4`, 20000);
await c.evalJs(`document.getElementById('vCancel').click()`);
const stopped = await box();
c.check('setup: Cancel mid-build leaves "stopped at N of M" with a Continue button', stopped.go && stopped.done > 0 && stopped.done < stopped.plan, JSON.stringify(stopped));
await loseRestore();
const after = await box();
c.check('after the GL context is restored the stopped build still says so and still offers Continue', after.go && after.msg === stopped.msg, JSON.stringify(after));

await c.evalJs(`${H}.series().find((s) => s.modality === 'US').el.click()`);
await c.until(`!document.getElementById('vMsg').hidden`, 5000);
const clip = await box();
await loseRestore();
const clipAfter = await box();
c.check('after the GL context is restored a clip still says why there is no 3D', clipAfter.msg === clip.msg && clip.msg !== null, JSON.stringify({ before: clip.msg, after: clipAfter.msg }));
c.finish();
