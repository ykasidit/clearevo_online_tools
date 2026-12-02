// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F12: a cast library that is slow to load is asked for again every 500 ms, loaded twice, and blamed on the Wi-Fi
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
// The same shape as the bug 0.9.109 fixed for the discovery wait, one phase earlier. castFlow's wait() builds its
// arms anew on every 500 ms tick; the loading arm is `() => settled(loadCastSdk(signal))`, so every tick calls
// loadCastSdk() again - each call its own select with a fresh 15 s `late` sleep on the FLOW's signal (not the turn's,
// so the losers are not cancelled: ~40 of them pile up). The first call's 15 s does run out in the background: it
// sets `castSdk.tried = false`, its "cast library did not load" goes to nobody, and the next tick appends a SECOND
// script tag for Google's library while the first is still downloading. At 20 s the sheet ends with "no TV list
// within 20 s - check that the phone is on the TV's Wi-Fi": no TV was looked for, the library never arrived (slow
// mobile data is the case the release is about).
//
// Run (takes ~22 s): CDP=9450 PORT=8450 node test/review/fable_r109_sdk_slow_load.mjs
import { openTab, BASE, sleep } from './fable_cdp.mjs';

const { send, evalJs, check, done } = await openTab();
const FAKE = `
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.includes('/batray/api/tv')) return realFetch(url, init);
    const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if ((init.method || 'GET').toUpperCase() === 'POST') return ok({ tv: 'fakeTvId0000000000000', token: 'tok' });
    return ok({ ok: true, hits: 1, pullAgeS: 1 });
  };
`;
await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
await send('Page.navigate', { url: `${BASE}/batray/?test&r109sdk=1` });
await sleep(2000);
await evalJs(`document.getElementById('demoBtn').click(); 1`); await sleep(2500);
await evalJs(`window.__batrayTest.startTv({ res: '640x360', codecs: ['vp09.00.10.08'] })`);
// Google's script tag is swallowed: the download never ends (no load, no error), as on a stalled mobile link
await evalJs(`(() => { window.__castScripts = 0; const real = document.head.appendChild.bind(document.head); document.head.appendChild = (el) => { if (el.tagName === 'SCRIPT' && /gstatic/.test(el.src)) { window.__castScripts++; return el; } return real(el); }; return 1; })()`);
await evalJs(`document.getElementById('tvCast').click(); 1`);
await sleep(2000);
const early = await evalJs(`({ scripts: window.__castScripts, phase: window.__batrayTest.castFlow().phase })`);
check('the tap loads the library once and the sheet says loading', early.scripts === 1 && early.phase === 'loading', early);
await sleep(19500);                                                          // past the library's own 15 s and the flow's 20 s
const end = await evalJs(`({ scripts: window.__castScripts, flow: window.__batrayTest.castFlow(), hint: document.getElementById('tvCastHint').textContent, log: window.__batrayTest.logLines().filter((l) => /cast:/.test(l)).slice(-4) })`);
check('F12 one tap asks for Google\'s library once, however slow it is', end.scripts === 1, end);
check('F12 a library that did not load is not reported as "no TV list ... check the Wi-Fi"', !end.flow.busy && !/no TV list|Wi-Fi/i.test(end.hint), end);
await evalJs(`window.__batrayTest.stopTv('test')`).catch(() => {});
await done();
