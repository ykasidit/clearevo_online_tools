// ClearEvo.com DICOM Viewer - the 3D panel's engine (rust/dicom3d, as WebAssembly) behind the page's functions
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
// Every decision is in Rust (rust/dicom3d: stacks, grid, slice placement, view, pick), the same engine any native
// shell uses; this file only moves arguments in and answers out. A call is JSON {f, a} through the module's input
// buffer; a slice's pixels go through its pixel buffer; a volume stays inside the module (a handle) and the page
// reads it through views that are made again whenever the module's memory grows. Same functions and answers as
// the JavaScript engine they replace (test/dicom_vol_parity.test.js against test/dicom_vol_oracle.js).
/** @typedef {{ memory: WebAssembly.Memory, d3_in: (n: number) => number, d3_px: (n: number) => number,
 *  d3_call: (n: number) => number, d3_out: () => number, d3_vol: (h: number) => number,
 *  d3_qual: (h: number) => number }} D3Exports */

/** @type {WebAssembly.Module | null} */
let mod = null;
/** @type {D3Exports | null} */
let ex = null;
/** @type {'idle' | 'loading' | 'ready' | 'nofile' | 'none'} */
let state = 'idle';
const exportsOf = (instance) => /** @type {D3Exports} */ (/** @type {unknown} */ (instance.exports));
// The engine is 700 KB: the page asks for it once it is up itself (the slice view never waits for it), and lives
// without it - no WebAssembly ('none') or the file not to be had ('nofile') cost the 3D view, nothing else.
export async function engineLoad() {
  if (state !== 'idle') return;
  state = 'loading';
  let file;
  try { file = await import('./vol-logic-wasm-bytes.js'); } catch { state = 'nofile'; return; }
  try {
    const r = await WebAssembly.instantiate(Uint8Array.from(atob(file.WASM_B64), (c) => c.charCodeAt(0)));
    mod = r.module;
    ex = exportsOf(r.instance);
    readConsts();
    state = 'ready';
  } catch { state = 'none'; }
}
export function engineReady() { return ex !== null; }
/** idle (not asked for yet) / loading / ready / nofile / none (cannot run here, or it crashed and did not come back) */
export function engineState() { return state === 'ready' && !ex ? 'none' : state; }
// an older Chrome makes a module this size only asynchronously on a page: until then there is no engine
async function restart() {
  try {
    const instance = await WebAssembly.instantiate(/** @type {WebAssembly.Module} */ (mod));
    if (!ex) ex = exportsOf(instance);
  } catch { /* none */ }
}
// a call into the module; one that crashed it (out of memory) leaves it unusable: a fresh one takes its place, the
// volumes of the old one are gone
function guarded(fn) {
  if (!ex) throw new Error('the 3D engine could not start');
  try { return fn(); } catch (e) {
    try { ex = exportsOf(new WebAssembly.Instance(/** @type {WebAssembly.Module} */ (mod))); } catch { ex = null; void restart(); }
    throw new Error(`the 3D engine stopped, probably out of memory (${e instanceof Error ? e.message : e})`, { cause: e });
  }
}
const enc = new TextEncoder(), dec = new TextDecoder();

// typed arrays go as plain arrays; NaN / Infinity go as null (the engine reads null as "not a number")
const plain = (_k, v) => (ArrayBuffer.isView(v) ? Array.from(/** @type {any} */ (v)) : v);

function call(f, ...a) {
  const req = enc.encode(JSON.stringify({ f, a }, plain));
  const r = JSON.parse(guarded(() => {
    const p = ex.d3_in(req.length);
    new Uint8Array(ex.memory.buffer, p, req.length).set(req);
    const n = ex.d3_call(req.length);
    return dec.decode(new Uint8Array(ex.memory.buffer, ex.d3_out(), n));
  }));
  if (r.err)
    throw r.err === 'RangeError' ? new RangeError(r.msg) : new TypeError(r.msg);
  return r.ok;
}

