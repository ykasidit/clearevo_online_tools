// ClearEvo.com DICOM Viewer - the 3D panel's pure decisions (tests)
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
import {
  dsNums, volumeBudget, stackInfo, slicePos, mergeSet, planGrid, chooseSlices, buildPlan, volumeBuffers, storeRange,
  toNorm, placeSlice, histogram, otsu, looks, levelRange, levelText, viewRotation, rayMatrix, viewHalf, slicePlane,
  boxHit, clipRay, pickPoint, slicePick, axisLabels, isTap, clampPitch, clampZoom3d, invAffine, mul4, apply4,
  texToPatient, DEFAULT_VIEW, CT_LO, CT_HI, CT_PAD, withPositions, slabFor, finishVolume, readAllPositions,
} from '../public/dicom/vol-logic.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const near3 = (a, b, eps = 1e-6) => a.every((v, i) => near(v, b[i], eps));
const BIG = { maxXY: 4096, maxZ: 4096 };

// the owner's full head CT demo CD: header numbers of each series' first and last slice, read off the real files
const FOR = '1.3.12.2.1107.5.1.4.661700000030';
const S = (n, rows, ps, th, iop, first, last) => ({ n, h: { cols: 512, rows, spacing: { r: ps[0], c: ps[1] }, thickness: th, iop, ipp: first, frameUID: FOR, modality: 'CT' }, last });
const COR = [0.99958450768399, 0.017013878766, 0.023266712864, 0.02289169356701, 0.02191415477601, -0.9994977439625];
const DEMO = [
  S(1, 512, [1, 1], 0, [0, 1, 0, 0, 0, -1], [0, -432, -238.5], [0, -432, -238.5]),                                    // topogram
  S(48, 512, [0.482421875, 0.482421875], 2, [1, 0, 0, 0, 1, 0], [-123.2587890625, -308.7587890625, -621.5], [-123.2587890625, -308.7587890625, -527.5]),
  S(318, 512, [0.482421875, 0.482421875], 0.6, [1, 0, 0, 0, 1, 0], [-123.2587890625, -308.7587890625, -621.5], [-123.2587890625, -308.7587890625, -526.4]),
  S(714, 939, [0.22265625, 0.22257720979766], 0.6, COR, [-102.187718596, -295.59211188081, -521.08225036723], [-105.933718596, -81.774111880809, -516.48025036723]),
  S(494, 710, [0.22265625, 0.22253521126761], 0.6, [0.96133763835673, 0.27394270132392, 0.02802394458399, 0.02289169356701, 0.02191415477601, -0.9994977439625], [-10.980636453303, -267.83093043848, -518.33541558766], [-51.567636453303, -125.62593043848, -516.14641558766]),
  S(575, 1082, [0.22265625, 0.22273567467652], 0.6, [-0.01751520379, 0.99961507479118, 0.021515573114, 0.02289169356701, 0.02191415477601, -0.9994977439625], [87.821020888646, -305.64730483425, -516.98242478638], [-84.306979111354, -308.57730483425, -520.98942478638]),
];
const stackOf = (d) => stackInfo(d.h, { ...d.h, ipp: d.last }, d.n);
const STACKS = DEMO.map(stackOf);
const AX = 2;   // the 318-slice axial series

test('dsNums reads DICOM multi-valued decimals and refuses short or broken ones', () => {
  assert.deepEqual(dsNums('1\\0.5\\-2', 3), [1, 0.5, -2]);
  assert.deepEqual(dsNums('1\\2\\3\\4', 3), [1, 2, 3]);
  assert.equal(dsNums('1\\x\\3', 3), null);
  assert.equal(dsNums('1\\2', 3), null);
  assert.equal(dsNums(undefined, 3), null);
});

test('volumeBudget: smaller volumes on smaller devices, the middle tier when the browser does not say', () => {
  assert.deepEqual(volumeBudget(2), { maxXY: 128, maxZ: 192 });
  assert.deepEqual(volumeBudget(4), { maxXY: 192, maxZ: 320 });
  assert.deepEqual(volumeBudget(8), { maxXY: 256, maxZ: 512 });
  assert.deepEqual(volumeBudget(undefined), volumeBudget(4));
});

