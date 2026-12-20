// ClearEvo.com DICOM Viewer - review round 1, reviewer A: "All series" keeps scan A's volume and cuts it with a slice of scan B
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
// WHAT IS WRONG. In "All series" the volume is keyed once (v3Sync: any key starting "all:" is kept whatever the
// current series is). That is right while the user moves between the series joined in the volume. But it is kept
// for EVERY series: also one of another scan on the CD (another frame of reference) that mergeSet() rightly left
// out. The panel then still shows scan A, its info line still names scan A, and v3Plane() places the CURRENT slice
// - a slice of scan B, whose millimetres belong to another frame of reference - as the cyan frame and the cut
// through scan A. A tap sends scan A's patient point into scan B's stack.
// WHY IT MATTERS. The 2D view shows scan B; the 3D view beside it shows another scan, cut "at this slice". The cut
// position is meaningless (two frames of reference share no origin), yet it looks exactly like the linked view.
// EXPECTED. When the current series is not of the volume's scan, the 3D panel follows the current series (a volume
// of its scan) - or at least draws no slice plane / cut of it in a volume it does not belong to.
// DATA. vol_ax (series 3, the phantom) + r1a_other (series 2, another frame of reference, overlapping coordinates).
import { H, built, load, drop, dataFiles, until, evalJs, pickSeries, redraw, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';

await load('all');
await drop([...dataFiles('vol_ax_'), ...dataFiles('r1a_other_')]);
check('two series open', await until(`${H}.series().length === 2 && !!${H}.cur`));
await pickSeries('VOL axial');
check('All series builds the phantom scan', await until(`${built} && ${H}.series()[${H}.v3.ref].desc === 'VOL axial'`));
const set = await evalJs(`${H}.v3.set.map((j) => ${H}.series()[j].desc).join(', ')`);
check('the other scan is not joined into the volume', set === 'VOL axial', `joined: ${set}`);

await pickSeries('VOL other scan');
await until(`${H}.cur.desc === 'VOL other scan' && !!${H}.frame`);
await sleep(1500);
await until(`!${H}.v3.job`, 20000);
await redraw();
const s = await evalJs(`(() => { const v = ${H}.v3, k = ${H}.series().indexOf(${H}.cur), a = v.stacks.get(v.ref), b = v.stacks.get(k);
  return { cur: ${H}.cur.desc, volumeOf: ${H}.series()[v.ref].desc, inSet: v.set.includes(k), sameScan: !!(a && b && a.frameUID === b.frameUID),
    plane: !!${H}.plane(), info: document.getElementById('vInfo').textContent.split('\\n')[0] }; })()`);
console.log(JSON.stringify(s));
check('the 2D view is on the other scan', s.cur === 'VOL other scan');
check('the 3D volume is of the current series\' scan, or shows no slice plane of a foreign scan', s.sameScan || !s.plane,
  `2D: "${s.cur}"; 3D volume: "${s.volumeOf}" (info line "${s.info}"); current series in the volume: ${s.inSet}; same frame of reference: ${s.sameScan}; a cut plane of the current slice is drawn: ${s.plane}`);
done();