/** @type {Array<[any, string]>} */
const TYPES = [[Uint8Array, 'u8'], [Int8Array, 'i8'], [Uint16Array, 'u16'], [Int16Array, 'i16'], [Uint32Array, 'u32'],
  [Int32Array, 'i32'], [Float32Array, 'f32'], [Float64Array, 'f64']];
// pixels (any typed array, or a plain array) into the module's pixel buffer: [type, count]
function putPixels(px) {
  let a = px;
  let t = TYPES.find(([T]) => a instanceof T);
  if (!t) {
    a = Float64Array.from(px, Number);
    t = TYPES[7];
  }
  guarded(() => {
    const p = ex.d3_px(a.byteLength);
    new Uint8Array(ex.memory.buffer, p, a.byteLength).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  });
  return [t[1], a.length];
}

const f64 = (m) => Float64Array.from(m);
// the engine's constants, there once it is loaded
export let CT_LO = NaN, CT_HI = NaN, CT_PAD = NaN, SWIM_PERSP = NaN;
export let DEFAULT_VIEW = Object.freeze({ yaw: 0, pitch: 0, zoom: 1 });
function readConsts() {
  const c = call('consts');
  ({ CT_LO, CT_HI, CT_PAD, SWIM_PERSP } = c);
  DEFAULT_VIEW = Object.freeze({ ...c.DEFAULT_VIEW });
}

export function mul4(a, b) { return f64(call('mul4', a, b)); }
export function invAffine(m) { return f64(call('invAffine', m)); }
export function apply4(m, p, w = 1) { return call('apply4', m, p, w); }
export function dsNums(s, count) { return call('dsNums', s == null ? null : String(s), count); }
export function volumeBudget(deviceMemory) { return call('volumeBudget', deviceMemory || null); }
export function stackInfo(hFirst, hLast, n, hSecond = null, hPenult = null) { return call('stackInfo', hFirst, hLast, n, hSecond, hPenult); }
export function slicePos(st, i) { return st.pos && st.pos[i] ? st.pos[i] : call('slicePos', st, i); }
// insts: each image's instance number (or null), in file order; they tell which file of a position is missing
export function withPositions(st, ipps, insts = null) {
  const r = call('withPositions', st, ipps, insts && Array.from(insts, (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null)));
  // positions that were read end a guessed distance (r says it if it still is one)
  const known = { ...st };
  delete known.gapGuessed;
  return r && { ...known, ...r, use: r.use ? Uint8Array.from(r.use) : null };
}
export function readAllPositions(st, remote) { return call('readAllPositions', st || null, !!remote); }
export function mergeSet(stacks, ref, isCT) { return call('mergeSet', stacks, ref, !!isCT); }
export function planGrid(stacks, budget) {
  const g = call('planGrid', stacks, budget);
  return { ...g, m: f64(g.m) };
}
// the detail volume: a box around a point at the stacks' own sharpness ({center, half} mm), and the grid over the part
// of the stacks inside it (null when it misses them)
export function detailRegion(stacks, budget, center) { return call('detailRegion', stacks, budget, center); }
export function planGridIn(stacks, budget, region) {
  const g = call('planGridIn', stacks, budget, region);
  return g && { ...g, m: f64(g.m) };
}
export function chooseSlices(grid, st) { return call('chooseSlices', grid, st); }
export function buildPlan(lists) { return call('buildPlan', lists); }

