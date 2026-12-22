// ClearEvo.com DICOM Viewer - review round 11 (reviewer F): phone_button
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
// WHAT IS WRONG: on a phone the panel's controls are one row that scrolls sideways (#vol3d.tight #vCtl, no scrollbar on
// a phone). Fly down was added near its end, after the two layer ticks with their sliders, two selects and the level
// slider: on a 390 x 844 and a 360 x 740 phone the button starts hundreds of pixels beyond the panel's right edge.
// Nothing on screen says it exists: the usage hint is hidden on a short panel and does not name it. The viewer is for
// patients on a phone, and the fly-through is what the owner asked for; a person who does not happen to swipe the
// control row never finds it. (Round 3 took the same view of the two layer ticks: they had to be on screen.)
// EXPECTED: on a phone the Fly down button is on screen without scrolling the control row sideways.
// WHERE: public/dicom/index.html #vCtl (the order of its children; #vol3d.tight #vCtl{flex-wrap:nowrap;overflow-x:auto}).
import { H, built, drop, dataFiles, until, pickSeries, send, sleep, evalJs, check, done } from './fable_d3_r11_lib.mjs';

const BASE = `http://127.0.0.1:${process.env.PORT || 8500}`;
for (const [w, h, lang] of [[390, 844, 'en'], [360, 740, 'th']]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: `${BASE}/dicom/?test` });
  await until(`!!${H}`);
  await evalJs(`localStorage.removeItem('ce_3d'); localStorage.setItem('ce_3d_src', 'this'); localStorage.setItem('ce_lang', '${lang}'); 1`);
  await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}` });
  await until(`!!${H} && !!document.getElementById('b3d')`);
  await drop(dataFiles('vol_'));
  await until(`${H}.series().length === 3`);
  await pickSeries('VOL axial');
  const ok = await until(built, 90000);
  await sleep(600);
  const r = await evalJs(`(() => { const p = document.getElementById('vol3d').getBoundingClientRect(), b = document.getElementById('vFly').getBoundingClientRect(), c = document.getElementById('vCtl');
    return { panel: [Math.round(p.left), Math.round(p.right)], fly: [Math.round(b.left), Math.round(b.right)], rowScrolls: c.scrollWidth - c.clientWidth, text: document.getElementById('vFly').textContent }; })()`);
  check(`${w}x${h} ${lang}: the "${r.text}" button is on screen without scrolling the control row`, ok && r.fly[0] >= r.panel[0] - 1 && r.fly[1] <= r.panel[1] + 1, JSON.stringify(r));
}
await send('Emulation.clearDeviceMetricsOverride');
await evalJs(`(localStorage.removeItem('ce_lang'), 1)`);
done();