test('stackInfo on the demo: the axial series climbs 0.3 mm a slice toward the head; topograms and clips are not stacks', () => {
  const ax = STACKS[AX];
  assert.ok(ax.positioned && ax.oriented);
  assert.ok(near(ax.gap, 95.1 / 317, 1e-9));
  assert.ok(near3(ax.dir, [0, 0, 1]));
  assert.ok(near3(ax.N, [0, 0, 1]));
  assert.equal(STACKS[0], null, 'one image is no stack');
  assert.equal(stackInfo({ ...DEMO[2].h, samples: 3 }, DEMO[2].h, 10), null, 'colour');
  assert.equal(stackInfo({ ...DEMO[2].h, frames: 40 }, DEMO[2].h, 10), null, 'a clip');
  assert.equal(stackInfo(DEMO[2].h, { ...DEMO[2].h, rows: 256 }, 10), null, 'sizes differ');
  assert.equal(stackInfo(DEMO[2].h, { ...DEMO[2].h, iop: COR }, 10), null, 'the orientation turns within the series');
  // positions that do not move along the normal (a scout pair, a time series) - kept as an unpositioned stack
  const side = stackInfo(DEMO[2].h, { ...DEMO[2].h, ipp: [-23, -308.7587890625, -621.5] }, 10);
  assert.ok(side && !side.positioned && near3(side.dir, [0, 0, 1]) && near(side.gap, 0.6));
  const none = stackInfo({ cols: 64, rows: 64 }, { cols: 64, rows: 64 }, 5);
  assert.ok(none && !none.positioned && !none.oriented && none.gap === 1);
});

test('mergeSet: on a CT every positioned series of the same scan joins, whatever its orientation; never another scan', () => {
  assert.deepEqual(mergeSet(STACKS, AX, true), [2, 1, 3, 4, 5]);
  const other = STACKS.map((s, k) => (s && k === 4 ? { ...s, frameUID: 'another' } : s));
  assert.deepEqual(mergeSet(other, AX, true), [2, 1, 3, 5]);
  const mr = STACKS.map((s, k) => (s && k === 3 ? { ...s, modality: 'MR' } : s));
  assert.ok(!mergeSet(mr, AX, true).includes(3), 'another modality');
  assert.deepEqual(mergeSet(STACKS, 0, true), [], 'no stack, nothing');
});

test('mergeSet off CT: only same-orientation sections that add new ground (no T1 over T2)', () => {
  const mk = (z0, z1, iop = [1, 0, 0, 0, 1, 0]) => stackInfo({ cols: 64, rows: 64, spacing: { r: 1, c: 1 }, iop, ipp: [0, 0, z0], modality: 'MR', frameUID: 'f' }, { cols: 64, rows: 64, iop, ipp: [0, 0, z1] }, 20);
  const head = mk(0, 95), neck = mk(-100, -5), again = mk(10, 90), sag = mk(0, 95, [0, 1, 0, 0, 0, -1]);
  assert.deepEqual(mergeSet([head, neck, again, sag], 0, false), [0, 1]);
  assert.deepEqual(mergeSet([head, neck, again, sag], 0, true), [0, 1, 2], 'as a CT the overlap would join (the sagittal one has no position: it slides sideways)');
});

test('planGrid on one even stack: one layer per slice, every slice centre on its layer centre, inside the budget', () => {
  const g = planGrid([STACKS[AX]], volumeBudget(8));
  assert.deepEqual(g.dims, { nx: 256, ny: 256, nz: 318 });
  assert.ok(near(g.vox[2], STACKS[AX].gap, 1e-9) && near(g.vox[0], 0.482421875 * 2, 1e-9));
  for (const i of [0, 1, 150, 317]) {
    const z = apply4(invAffine(g.m), slicePos(STACKS[AX], i))[2] * g.dims.nz;
    assert.ok(near(z, i + 0.5, 1e-6), `slice ${i} at layer ${z}`);
  }
  const all = planGrid(mergeSet(STACKS, AX, true).map((k) => STACKS[k]), volumeBudget(8));
  assert.ok(all.dims.nx <= 256 && all.dims.ny <= 256 && all.dims.nz <= 512);
  for (const k of [3, 4, 5]) for (const i of [0, STACKS[k].n - 1]) {
    const t = apply4(invAffine(all.m), slicePos(STACKS[k], i));
    assert.ok(t.every((v) => v >= -1e-9 && v <= 1 + 1e-9), `series ${k} slice ${i} inside the merged grid`);
  }
  const small = planGrid([STACKS[AX]], volumeBudget(2));
  assert.ok(small.dims.nx <= 128 && small.dims.nz <= 192);
});

