// ClearEvo.com DICOM Viewer - the Rust 3D engine (WebAssembly) against the JavaScript engine it replaced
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

// Every function of public/dicom/vol-logic.js (rust/dicom3d) gives the answer test/dicom_vol_oracle.js (the 1.9.0
// JavaScript engine) gives, over random stacks of any orientation, uneven ones, holes, CT padding, every look and
// view; a built volume must match byte for byte. slicePick differs on purpose for stacks read slice by slice (a tap in
// one series' hole goes to the series drawn there: test/review/opus_d3_r4_hole_pick.test.js). Numbers may differ in the last bits only where the two use
// different sin / cos (the view functions).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as W from '../public/dicom/vol-logic.js';
import * as J from './dicom_vol_oracle.js';

const root = new URL('..', import.meta.url).pathname;

// seeded: a failure names its seed
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

// plain data for comparing: typed arrays as arrays, numbers within tol (0 = exact)
function same(a, b, tol, path = '') {
  if (ArrayBuffer.isView(a)) a = Array.from(a);
  if (ArrayBuffer.isView(b)) b = Array.from(b);
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return;
    if (a === b) return;
    assert.ok(tol > 0 && Math.abs(a - b) <= tol * Math.max(1, Math.abs(a)), `${path}: ${a} vs ${b}`);
    return;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    assert.equal(a, b, path);
    return;
  }
  if (Array.isArray(a)) {
    assert.ok(Array.isArray(b) && a.length === b.length, `${path}: length ${a.length} vs ${b && b.length}`);
    a.forEach((v, k) => same(v, b[k], tol, `${path}[${k}]`));
    return;
  }
  const ka = Object.keys(a).filter((k) => a[k] !== undefined).sort(), kb = Object.keys(b).filter((k) => b[k] !== undefined).sort();
  assert.deepEqual(ka, kb, `${path}: keys`);
  for (const k of ka) same(a[k], b[k], tol, `${path}.${k}`);
}
// both throw (the same kind) or both answer the same
function both(name, args, tol = 0) {
  let ja, je, wa, we;
  try { ja = J[name](...structuredClone(args)); } catch (e) { je = e; }
  try { wa = W[name](...structuredClone(args)); } catch (e) { we = e; }
  if (je || we) {
    assert.ok(je && we, `${name}: ${je ? 'only JS threw ' + je.message : 'only Rust threw ' + we.message}`);
    assert.equal(we.constructor.name, je.constructor.name, `${name}: error kind`);
    return [undefined, undefined];
  }
  same(wa, ja, tol, name);
  return [ja, wa];
}

function rot(r) {
  // a random orthonormal row / column pair, sometimes axis-aligned, sometimes tilted a little
  const kind = r();
  if (kind < 0.3) return pick(r, [[1, 0, 0, 0, 1, 0], [0, 1, 0, 0, 0, -1], [1, 0, 0, 0, 0, -1]]);
  const a = (r() - 0.5) * (kind < 0.6 ? 0.3 : 6), b = (r() - 0.5) * (kind < 0.6 ? 0.3 : 6);
  const x = [Math.cos(a), Math.sin(a), 0];
  const y0 = [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)];
  return [...x, ...y0];
}
function header(r, iop, ipp, cols, rows, ps, th, extra = {}) {
  return { iop, ipp, spacing: { r: ps, c: ps }, thickness: th, cols, rows, frameUID: '1.2.3', modality: 'CT', samples: 1, frames: 1, ...extra };
}
// a random stack: n slices, one orientation, even or with a changed spacing / hole / duplicate positions
// what the random inputs covered: the suite fails when it stops covering it
const seen = { stacks: 0, none: 0, uneven: 0, withPos: 0, oblique: 0, builds: 0, voxels: 0 };
function randomStack(r) {
  const iop = rot(r), N = [iop[1] * iop[5] - iop[2] * iop[4], iop[2] * iop[3] - iop[0] * iop[5], iop[0] * iop[4] - iop[1] * iop[3]];
  const n = 2 + Math.floor(r() * 30), cols = 2 + Math.floor(r() * 12), rows = 2 + Math.floor(r() * 12);
  const ps = pick(r, [0.5, 1, 1.25, 2]), gap = pick(r, [0.6, 1, 2, 3]);
  const o = [(r() - 0.5) * 40, (r() - 0.5) * 40, (r() - 0.5) * 40];
  const zs = [];
  let z = 0;
  for (let i = 0; i < n; i++) {
    zs.push(z);
    const odd = r();
    z += odd < 0.05 ? 0 : odd < 0.12 ? gap * 4 : odd < 0.2 ? gap * 2 : gap;
  }
  const ipps = zs.map((v) => [o[0] + N[0] * v, o[1] + N[1] * v, o[2] + N[2] * v]);
  const h = (i) => header(r, iop, ipps[i], cols, rows, ps, gap);
  let st = J.stackInfo(h(0), h(n - 1), n, n >= 4 ? h(1) : null, n >= 4 ? h(n - 2) : null);
  const wst = W.stackInfo(h(0), h(n - 1), n, n >= 4 ? h(1) : null, n >= 4 ? h(n - 2) : null);
  same(wst, st, 0, 'stackInfo');
  if (!st) seen.none++; else { seen.stacks++; if (st.uneven) seen.uneven++; if (Math.abs(st.N[2]) < 0.99) seen.oblique++; }
  if (st && (st.uneven || r() < 0.3)) {
    const holed = ipps.map((p) => (r() < 0.1 ? null : p));
    const [jw] = both('withPositions', [st, holed]);
    if (jw) { st = jw; seen.withPos++; }
  }
  return st;
}

