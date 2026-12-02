// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): the reader ends the stream a viewer asked for and the viewer is told nothing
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
// G10. A stream a viewer started stops by itself after 3 min without a TV on it (tvIdleDecision); it also ends when
// the reader's person stops it, when its encoder keeps failing, or when another viewer stops it. The reader then
// broadcasts { on: false } with no reason (publishTv() from stopTv; `why` travels only with an answer to a request).
// On the viewer remoteTvOff() writes a log line, lifts the toolbar button and removes the stream's part of the card:
// no toast, no word on the card, no reason. The person who pressed Start, walked to the TV, switched its input and
// joined its Wi-Fi comes back to Step 1 as if nothing had been started; nowhere on the viewer's card (EN or TH) is
// the 3 min rule mentioned either. Every other end of a flow in this app says so (T.tvStopped, T.shareStopped).
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=silentend');
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(500);
const nonce = (await c.evalJs(`window.__reqs()`))[0].nonce;
const on = (x) => `{ on: true, id: 'viewerAsked0000000000', by: 'viewer', segs: 0, queue: 0, dropped: 0, episodes: 0, error: '', ${x} }`;
await c.evalJs(`window.__tvMsg(${on(`nonce: ''`)})`); await c.evalJs(`window.__tvMsg(${on(`nonce: '${nonce}', why: ''`)})`); await sleep(600);
const a = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, liveHidden: document.getElementById('tvLive').hidden })`);
c.check('setup: the reader makes the stream this viewer asked for', a.ui === 'on' && !a.liveHidden, a);
await sleep(9500);                                                           // the start's own toast is gone
await c.evalJs(`document.getElementById('toast').textContent = ''; 1`);
// three minutes without a TV: the reader stops the stream and says so to the room, as stopTv() does
await c.evalJs(`window.__tvMsg({ on: false, id: null, by: null, segs: 0, queue: 0, dropped: 0, episodes: 0, error: '', nonce: '', why: '' })`); await sleep(700);
const b = await c.evalJs(`(() => { const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const words = [...document.querySelectorAll('#toast, #tvPanel .tvnote, #tvPanel .note, #status')].filter((e) => shown(e) && /stream (was |has |is )?(stopped|ended|over)|no TV .* 3 min|หยุดสตรีมทีวีแล้ว|สตรีมทีวี(หยุด|จบ)/i.test(e.textContent)).map((e) => e.textContent.slice(0, 120));
  return { ui: window.__batrayTest.tvUiState().phase, liveHidden: document.getElementById('tvLive').hidden, toast: document.getElementById('toast').textContent, words }; })()`);
c.check('setup: the card follows (the stream part is gone)', b.ui === 'off' && b.liveHidden, b);
c.check('the viewer is told that the TV stream ended (a toast or a line on the card)', b.toast.length > 0 || b.words.length > 0, b);
c.done('fable r110r3 silent-end test');
