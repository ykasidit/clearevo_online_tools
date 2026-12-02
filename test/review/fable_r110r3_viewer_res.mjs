// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): the resolution a viewer picks is ignored when the reader makes the stream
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
// G9. The TV card on a viewer offers "resolution" (720p / 1080p) next to Start, as on the reader. Step 1 on a viewer
// sends the reader { act: 'start', nonce } - no resolution - and the reader starts with ITS OWN last setting
// (startTv: opts.res || $('tvRes').dataset.value, 1080p by default). A viewer that picks 720p (the owner's report was
// heat and 5G load at 1080p) gets the reader's 1080p stream; nothing on the card says the choice only applies when
// this phone makes the stream itself. Either the request carries the choice, or the control must not be offered as
// if it applied.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=viewerres');
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
// the person picks 720p in the sheet
await c.evalJs(`document.getElementById('tvRes').click(); 1`); await sleep(500);
const picked = await c.evalJs(`(() => { const b = [...document.querySelectorAll('#sheet button, #sheetActions button, .sheet button')].find((x) => /720/.test(x.textContent)); if (b) b.click(); return !!b; })()`); await sleep(500);
const before = await c.evalJs(`(() => { const r = document.getElementById('tvRes'), box = r.getBoundingClientRect(); return { value: r.dataset.value, offered: box.width > 0 && !r.disabled, card: document.getElementById('tvPanel').textContent }; })()`);
c.check('setup: the viewer\'s card offers the resolution and 720p is picked', picked && before.value === '1280x720', { picked, value: before.value });
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(800);
const reqs = await c.evalJs(`window.__reqs()`);
const carried = reqs.some((r) => r.act === 'start' && /720/.test(JSON.stringify(r)));
c.check('setup: the reader is asked', reqs.some((r) => r.act === 'start'), reqs);
c.check('the choice reaches the reader, or the card does not offer it as if it applied to the reader\'s stream', carried || !before.offered, { reqs, offered: before.offered });
await c.evalJs(`document.getElementById('tv').click(); localStorage.removeItem('batray_tv_res'); 1`); await sleep(300);   // cancel; the setting is global
c.done('fable r110r3 viewer-res test');