test('the embedded wasm is built from the Rust sources as they are', () => {
  const want = readFileSync(`${root}rust/dicom3d_wasm/wasm.sha256`, 'utf8').trim();
  const have = execFileSync(`${root}rust/dicom3d_wasm/sources.sh`).toString().trim();
  assert.equal(have, want, 'run rust/dicom3d_wasm/build_wasm.sh');
});

test('small functions on edge inputs', () => {
  for (const s of ['1\\0.5\\-2', ' 1.5e2\\.5\\5.', '1\\x\\3', '1\\2', '', '\\\\', 'Infinity\\1\\2', '-0\\+3\\4z', null, 12, '1e\\2E+1\\3'])
    for (const c of [1, 2, 3]) both('dsNums', [s, c]);
  for (const m of [undefined, 0, 1, 2, 3, 4, 6, 8, 16, NaN]) both('volumeBudget', [m]);
  for (const a of [[true], [false, 40, 400], [false, NaN, NaN], [false, 10, 1], [false, undefined, 700]]) both('storeRange', a);
  for (const v of [-2000, -1024, 0, 300, 3071, 9000]) both('toNorm', [v, { lo: -1024, hi: 3071 }]);
  for (const k of ['surface', 'mip', 'xray']) for (const ct of [true, false]) {
    both('levelRange', [k, ct]);
    for (const l of [0, 0.17, 0.33, 0.5, 0.999, 1]) both('levelText', [k, ct, l]);
  }
  for (const t of [0, 3, 8, 100, 254]) { both('looks', [true, t]); both('looks', [false, t]); }
  for (const [ms, px] of [[0, 0], [449, 7.9], [450, 0], [10, 8]]) both('isTap', [ms, px]);
  for (const p of [-9, -1.5, 0, 1.49, 2]) both('clampPitch', [p]);
  for (const z of [0, 0.5, 3, 8, 100]) both('clampZoom3d', [z]);
  for (const a of [0.3, 1, 2.5]) for (const z of [0.5, 1, 4]) both('viewHalf', [a, z]);
  for (const sp of [1, 2.5, 0.6]) for (const reach of [1, 2, 8]) both('slabFor', [sp, reach, 0.5]);
  both('invAffine', [new Float64Array(16)]);
  both('invAffine', [Float64Array.from([2, 0, 0, 0, 0, 3, 0, 0, 1, 0, 4, 0, 5, 6, 7, 1])]);
  both('mul4', [[...Array(16).keys()], [...Array(16).keys()].reverse()]);
  both('apply4', [[...Array(16).keys()], [1, 2, 3]]);
  both('apply4', [[...Array(16).keys()], [1, 2, 3], 0]);
  both('boxHit', [[0.5, 0.5, 3], [0, 0, -1]]);
  both('boxHit', [[2, 0.5, 3], [0, 0, -1]]);
  both('boxHit', [[0.5, 0.5, 0.5], [0.3, -0.2, 0.9]]);
  const h = new Uint32Array(256);
  for (let i = 0; i < 256; i++) h[i] = (i * 37) % 11 + (i > 120 ? 40 : 0);
  both('otsu', [h]);
  both('otsu', [new Uint32Array(256)]);
  both('histogram', [Uint8Array.from([0, 1, 1, 255, 7])]);
  both('frameHistogram', [Int16Array.from([-1024, -500, 0, 40, 3000, 5000, -3000]), 1, 0, { lo: -1024, hi: 3071 }, 1]);
  both('frameHistogram', [Uint16Array.from({ length: 300 }, (_, k) => k * 3), 1, -1024, { lo: -1024, hi: 3071 }]);
  // headers that are not stacks
  const base = header(null, [1, 0, 0, 0, 1, 0], [0, 0, 0], 8, 8, 1, 1);
  for (const [a, b, n] of [[base, { ...base, ipp: [0, 0, 9] }, 1], [base, base, 10], [{ ...base, samples: 3 }, { ...base, ipp: [0, 0, 9] }, 10],
    [{ ...base, frames: 5 }, { ...base, ipp: [0, 0, 9] }, 10], [base, { ...base, cols: 9, ipp: [0, 0, 9] }, 10],
    [base, { ...base, iop: [0, 1, 0, 0, 0, 1], ipp: [0, 0, 9] }, 10], [{ ...base, iop: [1, 0, 0, 1, 0, 0] }, { ...base, ipp: [0, 0, 9] }, 10],
    [{ ...base, iop: null, ipp: null }, { ...base, ipp: null }, 10], [base, { ...base, ipp: [90, 0, 0] }, 10],
    [{ ...base, iop: [1, null, 0, 0, 1, 0] }, { ...base, ipp: [0, 0, 9] }, 10], [{ ...base, iop: [1, 0, 0] }, { ...base, ipp: [0, 0, 9] }, 10],
    [{ ...base, spacing: null, thickness: NaN }, { ...base, ipp: [0, 0, 900] }, 10], [null, base, 10]])
  {
    // the one thing the old engine did not say: that nothing in the file gives the distance between the images
    const wst = W.stackInfo(a, b, n);
    if (wst && wst.gapGuessed) {
      assert.ok(!wst.positioned && !(a.thickness > 0));
      delete wst.gapGuessed;
      same(wst, J.stackInfo(a, b, n), 0, 'stackInfo');
    } else both('stackInfo', [a, b, n]);
  }
});

