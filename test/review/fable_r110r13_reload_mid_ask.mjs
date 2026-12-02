// BatRay by ClearEvo.com - review test (Fable, round 13 of 0.9.110): a viewer page reloaded while its Start is being answered can never stop the stream it started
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
// W2. A viewer keeps the nonce of its last start request in sessionStorage (`batray_tv_start`, "kept over a reload",
// round 5) so that the reader's answer to it - `started` + that nonce - still makes this tab the stream's owner after
// a reload. Since round 12 (V1) that answer goes to the asking SOCKET only and is not retained. A page reloaded
// between its Start tap and the answer (the reader needs seconds: codec probes + POST /tv on its uplink; the card
// says "asking the reader phone ... up to 20 s" - a person who thinks it hangs reloads) has a new socket: the answer
// is gone with the old one, and what the room replays is the plain "on" (no nonce). The reloaded tab shows the
// stream it asked for, but tvMine is empty and `maybe` (round 5, K1) lives only in the ask that the reload ended:
// Stop / Close says "another viewer tab or phone asked for this TV stream" and sends nothing. Untrue, and the person
// who started the stream cannot stop it (it runs while a TV is on it; someone must walk to the reader).
// The reader would stop for this tab: tvReqS.startNonce is the nonce the tab still holds in batray_tv_start.
// Here: real reader tab + viewer A (fable_r110r5_lib.mjs); the relay names a socket, so the reloaded page is "A2".
// Control: RELOAD=0 (no reload) passes.
import { openReaderTab, openViewerTab, bridge, checker, sleep } from './fable_r110r5_lib.mjs';

const { check, done } = checker();
const r = await openReaderTab('&n=r13reload');
const a = await openViewerTab(r.link, 'A');
const viewers = [a];
const br = bridge(r, viewers);
await br.join(a); await sleep(1500);
const tvOf = (c) => c.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, id: n ? n.id : null, by: n ? n.by : null, live: !!(n && n.live), start: sessionStorage.getItem('batray_tv_start'), mine: sessionStorage.getItem('batray_tv_mine') }; })()`);
await r.evalJs(`window.__tvPostMs = 3000; 1`);                              // the relay takes 3 s to make the stream (a slow uplink)
await a.click('tv'); await sleep(300); await a.click('tvStart'); await sleep(800);
const asked = await r.logs('/a viewer asked to start the TV stream -> start/');
check('setup: the reader starts the stream this viewer asked for', asked.length === 1, asked);
if (process.env.RELOAD !== '0') {
  a.name = 'gone';                                                          // the old socket: whatever is addressed to it reaches nobody
  // sessionStorage survives a reload in a browser; the harness's fake relay wipes these two keys at every new
  // document (a fresh tab for each test), so the reload puts back what the tab held
  const held = await a.evalJs(`JSON.stringify({ start: sessionStorage.getItem('batray_tv_start'), mine: sessionStorage.getItem('batray_tv_mine') })`);
  await a.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const h = ${held}; if (h.start) sessionStorage.setItem('batray_tv_start', h.start); if (h.mine) sessionStorage.setItem('batray_tv_mine', h.mine); })();` });
  await a.send('Page.reload'); await sleep(2500);
  a.name = 'A2';                                                            // the reloaded page's socket is a new one for the relay
  await br.join(a);
}
await sleep(6000);
const r1 = await tvOf(r), a1 = await tvOf(a);
check('setup: the reader made the stream for the viewer', r1.live && r1.by === 'viewer', r1);
check('setup: the tab that asked shows it and still holds its start\'s nonce', a1.ui === 'on' && a1.id === r1.id && !!a1.start, a1);
const rNonce = await r.evalJs(`window.__batrayTest.tvReq().startNonce`);
check('setup: that nonce is the one the reader would stop for', rNonce === a1.start, { reader: rNonce, viewer: a1.start });
await a.click('tvStop'); await sleep(3000);                                // the person who started it stops it
const r2 = await tvOf(r), aLog = await a.logs('/tv: (another viewer|asked the reader to stop|the reader stopped|the reader says)/');
check('Stop on the tab that started the stream stops it on the reader', !r2.live && r2.ui === 'off', { reader: r2, viewerLog: aLog.map((l) => l.slice(14)) });
const toast = await a.evalJs(`document.getElementById('toast').textContent`);
check('the person who started it is not told that another viewer did', !/another viewer/.test(toast), toast);
await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.close(); await a.close();
done('fable r110r13 reload-mid-ask test');