test('chooseSlices: one per voxel along the stack, the last always; every slice when the grid is as fine', () => {
  const g = planGrid([STACKS[AX]], volumeBudget(8));
  assert.equal(chooseSlices(g, STACKS[AX]).list.length, 318);
  const coarse = planGrid([STACKS[AX]], volumeBudget(2));
  const c = chooseSlices(coarse, STACKS[AX]);
  assert.ok(c.list.length < 200 && c.list[0] === 0 && c.list.at(-1) === 317);
  for (let k = 1; k < c.list.length; k++) assert.ok(c.list[k] > c.list[k - 1]);
  assert.ok(c.spacing >= coarse.vox[2] - 1e-9);
});

test('buildPlan: every chosen slice of every stack exactly once, a coarse pass of each stack first', () => {
  const lists = [Array.from({ length: 318 }, (_, i) => i), [0, 3, 6, 9, 12], []];
  const p = buildPlan(lists);
  assert.equal(p.length, 323);
  const key = new Set(p.map((e) => `${e.s}:${e.i}`));
  assert.equal(key.size, 323);
  assert.ok(p.slice(0, 12).some((e) => e.s === 1), 'the small stack starts in the first pass too');
  assert.ok(p[0].reach > 1 && p.at(-1).reach === 1);
});

test('storeRange / toNorm: CT is fixed Hounsfield, others follow the file window, nonsense windows fall back', () => {
  assert.deepEqual(storeRange(true, 40, 80), { lo: CT_LO, hi: CT_HI });
  assert.deepEqual(storeRange(false, 500, 1000), { lo: 0, hi: 1500 });
  const r = storeRange(false, NaN, 0);
  assert.ok(Number.isFinite(r.lo) && r.hi > r.lo);
  assert.equal(toNorm(5000, { lo: CT_LO, hi: CT_HI }), 1); assert.equal(toNorm(-5000, { lo: CT_LO, hi: CT_HI }), 0);
});

// a small synthetic scan: 16 x 16 pixels of 1 mm, slices 1 mm apart
const tiny = (iop, first, last, n = 16) => stackInfo({ cols: 16, rows: 16, spacing: { r: 1, c: 1 }, iop, ipp: first, modality: 'CT' }, { cols: 16, rows: 16, iop, ipp: last }, n);
const code = (c, r) => r * 16 + c;                       // a pixel's value names its column and row
const codes = Uint16Array.from({ length: 256 }, (_, k) => k);
const R255 = { lo: 0, hi: 255 };

test('placeSlice, axial into its own grid: exactly its layer, each voxel from its own pixel; off the grid = null', () => {
  const st = tiny([1, 0, 0, 0, 1, 0], [0, 0, 0], [0, 0, 15]);
  const g = planGrid([st], BIG);
  assert.deepEqual(g.dims, { nx: 16, ny: 16, nz: 16 });
  const buf = volumeBuffers(g.dims);
  const px = Uint8Array.from({ length: 256 }, (_, k) => k % 251);
  assert.deepEqual(placeSlice(g, buf, st, slicePos(st, 5), px, 1, 0, R255, 0.5), [5, 6]);
  for (const [x, y] of [[0, 0], [15, 0], [3, 9], [15, 15]]) assert.equal(buf.vol[(5 * 16 + y) * 16 + x], Math.max(1, code(x, y) % 251), 'never 0: that means no data');
  for (let z = 0; z < 16; z++) if (z !== 5) assert.equal(buf.qual[(z * 16 + 4) * 16 + 4], 255, `layer ${z} untouched`);
  assert.equal(placeSlice(g, buf, st, [0, 0, 400], px, 1, 0, R255, 0.5), null);
});