test('random stacks: grid, chosen slices, plan, merge, pick', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    const stacks = [];
    for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) stacks.push(r() < 0.1 ? null : randomStack(r));
    for (const ct of [true, false]) for (let ref = 0; ref < stacks.length; ref++) both('mergeSet', [stacks, ref, ct]);
    const set = stacks.filter(Boolean);
    if (!set.length) continue;
    for (const st of set) both('readAllPositions', [st, r() < 0.5]);
    const budget = pick(r, [{ maxXY: 4096, maxZ: 4096 }, { maxXY: 16, maxZ: 24 }, W.volumeBudget(2)]);
    const [g] = both('planGrid', [set, budget]);
    const chosen = set.map((st) => both('chooseSlices', [g, st])[0]);
    both('buildPlan', [chosen.map((c) => c.list)]);
    chosen.forEach((c) => { for (let j = 0; j < c.list.length; j++) for (const reach of [1, 4]) both('slabOf', [c, j, reach, g.voxel]); });
    for (const st of set) for (let i = 0; i < st.n; i += 3) both('slicePos', [st, i]);
    const view = { yaw: (r() - 0.5) * 7, pitch: (r() - 0.5) * 3, zoom: 1 };
    both('viewRotation', [view.yaw, view.pitch], 1e-12);
    both('axisLabels', [view], 1e-12);
    const [A] = both('rayMatrix', [g, view], 1e-9);
    const st0 = set[0];
    const [pl] = both('slicePlane', [g, J.slicePos(st0, 0), st0.N, view], 1e-9);
    for (let k = 0; k < 6; k++) {
      const sx = (r() - 0.5) * 2.5, sy = (r() - 0.5) * 2.5;
      both('clipRay', [A, sx, sy, k % 2 === 1, pl], 1e-9);
      const P = J.texToPatient(g, [r(), r(), r()]);
      both('texToPatient', [g, [0.2, 0.5, 0.9]]);
      // stacks read slice by slice: a tap in one's hole goes to the series drawn there (round 4) - no longer the oracle's
      if (!stacks.some((x) => x && x.pos)) both('slicePick', [stacks, Math.floor(r() * stacks.length), P]);
    }
  }
});

