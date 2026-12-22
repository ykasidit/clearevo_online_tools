// ClearEvo.com DICOM Viewer - a place in a scan as a link, and which view a screen shows (tests)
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
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACE_URL, cleanName, pointWords, placeLink, parsePlace, placeCandidates, imagePoint, imageAt, viewsFor } from '../public/dicom/place-logic.js';

const SHA = 'ab'.repeat(32);
const PL = { f: 'head scan (1).zip', sha: SHA, s: 7, i: 279, n: 494, k: 281, p: [-45.234, 12.1, 8], e: [100, -20.5, 60], yaw: 0.61231, pitch: -0.2,
  look: 'glass', level: 0.5, o3: 0.7, oS: 0.65, cut: true, wc: 700, ww: 4000, box: [-44, 10, 7.5], all: true, plain: false };

test('a place survives its link, whole and inside a message', () => {
  const link = placeLink(PL);
  assert.ok(link.startsWith(`${PLACE_URL}#at=1&`), link);
  assert.ok(!/[\s()"'<>]/.test(link), 'nothing in it ends a link early in a chat');
  const want = { ...PL, p: [-45.23, 12.1, 8], yaw: 0.6123 };
  assert.deepEqual(parsePlace(link), want);
  assert.deepEqual(parsePlace(`Look here:\n${link}\nthanks`), want);
  assert.deepEqual(parsePlace(link.slice(link.indexOf('#'))), want);
  assert.equal(parsePlace(placeLink({ ...PL, s: 2147483647 })).s, 2147483647);   // the most a series number can be
  const bare = { ...PL, f: '', s: null, k: 279, e: null, yaw: null, pitch: null, look: null, level: null, o3: null, oS: null, cut: null, wc: null, ww: null, box: null, all: false, p: [1, 2, 3] };
  assert.deepEqual(parsePlace(placeLink(bare)), bare);
});
test('Thai file names travel; control and direction-changing characters do not', () => {
  assert.equal(parsePlace(placeLink({ ...PL, f: 'สแกน หัว.zip' })).f, 'สแกน หัว.zip');
  assert.equal(cleanName('a\u202egpj.\u0000zip\n'), 'agpj.zip');
  assert.equal(cleanName('x'.repeat(999)).length, 200);
});
test('a link that is not whole, or holds nonsense, is no place', () => {
  const link = placeLink(PL);
  for (const bad of ['', null, undefined, 'hello', PLACE_URL, '#load=/x.zip', link.replace(SHA, SHA.slice(2)), link.replace(/&p=[^&]+/, ''), link.replace(/&p=[^&]+/, '&p=1_2'), link.replace(/&p=[^&]+/, '&p=1_2_NaN'),
    link.replace(/&p=[^&]+/, '&p=1_2_1e9'), link.replace(/&p=[^&]+/, '&p=1_2_999999999'), link.replace('i=279', 'i=0'), link.replace('i=279', 'i=500'), link.replace('n=494', 'n=x')]) assert.equal(parsePlace(bad), null, String(bad));
  // an odd extra costs that extra only
  const odd = parsePlace(link.replace(/&o=[^&]+/, '&o=0_0').replace(/&w=[^&]+/, '&w=40_-5').replace('look=glass', 'look=%3Cb%3E').replace(/&v=[^&]+/, '&v=x_1'));
  assert.deepEqual([odd.o3, odd.oS, odd.wc, odd.ww, odd.look, odd.yaw, odd.pitch], [null, null, null, null, null, null, null]);
});
test('the point in words follows the patient directions of DICOM', () => {
  assert.equal(pointWords([45.24, -12.1, 8]), 'L 45.2 A 12.1 H 8.0 mm');
  assert.equal(pointWords([-45.24, 12.1, -8]), 'R 45.2 P 12.1 F 8.0 mm');
  const p = [53.502, -171.8511, -571.65];   // rounded once or twice, the same words at both ends of a share
  assert.equal(pointWords(p), 'L 53.5 A 171.9 F 571.7 mm'); assert.equal(pointWords(parsePlace(placeLink({ ...PL, p })).p), pointWords(p));
  assert.equal(pointWords([-1, 2, 3], true), 'x -1.0 y 2.0 z 3.0 mm');
});
test('the candidates: the same image of the same series number first, then the same instance number; none in another scan', () => {
  const ser = (num, n, off = 1) => ({ num, instances: Array.from({ length: n }, (_, i) => ({ instance: i + off })) });
  assert.deepEqual(placeCandidates([ser(2, 10), ser(7, 494, 3)], PL), [{ s: 1, i: 278 }]);
  assert.deepEqual(placeCandidates([ser(7, 300), ser(7, 494)], PL), [{ s: 1, i: 278 }, { s: 0, i: 280 }, { s: 1, i: 280 }]);
  assert.deepEqual(placeCandidates([ser(3, 494)], PL), []);
  assert.deepEqual(placeCandidates([ser(9999, 3)], { ...PL, s: null, i: 2, n: 3, k: 2 }), [{ s: 0, i: 1 }]);
  assert.deepEqual(placeCandidates([], PL), []);
});
test('a patient point on an image: pixel and distance from its plane', () => {
  const iop = [1, 0, 0, 0, 0, -1], sp = { c: 0.5, r: 2 };
  assert.deepEqual(imagePoint([10, 20, 30], iop, sp, [15, 23, 10]), { x: 10.5, y: 10.5, off: 3 });
  const q = { x: 33.25, y: 7 }, back = imagePoint([10, 20, 30], iop, sp, imageAt([10, 20, 30], iop, sp, q));
  assert.ok(Math.abs(back.x - q.x) < 1e-9 && Math.abs(back.y - q.y) < 1e-9 && back.off < 1e-9);
  assert.equal(imageAt(null, iop, sp, q), null); assert.equal(imageAt([0, 0, 0], null, sp, q), null);
  for (const bad of [[null, iop, sp], [[0, 0, 0], null, sp], [[0, 0, 0], [1, 0, 0], sp], [[0, 0, 0], iop, null], [[0, 0, 0], iop, { c: 0, r: 1 }]]) assert.equal(imagePoint(bad[0], bad[1], bad[2], [1, 1, 1]), null);
});
test('one view at a time where two would be too small, the 3D first; never the 3D of a series that has none', () => {
  const at = (w, h, x = {}) => viewsFor({ w, h, panel: true, want: '3d', stack: true, ...x });
  assert.equal(at(1440, 760), 'both'); assert.equal(at(412, 700), '3d'); assert.equal(at(844, 250), '3d'); assert.equal(at(820, 1000), '3d'); assert.equal(at(1300, 200), '3d');
  assert.equal(at(412, 700, { want: 'slice' }), 'slice'); assert.equal(at(412, 700, { stack: false }), 'slice'); assert.equal(at(412, 700, { stack: null }), '3d');
  assert.equal(at(412, 700, { panel: false }), 'slice'); assert.equal(at(1440, 760, { panel: false }), 'slice'); assert.equal(at(1440, 760, { want: 'slice' }), 'both');
});