test('placeSlice: the nearer slice wins a voxel whatever order they arrive in; a stand-in fills the gap until then', () => {
  const st = tiny([1, 0, 0, 0, 1, 0], [0, 0, 0], [0, 0, 15]);
  const g = planGrid([st], BIG), buf = volumeBuffers(g.dims);
  const flat = (v) => new Uint8Array(256).fill(v);
  placeSlice(g, buf, st, slicePos(st, 4), flat(40), 1, 0, R255, 4);   // a coarse stand-in: layers 0..8
  const at = (z) => buf.vol[(z * 16 + 8) * 16 + 8];
  assert.deepEqual([0, 2, 4, 7, 8].map(at), [40, 40, 40, 40, 40]);
  placeSlice(g, buf, st, slicePos(st, 6), flat(60), 1, 0, R255, 0.5);
  assert.equal(at(6), 60);
  assert.equal(at(5), 40, 'layer 5 is still nearer slice 4');
  placeSlice(g, buf, st, slicePos(st, 4), flat(41), 1, 0, R255, 4);     // the stand-in again, late
  assert.equal(at(6), 60, 'a late stand-in never covers a real slice');
  assert.equal(at(4), 41);
});

test('placeSlice: a sagittal slice into an axial grid lands on its plane, every voxel from the pixel at its place', () => {
  const ax = tiny([1, 0, 0, 0, 1, 0], [0, 0, 0], [0, 0, 15]);
  // sagittal: columns run posterior (+y), rows run down (-z); the slice at x = 6 mm; first pixel at y = 0, z = 15
  const sag = tiny([0, 1, 0, 0, 0, -1], [6, 0, 15], [9, 0, 15], 4);
  assert.ok(sag.positioned && near3(sag.N, [-1, 0, 0]));
  const g = planGrid([ax], BIG), buf = volumeBuffers(g.dims);
  const touched = placeSlice(g, buf, sag, [6, 0, 15], codes, 1, 0, { lo: 0, hi: 255 * 4 }, 0.5);
  assert.deepEqual(touched, [0, 16]);
  for (const [y, z] of [[0, 15], [7, 8], [15, 0], [3, 12]]) {
    const want = Math.max(1, Math.round(code(y, 15 - z) / 4));
    assert.equal(buf.vol[(z * 16 + y) * 16 + 6], want, `voxel y=${y} z=${z}`);
    assert.equal(buf.qual[(z * 16 + y) * 16 + 5], 255, 'the next column over is untouched');
  }
});

test('placeSlice: the demo\'s oblique ear series lands inside the merged grid, a value in every touched voxel', () => {
  const set = mergeSet(STACKS, AX, true).map((k) => STACKS[k]);
  const g = planGrid(set, volumeBudget(4)), buf = volumeBuffers(g.dims);
  const ob = STACKS[4], px = new Int16Array(ob.cols * ob.rows).fill(1000 + 1024);   // 1000 HU after the rescale
  const t = placeSlice(g, buf, ob, slicePos(ob, 247), px, 1, -1024, storeRange(true), g.voxel);
  assert.ok(t && t[1] > t[0]);
  let n = 0;
  for (let k = 0; k < buf.vol.length; k++) if (buf.qual[k] !== 255) { n++; assert.equal(buf.vol[k], Math.round(toNorm(1000, storeRange(true)) * 255)); }
  assert.ok(n > 1000, `${n} voxels`);
});

test('placeSlice: CT padding (exactly -1024 HU) is "no data", never averaged into a voxel; real air stays air', () => {
  const st = tiny([1, 0, 0, 0, 1, 0], [0, 0, 0], [0, 0, 15]);
  const g = planGrid([st], { maxXY: 8, maxZ: 16 }), buf = volumeBuffers(g.dims);   // 2 x 2 pixels a voxel
  const px = new Int16Array(256).fill(0);                       // raw 0 = -1024 HU after the rescale: padding
  for (let r = 8; r < 16; r++) for (let c = 0; c < 16; c++) px[r * 16 + c] = r === 8 && c % 2 ? 0 : 1024 + 40;   // tissue, 40 HU
  for (let c = 0; c < 16; c++) px[4 * 16 + c] = 24;            // a row of real air (-1000 HU)
  placeSlice(g, buf, st, slicePos(st, 3), px, 1, -1024, storeRange(true), 0.5, CT_PAD);
  const at = (x, y) => buf.vol[(3 * 8 + y) * 8 + x];
  assert.equal(at(3, 0), 0, 'padding only: no data');
  assert.equal(at(3, 2), Math.round(toNorm(-1000, storeRange(true)) * 255), 'half air half padding: the air alone');
  assert.equal(at(3, 4), Math.round(toNorm(40, storeRange(true)) * 255), 'tissue with padding pixels mixed in: the tissue alone');
  const without = volumeBuffers(g.dims);
  placeSlice(g, without, st, slicePos(st, 3), px, 1, -1024, storeRange(true), 0.5);
  assert.equal(without.vol[(3 * 8 + 0) * 8 + 3], 1, 'without a padding level, -1024 HU is air (1)');
});