// a volume inside the module: { h, dims, vol, qual } (vol / qual are views, made again after the memory grows);
// freed by volumeFree() or when the page lets go of it
const handleOf = new WeakMap();
const gone = new FinalizationRegistry(({ h, of }) => { if (of === ex) call('volumeFree', h); });
export function volumeBuffers(dims) {
  const { h } = call('volumeBuffers', dims);
  const n = dims.nx * dims.ny * dims.nz;
  let at = null, vol = null, qual = null;
  const of = ex;   // the module that holds it
  const o = { h, of, dims: { nx: dims.nx, ny: dims.ny, nz: dims.nz } };
  const views = () => {
    if (o.h < 0 || of !== ex)
      return false;
    if (at !== ex.memory.buffer) {
      at = ex.memory.buffer;
      vol = new Uint8Array(at, ex.d3_vol(h), n);
      qual = new Uint8Array(at, ex.d3_qual(h), n);
      handleOf.set(vol, h);
    }
    return true;
  };
  Object.defineProperty(o, 'vol', { enumerable: true, get: () => (views() ? vol : new Uint8Array(0)) });
  Object.defineProperty(o, 'qual', { enumerable: true, get: () => (views() ? qual : new Uint8Array(0)) });
  gone.register(o, { h, of }, o);
  return o;
}
// is the volume still there (it goes with a module that crashed)
export function volumeLive(buf) { return !!buf && buf.h >= 0 && buf.of === ex; }
export function volumeFree(buf) {
  if (!buf || !(buf.h >= 0))
    return;
  gone.unregister(buf);
  if (buf.of === ex)
    call('volumeFree', buf.h);
  buf.h = -1;
}
// a buffer the module did not make ({ vol, qual } arrays): placed through a copy
function withHandle(buf, dims, fn) {
  if (typeof buf.h === 'number' && buf.h >= 0) {
    if (buf.of !== ex)
      throw new Error('the 3D volume is gone');
    return fn(buf.h);
  }
  const t = volumeBuffers(dims);
  try {
    t.vol.set(buf.vol);
    t.qual.set(buf.qual);
    const r = fn(t.h);
    buf.vol.set(t.vol);
    buf.qual.set(t.qual);
    return r;
  } finally {
    volumeFree(t);
  }
}

