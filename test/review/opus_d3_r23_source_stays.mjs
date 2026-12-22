// ClearEvo.com DICOM Viewer - review round 23 (reviewer O): after a link, the next scan is not opened as the person has it set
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
// WHAT IS WRONG: landing on a link sets "This series / All series" as it was shared, "the person's own choice stays
// stored" - but only in storage: until the page is reloaded every scan opened after it goes by the link's setting. One
// who has "All series" gets single series from then on; one who has "This series" gets every series of their next CD
// read and built (the slower, larger build) because of a link they opened earlier. The select shows the link's choice.
// WHO IT HURTS: a receiver who opens another scan in the same tab.
// EXPECTED: a new open goes by the person's own stored choice again (the link was for its own scan).
// WHERE: public/dicom/app.js placeLand (v3.src), v3Reset (does not bring the stored one back).
//
// Runner: test/review/opus_d3_r23_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, VOL, person, openVol, drop, until, built, landed, evalJs, shareLink, hashOf, sleep, check, done } from './opus_d3_r22_lib.mjs';

const src = () => evalJs(`document.getElementById('vSrc').value`);
for (const [sender, mine] of [['this', 'all'], ['all', 'this']]) {
  await person(DESK, '', sender);
  await openVol('VOL axial');
  const link = await shareLink();
  await person(DESK, hashOf(link), mine);
  await drop(VOL);
  check(`setup: a link shared with "${sender}" opens so for a person who has "${mine}"`, await until(landed) && (await src()) === sender);
  await evalJs(`(${H}.v3.grid.old = 1, 1)`);
  await drop(VOL.filter((f) => f.startsWith('vol_ax_')).concat(VOL.filter((f) => f.startsWith('vol_sag_'))));   // the next scan
  check('setup: the next scan opens and builds', await until(`${built} && !${H}.v3.grid.old && ${H}.series().length === 2`));
  await sleep(300);
  check(`...the person's own "${mine}" is what it is built with`, (await src()) === mine, `it is "${await src()}", stored "${await evalJs(`localStorage.getItem('ce_3d_src')`)}"`);
}
done();
