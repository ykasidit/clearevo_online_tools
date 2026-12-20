// ClearEvo.com DICOM Viewer - review round 17 (reviewer Opus): "the aimed point: N mm below" undercounts the eye's height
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
// Runner: test/review/opus_d3_r17_run.sh (own Chrome with WebGL on CDP 9490, own page server on 8490).
//
// WHAT IS WRONG. Round 16 (1801e58) moved the flight's count "the aimed point: N mm below" (T.v3FlyBelow, EN; TH
// "จุดที่เล็งไว้: อยู่ต่ำลงไป N mm") from the eye's height to the height of the camera's turning point, which rides
// CAM_NEAR (0.3 of the volume's radius) below the eye - a point the screen never shows or names. The words are
// unchanged and say where the point is: below the person looking. When the line says "1 mm below" the eye is still
// 0.3 R above it: 30 mm on this 99 mm-radius phantom, about 15 mm in the owner's 57 mm Detail box and 37 mm in his
// whole S7 series (round 16's figures). The count is off by that much the whole way down.
// WHO IT HURTS. The owner flying down to his canal, judging from the line how close he is: "1 mm below" while the
// canal is still 15-37 mm ahead. On a scan read for a dehiscence a number on the screen has to be the number.
// EXPECTED. N is the aimed point's distance below the eye (within a voxel and a step of the flight), or the line says
// what it counts (e.g. "N mm to the pause").
// WHERE. public/dicom/app.js v3FlyRun (`dz = v3.cam.target[2] - v3.flyAt.p[2]`, shown as v3.flyAt.shown), v3SetInfo,
// public/dicom/i18n.js v3FlyBelow.
// Data: test/browser/gen_dicom.py vol_ax_* (synthetic ball phantom).
import { H, until, click, openPhantom, setLook, settle, evalJs, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed } from './fable_d3_r15_lib.mjs';

const ok = await openPhantom('VOL axial');
await setLook('bone');
await settle();
const [x, y] = await imgAt(37, 32);
await hold(x, y);
const P = await aimed();
await evalJs(`(window.__r17 = null, ${H}.v3.flyTest = 2, 1)`);
await click('vFly');
// the last line shown before the flight pauses (5 mm or less, or the last one: since round 17 the line counts from
// the eye, which stops a turning distance above the point): what it says, and where the eye is
await until(`(() => { const t = document.getElementById('vInfo').textContent, m = /aimed point: (\\d+) mm below/.exec(t);
  if (m && !(window.__r17 && window.__r17.n <= 5)) window.__r17 = { n: +m[1], eye: ${H}.v3.cam.pos[2], line: m[0] };
  return (!!window.__r17 && window.__r17.n <= 5) || !${H}.v3.fly; })()`, 60000);
const seen = await evalJs(`window.__r17`);
const vox = await evalJs(`Math.max(...${H}.v3.grid.vox)`);
await evalJs(`(${H}.v3.flyTest = 0, 1)`);
check('premise: a long press aims, Fly down flies there and counts the aimed point down', ok && !!P && !!seen, JSON.stringify({ P, seen }));
if (seen) {
  const below = seen.eye - P[2];
  check(`"N mm below" is the aimed point's distance below the eye (within ${(vox + 2).toFixed(1)} mm)`,
    Math.abs(seen.n - below) <= vox + 2, `the line says "${seen.line}" with the eye ${below.toFixed(1)} mm above the aimed point`);
}
await click('vReset');
done();