test('otsu splits a two-peak histogram between the peaks; an empty one gives a safe default', () => {
  const h = new Uint32Array(256);
  for (let i = 0; i < 1000; i++) { h[10 + (i % 5)]++; h[150 + (i % 9)]++; }
  const t = otsu(h);
  assert.ok(t >= 14 && t < 150, `t=${t}`);
  assert.equal(otsu(new Uint32Array(256)), 64);
  const hh = histogram(Uint8Array.from([0, 0, 255, 255, 255]));
  assert.equal(hh[0], 2); assert.equal(hh[255], 3);
});

test('looks / levelRange / levelText: CT skin below bone and an X-ray in Hounsfield units; others a surface and a MIP', () => {
  const ct = looks(true, 0);
  assert.deepEqual(ct.map((l) => l.key), ['skin', 'bone', 'xray']);
  assert.ok(ct[0].level < ct[1].level);
  assert.equal(levelText('surface', true, ct[0].level), '-300 HU');
  assert.equal(levelText('surface', true, ct[1].level), '300 HU');
  assert.equal(levelText('xray', true, 0.5), '50 %');
  const mr = looks(false, 90);
  assert.deepEqual(mr.map((l) => l.key), ['surface', 'mip']);
  assert.ok(looks(false, 0)[0].level > 0, 'a zero Otsu threshold is lifted off the air');
  for (const isCT of [true, false]) {
    const r = levelRange('surface', isCT);
    for (const l of looks(isCT, 90).filter((x) => x.kind === 'surface')) assert.ok(l.level >= r.min && l.level <= r.max, l.key);
  }
});

test('viewRotation: facing the patient = their left on our right, head up, face toward us; always orthonormal', () => {
  const R = viewRotation(0, 0);
  const ap = (p) => [0, 1, 2].map((r) => R[r][0] * p[0] + R[r][1] * p[1] + R[r][2] * p[2]);
  assert.ok(near3(ap([1, 0, 0]), [1, 0, 0]), 'L -> right');
  assert.ok(near3(ap([0, 0, 1]), [0, 1, 0]), 'S -> up');
  assert.ok(near3(ap([0, -1, 0]), [0, 0, 1]), 'A -> toward the viewer');
  assert.ok(viewRotation(0, 0.5)[2][2] > 0, 'pitch > 0 looks from above');
  for (const [y, p] of [[0.3, -0.7], [2, 1.2], [-3, 0.1]]) {
    const M = viewRotation(y, p);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) assert.ok(near(M[a][0] * M[b][0] + M[a][1] * M[b][1] + M[a][2] * M[b][2], a === b ? 1 : 0, 1e-9));
  }
  assert.equal(clampPitch(3), 1.5); assert.equal(clampZoom3d(0.1), 0.5); assert.equal(clampZoom3d(99), 8);
});

test('rayMatrix: the view centre is the volume centre at every angle; viewHalf keeps the short side at 1/zoom', () => {
  const g = planGrid([STACKS[AX]], volumeBudget(8));
  for (const v of [DEFAULT_VIEW, { yaw: 1, pitch: -0.4, zoom: 2 }]) assert.ok(near3(apply4(rayMatrix(g, v), [0, 0, 0]), [0.5, 0.5, 0.5], 1e-9));
  const id = mul4(invAffine(g.m), g.m);
  for (let k = 0; k < 16; k++) assert.ok(near(id[k], k % 5 === 0 ? 1 : 0, 1e-9));
  assert.throws(() => invAffine(new Float64Array(16)), RangeError);
  assert.deepEqual(viewHalf(2, 1), [2, 1]); assert.deepEqual(viewHalf(0.5, 2), [0.5, 1]);
});

