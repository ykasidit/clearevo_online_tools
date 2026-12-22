// ClearEvo.com DICOM Viewer - review round 23 (reviewer F): a second share from the slice view, on another slice, sends the first one's point with the new image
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
// WHAT IS WRONG: round 22 made a share from the slice view take "the middle of that slice" - but only while no point
// is chosen, and a share itself now makes its point the chosen one (placeShare: v3.aimP = { p, ..., press: true }),
// as a long press does. The chosen point stays "live" until the 3D is moved (v3AimLive compares the eye's target),
// and scrolling the slices does not move the 3D. So on a phone: Slice, pin (shares the middle of image 20), scroll
// to image 30, pin again -> the message says "image 30 of 40" with image 30's SHA-256 and the POINT OF IMAGE 20,
// 20 mm off the picture the sender is looking at. The same after a long press on image 20, a tap on Slice and a
// scroll. The slice on view shows no ring (the ring is drawn only on slices through the point), so nothing on the
// sender's screen says an old point is still chosen. The receiver lands on image 30 with the 3D centred 20 mm away
// and no ring on the slice they are shown.
//  - measured on the real page, 360 x 640: first link p=0_0_-2 (image 20), second link i=30 ... p=0_0_-2 again
//    while image 30 lies at z = 18.
// WHO IT HURTS: the owner showing a relative or a doctor two places one after the other from the slice view - the
// way a person who reads slices works; the second message points somewhere else than its words (image 30) say.
// EXPECTED: a share from the slice view sends a point on the slice on view: the chosen point where that slice
// passes through it, else the middle of the slice on view (as round 22 meant), or it asks for a press first.
// WHERE: public/dicom/app.js placeShare (`v3.shown === 'slice' && !v3AimLive()`), v3AimLive.
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, click, hold, settle, until, evalJs, H, check, done, errors } from './fable_d3_r22_lib.mjs';

// how far (mm) the point of the link in the dialog lies from the plane of the image on view, and what the link says
const shared = () => evalJs(`(() => { const t = document.getElementById('plTxt').value, q = new URLSearchParams(t.slice(t.indexOf('#') + 1));
  const p = q.get('p').split('_').map(Number), f = ${H}.frame, o = String(f.iop).split(/[\\\\\\\\,]/).map(Number), X = o.slice(0, 3), Y = o.slice(3);
  const N = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
  return { i: +q.get('i'), idx: ${H}.idx, p, off: Math.abs(p.reduce((a, v, k) => a + (v - f.ipp[k]) * N[k], 0)) }; })()`);
const pin = async () => { await click('bPlace'); return until(`document.getElementById('shareDlg').open`, 8000); };
const scroll = async (n) => { const to = await evalJs(`${H}.idx`) + n; for (let k = 0; k < n; k++) { await click('bNext'); await until(`${H}.idx === ${to - n + k + 1} && !!${H}.frame`, 5000); } await settle(); return to; };

// 1. two shares from the slice view, nothing pressed
await person({ w: 360, h: 640 });
check('setup: the scan opens and its 3D builds', await openScan());
await click('vwSlice'); await settle();
check('premise: the pin shares from the slice view', await pin());
const a = await shared();
check('premise: the first share is of the image on view and its point lies on that image', a.i === a.idx + 1 && a.off <= 1, `image ${a.i}, ${a.off.toFixed(1)} mm off its plane`);
await click('plClose'); await settle();
const to = await scroll(10);
check('premise: ten slices on, the slice view shows that image', await evalJs(`${H}.idx`) === to && (await evalJs(`${H}.v3.shown`)) === 'slice');
await pin();
const b = await shared();
check('premise: the second message names the image now on view', b.i === to + 1, `image ${b.i}`);
check('the second share\'s point lies on the image it names (the slice on view)', b.off <= 1, `point ${b.p.join(' ')} is ${b.off.toFixed(1)} mm off image ${b.i}'s plane (the first share's point: ${a.p.join(' ')})`);

// 2. a long press on one slice, then a share from another
await person({ w: 360, h: 640 });
check('setup (2): the scan opens and its 3D builds', await openScan());
await click('vwSlice'); await settle(); await hold(0.6, 0.45); await settle();
check('premise (2): the long press aimed the 3D and brought it', (await evalJs(`${H}.v3.shown`)) === '3d' && !!(await evalJs(`${H}.v3.aimP && ${H}.v3.aimP.p`)));
await click('vwSlice'); await settle();
await scroll(10);
await pin();
const c = await shared();
check('after a long press on one image, a share from another image\'s slice view sends a point on the image it names', c.off <= 1, `image ${c.i}: point ${c.p.join(' ')} is ${c.off.toFixed(1)} mm off its plane`);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
