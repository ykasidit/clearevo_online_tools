// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): the words for the ask ("asking the reader phone...") are written into a hidden element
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
// G4. A viewer's Step 1 asks the reader and waits up to 20 s for its answer (TV_ANSWER_MS). startTvViaReader writes
// T.tvAskingReader ("asking the reader phone to make the TV stream (up to 20 s)...") into #tvStat - which lives inside
// #tvLive - and hides #tvLive in the same statement (renderTvButtons had hidden it already: phase 'starting'). For
// up to 20 s the person sees a greyed Start button and nothing else in the card: no word that the reader was asked,
// nor for how long. The string exists in EN and TH and is never on screen.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=askwords');
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(800);          // the reader does not answer yet
const st = await c.evalJs(`(() => {
  const seen = [...document.querySelectorAll('#tvPanel *, #status, #toast')].filter((e) => /asking the reader phone/i.test(e.textContent) && e.children.length === 0);
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  return { ui: window.__batrayTest.tvUiState().phase, asked: window.__wsSent.filter((m) => m.type === 'req').length, holders: seen.map((e) => e.id || e.tagName), visible: seen.some(shown), statText: document.getElementById('tvStat').textContent, liveHidden: document.getElementById('tvLive').hidden };
})()`);
c.check('setup: the request went to the reader and the ask is waiting', st.ui === 'starting' && st.asked === 1, st);
c.check('while the reader is asked (up to 20 s), the card says so somewhere the person can see', st.visible, st);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);              // cancel
c.done('fable r110r3 ask-words test');