test('slicePlane: passes through the slice in patient space, any series on any grid; its normal faces the viewer', () => {
  const set = mergeSet(STACKS, AX, true).map((k) => STACKS[k]);
  const g = planGrid(set, volumeBudget(8));
  for (const [k, i] of [[AX, 100], [4, 300], [5, 10]]) {
    const st = STACKS[k], pos = slicePos(st, i);
    for (const view of [DEFAULT_VIEW, { yaw: 2.5, pitch: -0.6, zoom: 1 }]) {
      const pl = slicePlane(g, pos, st.dir, view);
      assert.ok(near(Math.hypot(...pl.n), 1, 1e-9));
      const onPlane = texToPatient(g, pl.n.map((v) => v * pl.c));
      assert.ok(near(Math.abs((onPlane[0] - pos[0]) * st.dir[0] + (onPlane[1] - pos[1]) * st.dir[1] + (onPlane[2] - pos[2]) * st.dir[2]), 0, 1e-6));
      const A = rayMatrix(g, view);
      const toward = apply4(A, [0, 0, 1], 0);                          // the view's +z in texture space
      assert.ok(pl.n[0] * toward[0] + pl.n[1] * toward[1] + pl.n[2] * toward[2] >= -1e-9, 'the removed side faces the viewer');
    }
  }
});

test('boxHit / clipRay: through, missing, parallel; a cut keeps the far side and says when the ray enters through it', () => {
  assert.deepEqual(boxHit([0.5, 0.5, -1], [0, 0, 1]), [1, 2]);
  assert.equal(boxHit([2, 0.5, -1], [0, 0, 1]), null);
  assert.equal(boxHit([0.5, 0.5, 3], [0, 0, 1]), null);
  assert.deepEqual(boxHit([0.5, 0.5, 0.5], [1, 0, 0]), [0, 0.5]);
  const I = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.5, 0.5, 2.5, 1]);   // view = texture shifted
  const plane = { n: [0, 0, 1], c: 0.4 };                                                     // remove z > 0.4
  const r = clipRay(I, 0, 0, true, plane);
  assert.ok(r.viaFace && near(r.o[2] + r.t0 * r.d[2], 0.4));
  assert.equal(clipRay(I, 0, 0, false, plane).viaFace, false);
  const side = Float64Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0.7, 1]);   // rays along -x at z = 0.7 + ...
  assert.equal(clipRay(side, 0, 0, true, plane), null, 'level ray on the removed side');
});

test('pickPoint: the first surface, the brightest voxel for a projection, the slice when entering through the cut, null on air', () => {
  const st = tiny([1, 0, 0, 0, 1, 0], [0, 0, 0], [0, 0, 31], 32);
  const stk = { ...st, cols: 32, rows: 32 };
  const g = planGrid([stk], BIG), dims = g.dims, vol = new Uint8Array(dims.nx * dims.ny * dims.nz);
  assert.deepEqual(dims, { nx: 32, ny: 32, nz: 32 });
  for (let z = 19; z < 26; z++) vol.fill(200, z * 1024, (z + 1) * 1024);
  const front = { yaw: 0, pitch: 0, zoom: 1 }, A = rayMatrix(g, front), step = g.voxel / g.radius / 2;
  const yAt = (w) => { const c = apply4(A, [0, 0, 0]), u = apply4(A, [0, 1, 0]); return (w - c[2]) / (u[2] - c[2]); };
  const surf = { kind: 'surface', level: 100 / 255, step, cut: false, plane: null, faceLevel: 0.1 };
  assert.ok(near(pickPoint(vol, dims, A, 0, yAt(0.7), surf)[2], 0.7, 0.02));
  assert.equal(pickPoint(vol, dims, A, 0, yAt(0.3), surf), null, 'nothing but air');
  assert.ok(near(pickPoint(vol, dims, A, 0, yAt(0.7), { ...surf, kind: 'mip' })[2], 0.7, 0.02));
  assert.equal(pickPoint(vol, dims, A, 50, 50, surf), null, 'off the box');
  const above = { yaw: 0, pitch: 0.6, zoom: 1 }, B = rayMatrix(g, above);
  const planeAt = (i) => slicePlane(g, slicePos(stk, i), stk.dir, above);
  const p = pickPoint(vol, dims, B, 0, 0, { ...surf, cut: true, plane: planeAt(22) });
  assert.ok(near(p[2], 22.5 / 32, 1e-6), 'stops on the cut face inside the slab');
  const q = pickPoint(vol, dims, B, 0, 0, { ...surf, cut: true, plane: planeAt(29) });
  assert.ok(near(q[2], 26 / 32, 0.03), 'the face is air: on down to the slab top');
});

