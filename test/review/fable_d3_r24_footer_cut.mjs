// ClearEvo.com DICOM Viewer - review round 24 (reviewer F): on the compact page the footer is one cut line - "not a medical device" and half of the privacy promise are out of sight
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
// Runner: test/review/fable_d3_r24_run.sh (own Chrome with WebGL on CDP 9680, own page server on 8680).
//
// WHAT IS WRONG: since round 23 a page under 520 px high (after A+) is "compact" (body.lowpage): the footer becomes ONE
// line that does not wrap and scrolls sideways. Its last sentence, "not a medical device: for personal viewing, not
// diagnosis", starts about 940 px along that line, so it is off the right edge on every sideways phone (844 x 390: the
// line ends at "(c) 2026 Kas") and on a laptop with big text. On a 360 px phone at A+ 150 % the line
// reads "100% in-browser - your medical images a" - the privacy promise itself stops before "NEVER uploaded".
// Nothing on a phone shows that the line scrolls (no bar, no fade), and nobody scrolls a footer sideways.
//  - looked at: 844 x 390 EN and TH, 360 x 640 at 150 %, 1366 x 650 PC at 150 %. Before round 23 (e847278) the footer
//    wrapped and both sentences were on screen at each of these.
// WHO IT HURTS: the person who holds the phone sideways to look at a scan, or who needs big text: the two sentences the
// page must always say (nothing is uploaded; not a medical device, not for diagnosis) are the ones it stops saying;
// the links it keeps instead ("how to use", "why this exists", "clearevo") matter less.
// EXPECTED: on the compact page both sentences are still readable without scrolling the footer (short forms first on
// the line, or two lines, or the links give way) - the picture need not pay for it.
// WHERE: public/dicom/index.html `body.lowpage .status-bar-field{white-space:nowrap;overflow-x:auto}`.
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { person, openScan, settle, evalJs, shot, check, done, errors } from './fable_d3_r22_lib.mjs';

// how much of a footer sentence can be read: [seen px, its px, the words]
const seen = (id) => evalJs(`(() => { const e = document.getElementById('${id}'), f = document.querySelector('.status-bar-field').getBoundingClientRect();
  const R = Math.min(innerWidth, f.right), L = Math.max(0, f.left), B = Math.min(innerHeight, f.bottom) + 1;
  let all = 0, ok = 0;
  for (const r of e.getClientRects()) { all += r.width; if (r.bottom <= B && r.top >= f.top - 1) ok += Math.max(0, Math.min(r.right, R) - Math.max(r.left, L)); }
  return [Math.round(ok), Math.round(all), e.textContent]; })()`);
const whole = (s) => s[1] > 0 && s[0] >= s[1] - 2;
const say = (s) => `${s[0]} of the ${s[1]} px of "${s[2]}" are in sight`;
await person({ w: 412, h: 860 });
check('setup: the scan opens', await openScan()); await settle();
check('premise: on an upright 412 x 860 phone the footer says both: never uploaded, not a medical device', whole(await seen('sbPrivacy')) && whole(await seen('sbNotDevice')));
for (const [name, o] of [['a sideways phone (844 x 390)', { w: 844, h: 390 }], ['a sideways phone in Thai (844 x 390)', { w: 844, h: 390, lang: 'th' }], ['a 360 x 640 phone at A+ 150 %', { w: 360, h: 640, zoom: 150 }], ['a 1366 x 650 PC window at A+ 150 %', { w: 1366, h: 650, mobile: false, zoom: 150 }]]) {
  await person(o);
  check(`setup, ${name}: the scan opens on the compact page`, await openScan() && await evalJs(`document.body.classList.contains('lowpage')`)); await settle();
  await shot(`footer_cut_${o.w}_${o.lang || 'en'}_${o.zoom || 100}`);
  const p = await seen('sbPrivacy'), n = await seen('sbNotDevice');
  check(`${name}: the footer still says that the images are never uploaded`, whole(p), say(p));
  check(`${name}: the footer still says "not a medical device"`, whole(n), say(n));
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
done();
