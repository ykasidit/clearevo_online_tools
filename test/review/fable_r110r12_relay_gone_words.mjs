// BatRay by ClearEvo.com - review test (Fable, round 12 of 0.9.110): a stream the relay no longer has is reported as "the video encoder kept failing"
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
// V2. Round 11 (U2) made a 404 on init.mp4 end the stream: tv.js die('the relay no longer has this stream'). The
// app has one answer to any died stream - tvStateSeen(): `if (t.died) void stopTv('encoder failed')` - written when
// only the encoder could end a stream that way. So the reader's log says "tv: stop (encoder failed)" (the line the
// owner reads to tell a phone's codec from the relay), tvOffWhy() turns it into why 'failed', and every viewer is
// told "the TV stream stopped: the video encoder on the reader phone kept failing" (EN and TH) - untrue: the
// encoder worked, the relay dropped the stream. The same wrong words follow die('the picture stopped ...').
// Here: reader tab + viewer A (fable_r110r5_lib.mjs); the reader starts its own stream; the relay then answers 404
// to every upload (the stream is gone there). Control: GONE=0 (the relay keeps the stream) passes.
import { openReaderTab, openViewerTab, bridge, checker, sleep } from './fable_r110r5_lib.mjs';

const { check, done } = checker();
const r = await openReaderTab('&n=r12gone');
const a = await openViewerTab(r.link, 'A');
const br = bridge(r, [a]);
await br.join(a); await sleep(1500);
await r.evalJs(`(() => { const f = window.fetch; window.__gone = false; window.fetch = async (u, i = {}) => {
  const url = String(u), m = (i.method || 'GET').toUpperCase();
  if (window.__gone && m === 'PUT' && url.includes('/batray/api/tv/')) return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  return f(u, i); }; return 1; })()`);
await r.click('tv'); await sleep(300); await r.click('tvStart'); await sleep(5000);
const on = await a.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, by: n ? n.by : null }; })()`);
check('setup: the reader streams and the viewer shows it', on.ui === 'on' && on.by === 'reader', on);
// the viewer's toast, kept as it is said (it hides after 9 s)
await a.evalJs(`(() => { window.__toasts = []; const t = document.getElementById('toast'); new MutationObserver(() => { if (!t.hidden && t.textContent) window.__toasts.push(t.textContent); }).observe(t, { childList: true, characterData: true, subtree: true, attributes: true }); return 1; })()`);
if (process.env.GONE !== '0') await r.evalJs(`window.__gone = true; 1`);
await sleep(6000);
const rs = await r.evalJs(`({ live: !!(window.__batrayTest.tvState() && window.__batrayTest.tvState().live), ui: window.__batrayTest.tvUiState().phase })`);
const died = await r.logs('/the relay no longer has this stream/');
if (process.env.GONE !== '0') check('setup: the reader ended the stream because the relay no longer has it', died.length === 1 && rs.ui === 'off', { died, rs });
const wrongLog = await r.logs('/tv: stop \\(encoder failed\\)/');
check('the reader\'s log does not call it an encoder failure', wrongLog.length === 0, wrongLog);
const toasts = await a.evalJs(`[...new Set(window.__toasts)]`);
check('the viewer is not told that the reader\'s video encoder kept failing', !toasts.some((t) => /encoder/i.test(t)), toasts);
await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.close(); await a.close();
done('fable r110r12 relay-gone-words test');