test('slicePick: the current series when it holds the point, else the series that does, else the current one clamped', () => {
  const a = tiny([1, 0, 0, 0, 1, 0], [0, 0, 0], [0, 0, 15]);
  const b = tiny([1, 0, 0, 0, 1, 0], [0, 0, 20], [0, 0, 35]);
  assert.deepEqual(slicePick([a, b], 0, [5, 5, 7.2]), { s: 0, i: 7 });
  assert.deepEqual(slicePick([a, b], 0, [5, 5, 30]), { s: 1, i: 10 });
  assert.deepEqual(slicePick([null, a, b], 2, [5, 5, 3]), { s: 1, i: 3 });
  assert.deepEqual(slicePick([a, b], 0, [5, 5, 18]), { s: 0, i: 15 }, 'between the two: the current one, clamped');
  assert.deepEqual(slicePick([a, b], 0, [99, 5, 7]), { s: 0, i: 7 }, 'beside the slice: the current one, nearest slice');
  assert.equal(slicePick([null], 0, [0, 0, 0]), null);
});

test('axisLabels: facing the patient shows L right and H (head) up, A / P point out of the screen and stay hidden', () => {
  const l = Object.fromEntries(axisLabels({ yaw: 0, pitch: 0 }).map((e) => [e.t, e]));
  assert.ok(l.L.show && near(l.L.x, 1) && near(l.L.y, 0));
  assert.ok(l.R.show && near(l.R.x, -1));
  assert.ok(l.H.show && near(l.H.y, 1) && l.F.show && near(l.F.y, -1), 'H / F, the letters of the slice view');
  assert.ok(!l.A.show && !l.P.show && l.A.front && !l.P.front);
  const side = Object.fromEntries(axisLabels({ yaw: Math.PI / 2, pitch: 0 }).map((e) => [e.t, e]));
  assert.ok(side.A.show && side.P.show && !side.L.show);
});

test('uneven stacks: flagged from the neighbours of the ends; withPositions keeps one image per position, ends by position', () => {
  const zs = [0, 2, 4, 6, 8, 14, 20, 26, 32, 38];
  const h = (z) => ({ cols: 16, rows: 16, spacing: { r: 1, c: 1 }, iop: [1, 0, 0, 0, 1, 0], ipp: [0, 0, z], modality: 'CT' });
  const st = stackInfo(h(zs[0]), h(zs[9]), 10, h(zs[1]), h(zs[8]));
  assert.ok(st && st.uneven, 'first step 2 mm, average 4.2 mm: uneven');
  assert.ok(!stackInfo(h(0), h(18), 10, h(2), h(16)).uneven, 'even');
  const w = withPositions(st, zs.map((z) => [0, 0, z]));
  assert.equal(w.gap, 2); assert.equal(w.maxGap, 6); assert.deepEqual(w.ends, [0, 9]);
  for (const [i, z] of zs.entries()) assert.deepEqual(slicePos(w, i), [0, 0, z]);
  // two images per position, as a DWI series: b0 then b1000 at each position - the first of each is used
  const dup = withPositions({ ...st, n: 6 }, [[0, 0, 0], [0, 0, 0], [0, 0, 5], [0, 0, 5], [0, 0, 10], [0, 0, 10]]);
  assert.deepEqual([...dup.use], [1, 0, 1, 0, 1, 0]); assert.equal(dup.gap, 5);
  assert.equal(withPositions(st, zs.map(() => null)), null, 'no positions: no stack');
  assert.equal(withPositions(st, zs.map(() => [0, 0, 7])), null, 'one position: no stack');
});

