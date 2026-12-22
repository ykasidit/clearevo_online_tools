// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): a place shared from All series can open outside the receiver's volume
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
// WHAT IS WRONG: "This series / All series" is part of what the sharer sees and is not in the link. The place names the
// series of the slice on view; the point can lie in another series of the joined volume (here the slice is of the axial
// series, the mark is on the neck series below it). The receiver, on "This series" as every page starts, gets a volume of
// the one series: the shared point is in the empty space beside it, and Detail here / Fly down refuse to go there.
// WHO IT HURTS: anyone sharing from a scan done in stations with All series on.
// EXPECTED: the point is inside the volume the receiver sees (the source comes with the place).
// WHERE: public/dicom/place-logic.js placeLink / parsePlace (no source), app.js placeShare / placeLand.
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, VOL, person, openVol, drop, until, landed, shareLink, hashOf, evalJs, v3, sleep, f1, check, done } from './opus_d3_r22_lib.mjs';

// the volume's span along the body (an axial grid: its third axis is z)
const span = '[-1, 1].map((k) => v3.grid.center[2] + (k * v3.grid.dims.nz * v3.grid.vox[2]) / 2)';
await person(DESK, '', 'all');
await openVol('VOL axial');
await evalJs(`(() => { const l = document.getElementById('vLevel'); l.value = '1000'; l.dispatchEvent(new Event('input')); return 1; })()`);
let p = null, link = '';
for (let i = 0; i < 14 && !(p && p[2] < -46); i++) {
  await evalJs(`(document.querySelector('#vPad button[data-move=down]').click(), 1)`);
  await sleep(150);
  link = await shareLink();
  p = new URLSearchParams(hashOf(link).slice(1)).get('p').split('_').map(Number);
}
const za = await v3(span);
check('setup: the slice on view is of the axial series, the mark is at the neck below it, in the volume on screen', p[2] < -46 && p[2] > za[0] && await evalJs(`${H}.cur.desc === 'VOL axial'`), `point ${f1(p)}, the volume spans z ${f1(za)}`);

await person(DESK, hashOf(link));
await drop(VOL);
check('setup: the link is taken', await until(landed));
const zb = await v3(span);
check('the shared point is in the volume the receiver sees', p[2] >= zb[0] - 1 && p[2] <= zb[1] + 1, `point ${f1(p)}, the receiver's volume spans z ${f1(zb)}`);
done();
