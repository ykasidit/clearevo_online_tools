// ClearEvo.com DICOM Viewer - review round 23 (reviewer F): with big text the 3D's picture is still not in sight: its new height lies below the fold of the main area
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
// Runner: test/review/fable_d3_r23_run.sh (own Chrome with WebGL on CDP 9650, own page server on 8650).
//
// WHAT IS WRONG: round 22 found 36 px of 3D picture at 360 x 640 with the page's own A+ at 130 %. The fix (713dfaa)
// gave the panel a least height of 200 px and let the main area scroll - so the panel now MEASURES 260 px, but the
// main area that holds it is 219 px high and shows the series strip first: 70 px of picture are in sight when the
// scan opens and when a shared place lands (looked at: the strip of the box's top edge and the letter "A"; the
// centre mark - the shared point - and the move pad are below the fold). Round 22's own check passes because it
// measures the canvas, not what the main area lets through. The picture cannot be dragged up either: a finger on it
// turns the 3D; only a drag that starts on the control strip or the series strip scrolls the main area (86 px), and
// no scroll bar shows on a phone. A phone held sideways (844 x 390) with A+ at 130 % has no scrolling and no least
// height (the rules are under max-width:700px, which body zoom does not change): the panel is 79 px, all of it under
// its own control strip - 0 px of picture; the slice view there is 79 px high.
//  - measured on the real page: 360 x 640 A+ 130 %: 70 px in sight (180 px at 100 %); 844 x 390 A+ 130 %: 0 px
//    (101 px at 100 %).
// WHO IT HURTS: whoever needs A+ on a small phone (the button is there for them): the first screen after opening,
// and the landing of a shared place, show a sliver, and nothing says the rest is a scroll away.
// EXPECTED: at least 100 px of picture, free of the control strip, IN SIGHT without scrolling (the footer or the
// series strip gives way, or the page brings the picture into view); sideways, something of the picture at all.
// WHERE: public/dicom/index.html (@media (max-width:700px): #main{overflow-y:auto} #vol3d,#viewport{min-height:200px}),
// public/dicom/app.js v3Layout (.low).
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, settle, evalJs, state, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

// the picture's height that a person sees: inside the main area, on the screen, below the panel's control strip
const inSight = () => evalJs(`(() => { const r = (i) => document.getElementById(i).getBoundingClientRect(), m = r('main'), c = r('vcv'), s = r('vCtl');
  const top = Math.max(c.top, m.top, 0, s.top <= c.top + 1 && s.bottom > c.top ? s.bottom : c.top), bottom = Math.min(c.bottom, m.bottom, innerHeight, s.top > c.top + 1 ? s.top : c.bottom);
  return Math.round(Math.max(0, bottom - top)); })()`);
for (const [w, h, least, plainLeast] of [[360, 640, 100, 150], [844, 390, 60, 90]]) {
  await person({ w, h });
  check(`setup (${w} x ${h}): the scan opens and its 3D builds`, await openScan());
  await settle();
  const plain = await inSight();
  check(`premise: at 100 % the 3D is on screen with over ${plainLeast} px of picture in sight`, (await state()).shown === '3d' && plain > plainLeast, `${plain} px`);
  await person({ w, h, zoom: 130 });
  check('setup: with A+ at 130 % the scan opens and its 3D builds', await openScan());
  await settle(); await shot(`zoom_in_sight_${w}`);
  const z = await inSight();
  check('premise: the 3D is still the view on screen, the main area not scrolled', (await state()).shown === '3d' && (await evalJs(`document.getElementById('main').scrollTop`)) === 0);
  check(`${w} x ${h}, A+ 130 %: at least ${least} px of the 3D's picture are in sight without scrolling`, z >= least, `${z} px in sight (${plain} px at 100 %)`);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
