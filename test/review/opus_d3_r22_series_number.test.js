// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): a long series number makes a shared place unfindable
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
// WHAT IS WRONG: parsePlace takes numbers of at most 9 digits. A DICOM series number is an IS: up to 2147483647, 10
// digits. For such a series the link that placeLink writes is read back with no series number, no image of the scan is a
// candidate then (placeCandidates), nothing is hashed, and the page says "This is not the scan of the shared link: none
// of its images has the same SHA-256" over the very same scan.
// WHO IT HURTS: anyone with a series that a workstation or archive numbered with 10 digits; the claim on the screen is
// untrue.
// EXPECTED: what placeLink writes parsePlace reads back, for every value the tag can hold.
// WHERE: public/dicom/place-logic.js parsePlace (num).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeLink, parsePlace, placeCandidates } from '../../public/dicom/place-logic.js';

const place = (s) => ({ f: 'ct.zip', sha: 'a'.repeat(64), s, i: 2, n: 3, k: 2, p: [1, 2, 3], t: null, e: null, yaw: null, pitch: null, look: null, level: null,
  o3: null, oS: null, cut: null, wc: null, ww: null, detail: false, plain: false });
const scan = (num) => [{ num, instances: [{ instance: 1 }, { instance: 2 }, { instance: 3 }] }];

for (const num of [3, 2147483647])
  test(`a place in series ${num} finds its image in the same scan`, () => {
    const pl = parsePlace(placeLink(place(num)));
    assert.deepEqual(placeCandidates(scan(num), pl), [{ s: 0, i: 1 }]);
  });