test('uneven stacks: chooseSlices spaces by position with each slice its own spacing; a tap picks the nearest used slice', () => {
  const zs = [0, 2, 4, 6, 8, 14, 20, 26, 32, 38];
  const h = (z) => ({ cols: 16, rows: 16, spacing: { r: 1, c: 1 }, iop: [1, 0, 0, 0, 1, 0], ipp: [0, 0, z], modality: 'CT' });
  const w = withPositions(stackInfo(h(0), h(38), 10, h(2), h(32)), zs.map((z) => [0, 0, z]));
  const g = planGrid([w], BIG);
  assert.ok(near(g.vox[2], 2, 1e-9), 'the grid keeps the 2 mm part');
  const c = chooseSlices(g, w);
  assert.deepEqual(c.list, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(c.sides, [[3, 1], [1, 1], [1, 1], [1, 1], [1, 3], [3, 3], [3, 3], [3, 3], [3, 3], [3, 3]], 'half the way to each neighbour');
  const hw = withPositions(w, [0, 1, 2, 3, 4, 15, 16, 17, 18, 19].map((z) => [0, 0, z]));
  const holed = chooseSlices(planGrid([hw], BIG), hw);
  assert.deepEqual(holed.sides[4], [0.5, 0.5], 'a hole (11 mm where 1 mm is usual) is not stretched over');
  assert.deepEqual(slicePick([w], 0, [5, 5, 15]), { s: 0, i: 5 });
  assert.deepEqual(slicePick([w], 0, [5, 5, 3.2]), { s: 0, i: 2 });
});

test('slabFor / finishVolume: what only a stand-in reached goes back to no data; a slice\'s own slab stays', () => {
  const st = tiny([1, 0, 0, 0, 1, 0], [0, 0, 0], [0, 0, 15]);
  const g = planGrid([st], BIG), buf = volumeBuffers(g.dims);
  const flat = (v) => new Uint8Array(256).fill(v);
  const a = slabFor(1, 8, g.voxel);
  assert.ok(a.half > a.final && near(a.final, 0.5 + g.voxel * 0.01));
  placeSlice(g, buf, st, slicePos(st, 4), flat(40), 1, 0, R255, a.half, -Infinity, a.final);
  const at = (z) => buf.vol[(z * 16 + 8) * 16 + 8];
  assert.equal(at(7), 40, 'the stand-in reaches layer 7 while the build runs');
  assert.ok(finishVolume(buf) > 0);
  assert.equal(at(4), 40, 'its own layer stays');
  assert.equal(at(7), 0, 'the stand-in reach goes');
});

test('placeSlice: a tie in quantised distance never hands a covered voxel to a slice outside its slab (no empty layers)', () => {
  // 0.3 mm slices on 0.42 mm layers (the demo's coronal series on a 512-layer grid): every layer centre lies within
  // 0.15 mm of some slice, so after finishVolume no layer may be empty
  const n = 100, st = stackInfo({ cols: 8, rows: 8, spacing: { r: 1, c: 1 }, iop: [1, 0, 0, 0, 1, 0], ipp: [0, 0, 0], modality: 'CT' }, { cols: 8, rows: 8, iop: [1, 0, 0, 0, 1, 0], ipp: [0, 0, 0.3 * (n - 1)] }, n);
  const g = planGrid([st], { maxXY: 8, maxZ: Math.round((0.3 * n) / 0.42) });
  assert.ok(g.vox[2] > 0.4 && g.vox[2] < 0.44, `layer ${g.vox[2]}`);
  const c = chooseSlices(g, st), buf = volumeBuffers(g.dims), px = new Uint8Array(64).fill(100);
  for (const e of buildPlan([c.list])) {
    const sl = slabFor(c.spacing, e.reach, g.voxel);
    placeSlice(g, buf, st, slicePos(st, e.i), px, 1, 0, R255, sl.half, -Infinity, sl.final);
  }
  finishVolume(buf);
  const empty = [];
  for (let z = 0; z < g.dims.nz; z++) if (!buf.vol[(z * g.dims.ny + 4) * g.dims.nx + 4]) empty.push(z);
  assert.deepEqual(empty, [], `empty layers ${empty.slice(0, 8).join(',')}`);
});

test('isTap: short and still only', () => {
  assert.ok(isTap(120, 2)); assert.ok(!isTap(800, 2)); assert.ok(!isTap(120, 30));
});

test('a series without any position tags stays a stack placed by its slice thickness after the positions are read', () => {
  const h = { iop: null, ipp: null, spacing: { r: 1, c: 0.5 }, thickness: null, cols: 8, rows: 8, frameUID: null, modality: 'CT', samples: 1, frames: 1 };
  const st = stackInfo(h, h, 5, h, h);
  assert.ok(st && !st.positioned && readAllPositions(st, false));
  const w = withPositions(st, [null, null, null, null, null]);
  assert.ok(w && !w.positioned && w.pos === null && w.use === null, 'kept as it was');
  assert.equal(planGrid([w], BIG).dims.nz, 5);
  // the distance is made up, and says so; X-ray pictures without positions are views, no stack
  assert.ok(st.gapGuessed && w.gapGuessed && !('gapGuessed' in stackInfo({ ...h, thickness: 2 }, h, 5, h, h)));
  assert.equal(stackInfo({ ...h, modality: 'DX' }, h, 5, h, h), null);
});