test('random builds: the volume is the same byte for byte, any orientation, CT padding, stand-ins, finishing', () => {
  for (let seed = 1000; seed < 1120; seed++) {
    const r = rng(seed);
    const set = [];
    for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) { const st = randomStack(r); if (st) set.push(st); }
    if (!set.length) continue;
    const ct = r() < 0.6;
    const g = J.planGrid(set, pick(r, [{ maxXY: 32, maxZ: 40 }, { maxXY: 20, maxZ: 20 }]));
    const chosen = set.map((st) => J.chooseSlices(g, st));
    let plan = J.buildPlan(chosen.map((c) => c.list));
    if (r() < 0.3) plan = plan.slice().reverse();
    const jb = J.volumeBuffers(g.dims), wb = W.volumeBuffers(g.dims);
    const range = J.storeRange(ct, 100, 300);
    const pxOf = (st, i) => {
      const T = pick(r, [Int16Array, Uint16Array, Uint8Array, Float32Array]);
      const px = new T(st.cols * st.rows);
      for (let k = 0; k < px.length; k++) px[k] = ct && r() < 0.2 ? (T === Int16Array ? -1024 : 0) : Math.floor(r() * 250) + i;
      return px;
    };
    for (const e of plan) {
      const st = set[e.s], slab = J.slabOf(chosen[e.s], e.j, e.reach, g.voxel);
      const px = pxOf(st, e.i), pos = J.slicePos(st, e.i), icept = px instanceof Int16Array ? 0 : -1024;
      const pad = ct ? J.CT_PAD : -Infinity;
      const zj = J.placeSlice(g, jb, st, pos, px, 1, icept, range, slab.half, pad, slab.final);
      const zw = W.placeSlice(g, wb, st, pos, px, 1, icept, range, slab.half, pad, slab.final);
      same(zw, zj, 0, `seed ${seed} placeSlice`);
    }
    assert.equal(W.finishVolume(wb), J.finishVolume(jb), `seed ${seed} finishVolume`);
    seen.builds++;
    for (let k = 0; k < jb.vol.length; k++) if (jb.vol[k]) seen.voxels++;
    let diff = 0;
    for (let k = 0; k < jb.vol.length; k++) if (jb.vol[k] !== wb.vol[k] || jb.qual[k] !== wb.qual[k]) diff++;
    assert.equal(diff, 0, `seed ${seed}: ${diff} voxels differ`);
    // the tap on the built volume, from the module's own copy and from a plain copy
    const A = J.rayMatrix(g, J.DEFAULT_VIEW);
    for (const kind of ['surface', 'mip', 'xray']) {
      const opt = { kind, level: 0.3, step: 0.004, cut: false, plane: null, faceLevel: 0.2 };
      for (const [sx, sy] of [[0, 0], [0.3, -0.2], [-0.6, 0.5]]) {
        const pj = J.pickPoint(jb.vol, g.dims, A, sx, sy, opt);
        same(W.pickPoint(wb.vol, g.dims, A, sx, sy, opt), pj, 1e-9, `seed ${seed} pick ${kind}`);
        same(W.pickPoint(Uint8Array.from(jb.vol), g.dims, A, sx, sy, opt), pj, 1e-9, `seed ${seed} pick copy`);
      }
    }
    W.volumeFree(wb);
  }
});

test('the random inputs covered what they are for', () => {
  assert.ok(seen.stacks > 300 && seen.uneven > 40 && seen.withPos > 100 && seen.oblique > 100, JSON.stringify(seen));
  assert.ok(seen.builds > 80 && seen.voxels > 100000, JSON.stringify(seen));
});

test('a buffer the module did not make is placed through a copy; a freed one reads empty', () => {
  const st = J.stackInfo(header(null, [1, 0, 0, 0, 1, 0], [0, 0, 0], 4, 4, 1, 1), header(null, [1, 0, 0, 0, 1, 0], [0, 0, 3], 4, 4, 1, 1), 4);
  const g = J.planGrid([st], { maxXY: 99, maxZ: 99 });
  const mine = J.volumeBuffers(g.dims), theirs = W.volumeBuffers(g.dims), px = new Uint8Array(16).fill(77);
  same(W.placeSlice(g, mine, st, [0, 0, 2], px, 1, 0, { lo: 0, hi: 255 }, 0.5), J.placeSlice(g, J.volumeBuffers(g.dims), st, [0, 0, 2], px, 1, 0, { lo: 0, hi: 255 }, 0.5), 0);
  W.placeSlice(g, theirs, st, [0, 0, 2], px, 1, 0, { lo: 0, hi: 255 }, 0.5);
  assert.deepEqual(Array.from(mine.vol), Array.from(theirs.vol));
  W.volumeFree(theirs);
  assert.equal(theirs.vol.length, 0);
  assert.throws(() => W.finishVolume(theirs));
});
