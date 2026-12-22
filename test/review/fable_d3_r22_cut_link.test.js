// ClearEvo.com DICOM Viewer - review round 22 (reviewer F): a link cut on the way is taken for a whole one: another point, or no view, without a word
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
// Run: node --test test/review/fable_d3_r22_cut_link.test.js
//
// WHAT IS WRONG: the page tells a receiver "This is not a whole link to a shared place (it may have been cut on the
// way) - ask for it again" - but parsePlace can only tell when the cut falls before the point is complete. The link
// has no end: after `p=` every field is optional, so a link cut anywhere behind the first digit of the point's last
// number parses. Of the 219 ways to cut the link below, 101 are accepted, and every one of them differs from the
// whole link:
//  - cut inside the point's last number (`p=16.46_-6.4_-25.5` -> `_-2` or `_-25`): ANOTHER POINT, 23.5 mm or 0.5 mm
//    off; the landing rings and names it ("The shared place: L 16.5 A 6.4 F 2.0 mm") as if the sender had meant it;
//  - cut inside the eye or the turning point (`e=16.46_-6.4_204.82` -> `_2`): the eye 200 mm from where it was;
//  - cut behind the point: the right image, the default view - not what the sender saw - and "The shared place".
// A chat app that shortens a long line, a selection that stops early, a paste into a field with a length limit: the
// page itself names the case, so it has to hold for the whole link.
// WHO IT HURTS: the receiver, who is shown a place with full confidence that is not the one sent, and the sender,
// whose "look, here" points somewhere else.
// EXPECTED: a link that is not whole is refused with the sentence the page already has: the link ends in something
// parsePlace can check (a fixed last field, or a short check sum over the rest).
// WHERE: public/dicom/place-logic.js placeLink (no end mark), parsePlace (t, e, v, look, lv, o, c, w optional and the
// point's own digits unguarded).
import test from 'node:test';
import assert from 'node:assert/strict';
import { placeLink, parsePlace } from '../../public/dicom/place-logic.js';

const PL = { f: 'my scan.zip', sha: 'f0'.repeat(32), s: 3, i: 20, n: 40, k: 20, p: [16.46, -6.4, -25.5], t: [16.46, -6.4, -25.5], e: [16.46, -6.4, 204.82],
  yaw: 3.1416, pitch: 1.5708, look: 'bone', level: 0.3233, o3: 0.55, oS: 0.7, cut: true, wc: 40, ww: 400, detail: false, plain: false };

test('premise: the whole link gives the place back', () => {
  assert.deepEqual(parsePlace(placeLink(PL)), PL);
});
test('a link cut anywhere is no place: never another point, never the place without its view', () => {
  const link = placeLink(PL), whole = JSON.stringify(parsePlace(link)), taken = [], points = new Set();
  for (let k = link.indexOf('#') + 1; k < link.length; k++) {
    const got = parsePlace(link.slice(0, k));
    if (!got) continue;
    if (JSON.stringify(got) !== whole) taken.push(k);
    if (String(got.p) !== String(PL.p)) points.add(String(got.p));
  }
  assert.equal(taken.length, 0, `${taken.length} of ${link.length - link.indexOf('#') - 1} cut links are taken for a place that is not the one sent; ` +
    `other points among them: ${[...points].join(' | ')} (sent: ${PL.p})`);
});
