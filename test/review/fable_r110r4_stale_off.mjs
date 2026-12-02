// BatRay by ClearEvo.com - review test (Fable, round 4 of 0.9.110): back after over 75 s, the reader's own "off" (with its reason) is taken for silence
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
// H2. Round 3's G10 fix: the reader's "off" carries why ('idle', 'reader', 'viewer', 'failed') and the viewer shows
// it. But tvInfoSeen() runs every `tv` message through the staleness rule made for an "on" message (a stream whose
// reader went silent): a retained "off" older than 75 s is rewritten to { on: false } and handed to remoteTvOff()
// with said = null. The feature's own use is "start / cast, then leave the tab or lock the phone": the viewer that
// asked comes back more than 75 s after the reader ended the stream (the 3 min rule, a stop on the reader, a failed
// encoder) and gets the retained off on the join - the card closes with no toast and no reason, and the log line
// says "no word from the reader for over a minute" although the reader's own word, with its reason, is in the
// message being handled. An "off" is never stale: it is the newest thing the reader said.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const AGO = +(process.env.AGO_MS || 240000);                                  // control: AGO_MS=20000 passes
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=r4staleoff');
const ID = 'viewerAsked0000000000';
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`); await sleep(500);
const nonce = (await c.evalJs(`window.__reqs()`))[0].nonce;
await c.evalJs(`window.__tvMsg({ on: true, id: '${ID}', by: 'viewer', segs: 0, queue: 0, dropped: 0, episodes: 0, error: '', nonce: '${nonce}', why: '' })`); await sleep(600);
const a = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, liveHidden: document.getElementById('tvLive').hidden })`);
c.check('setup: the reader makes the stream this viewer asked for', a.ui === 'on' && !a.liveHidden, a);
await sleep(9500); await c.evalJs(`document.getElementById('toast').textContent = ''; 1`);   // the start's own toast is gone
// the phone is locked: Chrome freezes the page and the viewer leaves the room; minutes later it is back and the
// relay's retained set on the join holds the reader's "off - no TV was on it for 3 min", said AGO ms ago
await c.evalJs(`window.dispatchEvent(new Event('freeze')); document.dispatchEvent(new Event('freeze')); 1`); await sleep(300);
await c.evalJs(`document.dispatchEvent(new Event('resume')); window.dispatchEvent(new Event('resume')); 1`); await sleep(1500);
const n0 = await c.evalJs(`window.__batrayTest.logLines().length`);
await c.evalJs(`(async () => { const s = window.__sock(/role=view/); s.push({ type: 'status', viewers: 1, live: true });
  s.push({ type: 'd', slot: 'tv', ago: ${AGO}, b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now() - ${AGO}, v: { on: false, id: null, by: null, segs: 0, queue: 0, dropped: 0, episodes: 0, error: '', nonce: '', why: 'idle' } }) }); return 1; })()`);
await sleep(800);
const b = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, toast: document.getElementById('toast').textContent,
  lines: window.__batrayTest.logLines().slice(${n0}).filter((l) => /reader's TV stream ended/.test(l)).map((l) => l.slice(-110)) })`);
c.check('setup: the card follows the retained off (the stream part is gone)', b.ui === 'off' && b.lines.length === 1, b);
c.check('the viewer is told why the stream it asked for ended (the reader said: no TV for 3 min)', /3 min/.test(b.toast), b.toast);
c.check('the log does not say "no word from the reader" about a stream the reader itself ended', !b.lines.some((l) => /no word from the reader/.test(l)), b.lines);
c.done('fable r110r4 stale-off test');
