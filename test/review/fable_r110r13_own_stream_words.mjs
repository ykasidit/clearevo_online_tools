// BatRay by ClearEvo.com - review test (Fable, round 13 of 0.9.110): a viewer phone whose own TV stream died is told that the READER phone failed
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
// W1. Round 12 (V2) made stopTv() say why a stream ended itself: toast T.tvRemoteEnded(tvOffWhy(why)) for
// 'encoder failed' / 'picture stopped' / 'relay dropped it' / 'no TV watching'. Those sentences were written for a
// VIEWER looking at the READER's stream: "the TV stream stopped: the video encoder on the reader phone kept
// failing", "... the reader phone stopped drawing its picture" (EN and TH). stopTv() is also the stop of a stream
// THIS phone makes - a viewer phone that encodes itself because the reader cannot (switched off there, no encoder
// there, offline, an older BatRay: the fallback the feature keeps on purpose). When that viewer's own encoder
// gives up (REBUILD_MAX new encoders in an hour), the viewer's screen blames the reader phone, whose encoder
// never ran. The person then goes to look at the wrong phone. (Before round 12 the toast was "TV stream stopped".)
// Here: reader tab with "viewers may start the TV stream" off + viewer A (fable_r110r5_lib.mjs). A's Start is
// refused ('off'), A makes the stream itself; then A's encoder throws on every frame.
// Control: FAIL=0 (the encoder keeps working, the person stops the stream) passes.
import { openReaderTab, openViewerTab, bridge, checker, sleep } from './fable_r110r5_lib.mjs';

const { check, done } = checker();
const r = await openReaderTab('&n=r13own');
await r.evalJs(`localStorage.setItem('batray_tv_viewers', '0'); 1`);       // the reader does not make streams for viewers
const a = await openViewerTab(r.link, 'A');
const br = bridge(r, [a]);
await br.join(a); await sleep(1500);
// the viewer's encoder: the real one until __encFail, then every encode throws (a phone's hardware encoder that died)
await a.evalJs(`(() => { const E = window.VideoEncoder; window.__encFail = false;
  window.VideoEncoder = class extends E { encode(f, o) { if (window.__encFail) throw new Error('hardware encoder lost'); return super.encode(f, o); } };
  window.__toasts = []; const t = document.getElementById('toast'); new MutationObserver(() => { if (!t.hidden && t.textContent) window.__toasts.push(t.textContent); }).observe(t, { childList: true, characterData: true, subtree: true, attributes: true }); return 1; })()`);
await a.click('tv'); await sleep(300); await a.click('tvStart'); await sleep(6000);
const on = await a.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, remote: n ? n.remote : null, live: !!(n && n.live) }; })()`);
const refused = await a.logs('/the reader cannot make the TV stream \\(off\\) - this phone makes it/');
check('setup: the reader refused and this viewer phone makes the stream itself', on.ui === 'on' && on.remote === false && on.live && refused.length === 1, { on, refused });
const rTv = await r.evalJs(`!!window.__batrayTest.tvState()`);
check('setup: the reader phone runs no encoder and no stream', rTv === false, rTv);
await a.evalJs(`window.__toasts.length = 0; 1`);
if (process.env.FAIL !== '0') await a.evalJs(`window.__encFail = true; 1`); else await a.click('tvStop');
await sleep(12000);                                                         // 5 new encoders (one a frame, 1 fps), then the stream stops itself
const off = await a.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, tv: !!window.__batrayTest.tvState() })`);
const stopLog = await a.logs('/tv: stop \\(/');
check('setup: the viewer\'s own stream ended', off.ui === 'off' && !off.tv && stopLog.length === 1, { off, stopLog });
if (process.env.FAIL !== '0') check('setup: it ended because this phone\'s encoder kept failing', /encoder failed/.test(stopLog[0] || ''), stopLog);
const toasts = await a.evalJs(`[...new Set(window.__toasts)]`);
check('the viewer phone that made the stream is not told that the READER phone\'s encoder failed', !toasts.some((t) => /reader phone/i.test(t)), toasts);
await br.end();
await a.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(500);
await r.close(); await a.close();
done('fable r110r13 own-stream-words test');