export function storeRange(isCT, wc0, ww0) { return call('storeRange', !!isCT, wc0 ?? null, ww0 ?? null); }
export function toNorm(value, range) { return call('toNorm', value, range); }
export function placeSlice(grid, buf, st, pos, px, slope, icept, range, halfSlab, padAt = -Infinity, finalHalf = halfSlab) {
  return withHandle(buf, grid.dims, (h) => {
    const [t, n] = putPixels(px);
    return call('placeSlice', grid, h, st, pos, t, n, slope, icept, range, halfSlab, padAt === -Infinity ? null : padAt, finalHalf);
  });
}
export function histogram(layer, hist) {
  const h = hist || new Uint32Array(256);
  const [, n] = putPixels(layer instanceof Uint8Array ? layer : Uint8Array.from(layer));
  call('histogram', n).forEach((v, k) => { h[k] += v; });
  return h;
}
export function otsu(hist) { return call('otsu', hist); }
export function looks(isCT, otsuT) { return call('looks', !!isCT, otsuT); }
export function levelRange(kind, isCT) { return call('levelRange', kind, !!isCT); }
export function levelText(kind, isCT, level) { return call('levelText', kind, !!isCT, level); }
export function viewRotation(yaw, pitch) { return call('viewRotation', yaw, pitch); }
export function clampPitch(p) { return call('clampPitch', p); }
export function clampZoom3d(z) { return call('clampZoom3d', z); }
export function rayMatrix(grid, view) { return f64(call('rayMatrix', grid, view)); }
export function viewHalf(aspect, zoom) { return call('viewHalf', aspect, zoom); }
export function slicePlane(grid, pos, dir, view) { return call('slicePlane', grid, pos, dir, view); }
export function slicePlaneEye(grid, pos, dir, eye) { return call('slicePlaneEye', grid, pos, dir, eye); }
export function boxHit(o, d) { return call('boxHit', o, d); }
export function clipRay(A, sx, sy, cut, plane, persp = 0) { return call('clipRay', A, sx, sy, !!cut, plane || null, persp); }
// the camera ({ target, dist, yaw, pitch, pos }): it turns around a point ahead and swims in, through anything
export function camDefault(grid, view) { return call('camDefault', grid, view); }
export function camMatrix(grid, cam) { return f64(call('camMatrix', grid, cam)); }
export function camMove(grid, cam, right, up, fwd) { return call('camMove', grid, cam, right, up, fwd); }
export function camTurn(cam, dyaw, dpitch) { return call('camTurn', cam, dyaw, dpitch); }
export function camInside(grid, cam) { return call('camInside', grid, cam); }
// the fly-through: its start (above the top of the scan, looking straight down) and its end (the eye below the scan)
// over the point the eye looks at now (aim first, then fly), else the scan's middle
export function camTop(grid, cam = null) { return call('camTop', grid, cam); }
export function camBelow(grid, cam) { return call('camBelow', grid, cam); }
// is any part of the scan's box in the picture (half: viewHalf)
export function camSees(grid, cam, half) { return call('camSees', grid, cam, half); }
// does a texture-space plane {n, c} pass through the volume's box (a slice beyond a Detail box cuts nothing)
export function planeMeetsBox(pl) { return call('planeMeetsBox', pl); }
// a new volume seen from the eye's last direction, around the point it was aimed at (else its centre)
export function camAim(grid, yaw, pitch, target = null, eye = null) { return call('camAim', grid, yaw, pitch, target, eye); }
// a long press on the slice view: where the pressed pixel lies, and the eye facing that slice there (null: nothing to face)
export function slicePoint(ipp, X, Y, dc, dr, col, row) { return call('slicePoint', ipp, X, Y, dc, dr, col, row); }
export function camFace(grid, cam, p, nrm, up) { return call('camFace', grid, cam, p, nrm, up); }
export function flyReaches(grid, p) { return call('flyReaches', grid, p); }
// the see-through look: { look, levels (0..1), alphas }, and a layer's opacity for the slider
export function seeThrough(isCT, otsuT) { return call('seeThrough', !!isCT, otsuT); }
export function glassAlpha(alpha, level) { return call('glassAlpha', alpha, level); }
// a texture point -> where it lies on a slice's image: [su (4), sv (4)] for the shader
export function sliceMap(grid, ipp, X, Y, dc, dr, cols, rows) { return call('sliceMap', grid, ipp, X, Y, dc, dr, cols, rows); }
export function pickPoint(vol, dims, A, sx, sy, opt) {
  let src;
  const h = handleOf.get(vol);
  if (h !== undefined && vol.buffer === ex.memory.buffer && vol.byteLength) {
    src = { h };
  } else {
    const [, n] = putPixels(vol instanceof Uint8Array ? vol : Uint8Array.from(vol));
    src = { n };
  }
  return call('pickPoint', src, dims, A, sx, sy, { ...opt, cut: !!opt.cut, plane: opt.plane || null, persp: opt.persp || 0, level2: opt.level2 ?? null, slice: opt.slice || null, a3: opt.a3 ?? 1,
    alphas: opt.alphas || null, win: opt.win || null, air: opt.air || 0, mmPerUnit: opt.mmPerUnit || 0, huSpan: opt.huSpan || 0 });
}
export function slicePick(stacks, current, P, chosen = null, tol = 0, curI = null) { return call('slicePick', stacks, current, P, chosen, tol, curI); }
export function axisLabels(view) { return call('axisLabels', view); }
export function isTap(ms, movedPx) { return call('isTap', ms, movedPx); }
export function texToPatient(grid, p) { return call('texToPatient', grid, p); }
export function frameHistogram(px, slope, icept, range, step = 7) {
  const [t, n] = putPixels(px);
  return Uint32Array.from(call('frameHistogram', t, n, slope, icept, range, step));
}
export function slabFor(spacing, reach, voxel) { return call('slabFor', spacing, reach, voxel); }
export function slabOf(chosen, j, reach, voxel) { return call('slabOf', chosen, j, reach, voxel); }
export function finishVolume(buf) {
  return withHandle(buf, buf.dims || { nx: buf.vol.length, ny: 1, nz: 1 }, (h) => call('finishVolume', h));
}
// outside a page (node: the tests) there is nobody to keep waiting: the module is ready when it is imported
if (typeof document === 'undefined') await engineLoad();
