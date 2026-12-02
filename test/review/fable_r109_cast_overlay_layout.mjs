// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F8: the Cast icon "on the preview" sits beside the picture, not on it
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
// `.tvbox` is an inline-block with max-width:100% around a picture whose width is min(100%, 360px): a percentage
// inside a shrink-to-fit box, so the box takes the whole row (446 px at a 500 px window, 642 px at 1440) while the
// picture stays 362 px. The overlay icon is pinned to the BOX's right edge: 84 px to the right of the picture on the
// phone layout, 280 px away in empty space on desktop. Only on a screen about 410-420 px wide (the owner's phone)
// do box and picture coincide - which is where it covered the clock that 0.9.109 moved. Both house form factors.
//
// Run: chrome --headless=new --remote-debugging-port=9450 ..., python3 test/browser/serve.py 8450 public,
// then CDP=9450 PORT=8450 node test/review/fable_r109_cast_overlay_layout.mjs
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
for (const [w, h] of [[500, 900], [1440, 900]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await send('Page.navigate', { url: `${BASE}/batray/?test&r109lay=${w}` });
  await sleep(2000);
  await evalJs(`document.getElementById('demoBtn').click(); 1`); await sleep(2500);
  await evalJs(`window.__batrayTest.startTv({ res: '640x360', codecs: ['vp09.00.10.08'] })`);
  await sleep(1500);
  const r = await evalJs(`(() => {
    const pic = [document.getElementById('tvLocal'), document.getElementById('tvVideo')].find((e) => !e.hidden).getBoundingClientRect();
    const ic = document.getElementById('tvCastOverlay').getBoundingClientRect(), p = document.getElementById('tvPanel').getBoundingClientRect();
    return { picture: [Math.round(pic.left), Math.round(pic.right), Math.round(pic.top), Math.round(pic.bottom)], icon: [Math.round(ic.left), Math.round(ic.right), Math.round(ic.top), Math.round(ic.bottom)], panel: [Math.round(p.left), Math.round(p.right)], docW: document.documentElement.scrollWidth, winW: innerWidth };
  })()`);
  check(`${w}x${h}: the TV panel does not scroll sideways`, r.docW <= r.winW, r);
  check(`F8 ${w}x${h}: the overlay Cast icon lies on the preview picture (inside its rectangle)`, r.icon[0] >= r.picture[0] && r.icon[1] <= r.picture[1] && r.icon[2] >= r.picture[2] && r.icon[3] <= r.picture[3], r);
  await evalJs(`window.__batrayTest.stopTv('test')`); await sleep(400);
}
await done();
