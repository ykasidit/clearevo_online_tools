// ClearEvo.com DICOM Viewer - review round 3 (reviewer S): the polite live region of the build progress changes dozens of times a second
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
// WHAT IS WRONG: #vProg is role=status aria-live=polite and v3Fill rewrites its text (v3SetProg) after EVERY placed slice:
// "Building 3D: N of M slices". A real build places 20 slices a second (494 slices in 23 s on the owner's CD), so a screen
// reader is handed ~20 announcements a second, queued behind each other; the person using one hears a stream of numbers
// for the length of the build and misses the one message that matters (the Continue prompt or the end).
// EXPECTED: the live text changes at most about once or twice a second (the bar may still move every slice).
// WHERE: app.js v3SetProg (textContent on every call) called from v3Fill's reader loop.
import { session, H } from './sonnet_d3_r3_lib.mjs';

const c = await session(1440, 900, false, {
  wait: 'none',
  before: (cc) => cc.evalJs(`(() => { window.__mut = []; new MutationObserver(() => window.__mut.push(performance.now())).observe(document.getElementById('vProgTxt'), { childList: true, characterData: true, subtree: true }); return 1; })()`),
});
await c.until(`${H}.v3.grid && !${H}.v3.job && ${H}.v3.done === ${H}.v3.plan.length && ${H}.v3.plan.length > 0`, 90000);
const m = await c.evalJs('window.__mut');
const secs = (m[m.length - 1] - m[0]) / 1000;
c.check('the live progress text changes at most twice a second during a build', m.length <= 2 * Math.ceil(secs) + 1, `${m.length} changes in ${secs.toFixed(2)} s`);
c.finish();
