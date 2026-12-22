// ClearEvo.com DICOM Viewer - the 3D engine as it was in JavaScript (1.9.0), kept as the parity oracle of rust/dicom3d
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
// The 3D view is one 8-bit volume on a grid in patient space (DICOM LPS millimetres), its axes taken from the
// reference series' rows, columns and slice normal. Every slice is placed by its own position and orientation tags,
// so one series, or several series of one scan (sections of a head scanned in turn), land where they belong.
// A "stack" is what one series contributes: the first and last slice's header numbers, from which each slice's
// position is estimated (a decoded slice's own ImagePositionPatient wins when it is there).
// Texture space (u, v, w) in [0,1]^3 maps to patient mm through grid.m. The view is orthographic: a ray leaves
// view-space (x, y, 2) along -z; rayMatrix() takes it into texture space for the shader and for pickPoint(), the
// CPU twin of the shader's march (tap-to-slice).

// ---- small vector / matrix helpers (4x4 column-major, as WebGL takes them) ----
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function unit(a) {
  const l = len(a);
  return l > 1e-9 ? scale(a, 1 / l) : null;
}
const finite3 = (a) => Array.isArray(a) && a.length >= 3 && a.slice(0, 3).every(Number.isFinite);

function affine(ex, ey, ez, t) {
  return Float64Array.from([ex[0], ex[1], ex[2], 0, ey[0], ey[1], ey[2], 0, ez[0], ez[1], ez[2], 0, t[0], t[1], t[2], 1]);
}
export function mul4(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++)
        s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}
// inverse of an affine 4x4 (the 3x3 part by cofactors)
export function invAffine(m) {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-12))
    throw new RangeError('singular volume matrix');
  const k = 1 / det;
  const r = [A * k, (c * h - b * i) * k, (b * f - c * e) * k,
    B * k, (a * i - c * g) * k, (c * d - a * f) * k,
    C * k, (b * g - a * h) * k, (a * e - b * d) * k];
  const t = [m[12], m[13], m[14]];
  const it = [-(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]), -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]), -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2])];
  return Float64Array.from([r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, it[0], it[1], it[2], 1]);
}
export function apply4(m, p, w = 1) {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12] * w, m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13] * w, m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] * w];
}

// "a\\b\\c" (a DICOM multi-valued decimal string) -> numbers; null when any is not a number
export function dsNums(s, count) {
  if (s == null)
    return null;
  const v = String(s).split('\\').map((x) => parseFloat(x));
  return v.length >= count && v.slice(0, count).every(Number.isFinite) ? v.slice(0, count) : null;
}

// volume size by device class: a phone must not hold a 32 MB texture and its CPU copy beside the slice cache
export function volumeBudget(deviceMemory) {
  const m = deviceMemory || 4;
  if (m <= 2)
    return { maxXY: 128, maxZ: 192 };
  if (m <= 4)
    return { maxXY: 192, maxZ: 320 };
  return { maxXY: 256, maxZ: 512 };
}

// one series as a stack, from its first and last slice's header fields (h: { iop, ipp, spacing, thickness, cols,
// rows, frameUID, modality, samples, frames }), and when there are four or more slices the second and the
// second-to-last too. null when it cannot be a 3D stack: one image, a colour or multi-frame clip, no size,
// orientation that turns, every image at one position (a time series), or slices that do not advance evenly (two
// images per position - DWI b0 / b1000, dual echo - or a gap): its slices could not be placed from the ends alone.
export function stackInfo(hFirst, hLast, n, hSecond = null, hPenult = null) {
  if (!hFirst || !hLast || !(n >= 2))
    return null;
  if ((hFirst.samples || 1) !== 1 || (hFirst.frames || 1) > 1)
    return null;
  if (!(hFirst.cols > 0 && hFirst.rows > 0) || hFirst.cols !== hLast.cols || hFirst.rows !== hLast.rows)
    return null;
  let X = [1, 0, 0], Y = [0, 1, 0], oriented = false;
  if (hFirst.iop) {
    const ux = unit(hFirst.iop.slice(0, 3)), uy = unit(hFirst.iop.slice(3, 6));
    if (ux && uy && Math.abs(dot(ux, uy)) < 0.1) {
      X = ux;
      Y = uy;
      oriented = true;
    }
  }
  if (oriented && hLast.iop) {
    const lx = unit(hLast.iop.slice(0, 3)), ly = unit(hLast.iop.slice(3, 6));
    if (!lx || !ly || dot(lx, X) < 0.99 || dot(ly, Y) < 0.99)
      return null;   // the orientation turns within the series: not one stack
  }
  const N = unit(cross(X, Y));
  const dc = hFirst.spacing && hFirst.spacing.c > 0 ? hFirst.spacing.c : 1, dr = hFirst.spacing && hFirst.spacing.r > 0 ? hFirst.spacing.r : 1;
  let step = null, first = finite3(hFirst.ipp) ? hFirst.ipp.slice(0, 3) : null, uneven = false;
  if (first && finite3(hLast.ipp)) {
    if (len(sub(hLast.ipp, first)) < 0.01)
      return null;   // every image at one position: a time series, not a stack
    step = scale(sub(hLast.ipp, first), 1 / (n - 1));
    const along = dot(step, N);
    for (const [a, b] of [[first, hSecond && hSecond.ipp], [hPenult && hPenult.ipp, hLast.ipp]]) {
      if (n >= 4 && finite3(a) && finite3(b) && Math.abs(dot(sub(b, a), N) - along) > 0.25 * Math.abs(along) + 0.01)
        uneven = true;   // a neighbour step that is not the average step: every slice's own position is needed
    }
    const l = len(step);
    // a stack moves along its normal; one that slides sideways or not at all is a scout set or a time series
    if (!(l > 0.01 && l < 50) || Math.abs(dot(step, N)) / l < 0.5)
      step = null;
  }
  const positioned = step !== null;
  if (!step)
    step = scale(N, hFirst.thickness > 0 ? hFirst.thickness : Math.min(dc, dr));
  if (!first)
    first = [0, 0, 0];
  return {
    n, cols: hFirst.cols, rows: hFirst.rows, X, Y, N, dc, dr, first, step, dir: unit(step), gap: len(step),
    frameUID: hFirst.frameUID || null, modality: hFirst.modality || '', oriented, positioned, uneven: positioned && uneven,
    pos: null, use: null, ends: [0, n - 1],
  };
}

// the position of slice i: its own, when the stack has every slice's (an uneven one), else first + i * step
export function slicePos(st, i) { return st.pos && st.pos[i] ? st.pos[i] : add(st.first, scale(st.step, i)); }

// an uneven stack with every slice's ImagePositionPatient (ipps[i], null where unreadable): the first image at each
// position is used (two images per position - DWI b0 / b1000, dual echo - would mix two contrasts), the ends are
// the lowest and highest along the normal, gap is the finest distance between used positions (the grid keeps the
// thin part's detail) and maxGap the widest.
// null when fewer than two positions are known.
export function withPositions(st, ipps) {
  const N = st.N, seen = [], use = new Uint8Array(st.n), pos = new Array(st.n).fill(null);
  for (let i = 0; i < st.n; i++) {
    const p = ipps[i];
    if (!finite3(p))
      continue;
    pos[i] = p.slice(0, 3);
    const z = dot(p, N);
    if (seen.some((q) => Math.abs(q - z) < 0.01))
      continue;
    seen.push(z);
    use[i] = 1;
  }
  if (seen.length < 2)
    return null;
  const zs = seen.slice().sort((a, b) => a - b), gaps = [];
  for (let k = 1; k < zs.length; k++)
    gaps.push(zs[k] - zs[k - 1]);
  gaps.sort((a, b) => a - b);
  const gap = Math.max(0.01, gaps[0]), maxGap = gaps.at(-1);
  let iLo = -1, iHi = -1;
  for (let i = 0; i < st.n; i++) {
    if (!use[i])
      continue;
    if (iLo < 0 || dot(pos[i], N) < dot(pos[iLo], N))
      iLo = i;
    if (iHi < 0 || dot(pos[i], N) > dot(pos[iHi], N))
      iHi = i;
  }
  return { ...st, pos, use, gap, maxGap, ends: [iLo, iHi], dir: N, step: scale(N, gap), first: pos[iLo] };
}
const endsOf = (st) => st.ends || [0, st.n - 1];

// read every slice's position before building? Always from a file on this device (a few KB per slice, and the
// only way to see spacing that changes mid-series or a slice missing); over HTTP only for a stack whose ends
// already show it is uneven (each header is a read; the panel asks first)
export function readAllPositions(st, remote) { return !!st && (!remote || st.uneven); }

// the stacks that join the reference in "all series": the same scan (frame of reference) and modality, with
// position tags. A CT's Hounsfield units mean the same in every series, so any orientation joins (where two slices
// cover one voxel, the nearer one wins). Other modalities differ in contrast series to series (T1 / T2 ...), so only
// same-orientation sections that add new ground join: a series that mostly overlaps one already in stays out.
export function mergeSet(stacks, ref, isCT) {
  const r = stacks[ref];
  if (!r)
    return [];
  const out = [ref];
  if (!r.positioned)
    return out;
  const slab = (st) => {
    const [e0, e1] = endsOf(st), a = dot(slicePos(st, e0), r.N), b = dot(slicePos(st, e1), r.N), g = st.gap / 2;
    return [Math.min(a, b) - g, Math.max(a, b) + g];
  };
  stacks.forEach((st, k) => {
    if (k === ref || !st || !st.positioned || !st.oriented || !r.oriented)
      return;
    if (r.frameUID && st.frameUID && r.frameUID !== st.frameUID)
      return;
    if (st.modality !== r.modality)
      return;
    if (!isCT) {
      if (Math.abs(dot(r.N, st.N)) < 0.996 || Math.abs(dot(r.X, st.X)) < 0.996)
        return;
      const [a0, a1] = slab(st);
      for (const j of out) {
        const [b0, b1] = slab(stacks[j]);
        const ov = Math.min(a1, b1) - Math.max(a0, b0);
        if (ov > 0.5 * Math.min(a1 - a0, b1 - b0))
          return;
      }
    }
    out.push(k);
  });
  return out;
}

// the grid over the stacks (the first is the reference: its axes are the grid's). Voxels as fine as the finest
// stack, coarsened to fit the budget.
export function planGrid(stacks, budget) {
  const ref = stacks[0];
  const X = ref.X, Y = ref.Y, N = ref.N;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let px = Infinity, gap = Infinity;
  for (const st of stacks) {
    px = Math.min(px, st.dc, st.dr);
    gap = Math.min(gap, st.gap);
    for (const i of endsOf(st)) {
      const p0 = slicePos(st, i);
      for (const [c, r] of [[-0.5, -0.5], [st.cols - 0.5, -0.5], [-0.5, st.rows - 0.5], [st.cols - 0.5, st.rows - 0.5]]) {
        const p = add(add(p0, scale(st.X, c * st.dc)), scale(st.Y, r * st.dr));
        const q = [dot(p, X), dot(p, Y), dot(p, N)];
        for (let a = 0; a < 3; a++) {
          lo[a] = Math.min(lo[a], q[a]);
          hi[a] = Math.max(hi[a], q[a]);
        }
      }
      // the slab of slice thickness around its centre
      const g = st.gap / 2, qn = dot(p0, N);
      lo[2] = Math.min(lo[2], qn - g);
      hi[2] = Math.max(hi[2], qn + g);
    }
  }
  const ex = hi[0] - lo[0], ey = hi[1] - lo[1], ez = hi[2] - lo[2];
  const vxy = Math.max(px, Math.max(ex, ey) / budget.maxXY), vz = Math.max(gap, ez / budget.maxZ);
  const nx = Math.max(1, Math.min(budget.maxXY, Math.ceil(ex / vxy - 1e-9)));
  const ny = Math.max(1, Math.min(budget.maxXY, Math.ceil(ey / vxy - 1e-9)));
  const nz = Math.max(1, Math.min(budget.maxZ, Math.ceil(ez / vz - 1e-9)));
  const origin = add(add(scale(X, lo[0]), scale(Y, lo[1])), scale(N, lo[2]));
  const vx = ex / nx, vy = ey / ny, vzz = ez / nz;
  const m = affine(scale(X, ex), scale(Y, ey), scale(N, ez), origin);
  const center = add(origin, scale(add(add(scale(X, ex), scale(Y, ey)), scale(N, ez)), 0.5));
  return { X, Y, N, origin, vox: [vx, vy, vzz], dims: { nx, ny, nz }, m, center, radius: Math.hypot(ex, ey, ez) / 2, voxel: Math.min(vx, vy, vzz) };
}

// the slices of a stack worth reading: one per voxel along the stack's own direction (a 0.3 mm stack on a 1 mm
// grid reads every third file), always the last one too
export function chooseSlices(grid, st) {
  const d = st.dir, gx = dot(d, grid.X) * grid.vox[0], gy = dot(d, grid.Y) * grid.vox[1], gz = dot(d, grid.N) * grid.vox[2];
  const along = Math.hypot(gx, gy, gz);
  if (st.pos) {
    // by position: the used slices low to high, one per voxel along the normal, each with its own spacing (the
    // larger distance to its chosen neighbours, so no ground between two of them is left to nobody)
    const idx = [];
    for (let i = 0; i < st.n; i++) {
      if (st.use[i])
        idx.push(i);
    }
    idx.sort((a, b) => dot(st.pos[a], st.N) - dot(st.pos[b], st.N));
    const list = [];
    for (const i of idx) {
      if (!list.length || dot(st.pos[i], st.N) - dot(st.pos[list.at(-1)], st.N) >= along * 0.9 || i === idx.at(-1))
        list.push(i);
    }
    // each chosen slice covers half the way to each neighbour (lo: toward lower positions, hi: higher); a gap much
    // wider than the usual one is a hole (missing files) and stays empty: that side gets only the usual half
    const z = (i) => dot(st.pos[i], st.N), gaps = [];
    for (let k = 1; k < list.length; k++)
      gaps.push(z(list[k]) - z(list[k - 1]));
    const usual = gaps.length ? gaps.slice().sort((a, b) => a - b)[gaps.length >> 1] : st.gap;
    const half = (g) => (g > 1.5 * usual ? usual : g) / 2;
    const sides = list.map((_, k) => [k ? half(gaps[k - 1]) : usual / 2, k < gaps.length ? half(gaps[k]) : usual / 2]);
    return { list, spacing: 2 * Math.max(...sides.map(([a, b]) => Math.max(a, b))), sides };
  }
  const k = Math.max(1, Math.round(along / st.gap));   // spacing/2 slabs still cover every voxel between them
  const out = [];
  for (let i = 0; i < st.n; i += k)
    out.push(i);
  if (out.at(-1) !== st.n - 1)
    out.push(st.n - 1);
  return { list: out, spacing: k * st.gap };
}

// coarse to fine over all stacks: about eight spread slices of every stack first, then the midpoints, down to all,
// so the whole volume shows at once and sharpens while a remote CD streams. reach = how many chosen slices on
// either side this one stands in for until they arrive (its slab is that much thicker; nearer slices win later).
export function buildPlan(lists) {
  const passes = [];
  lists.forEach((list, s) => {
    let st = 1;
    while (st * 8 < list.length)
      st *= 2;
    const seen = new Uint8Array(list.length);
    let p = 0;
    for (let k = st; k >= 1; k = Math.floor(k / 2), p++) {
      if (!passes[p])
        passes[p] = [];
      for (let j = 0; j < list.length; j += k) {
        if (!seen[j]) {
          seen[j] = 1;
          passes[p].push({ s, j, i: list[j], reach: k });
        }
      }
    }
  });
  return passes.flat();
}

// the volume being built: values (1..255; 0 = no slice reached this voxel) and, per voxel, the quality byte of
// placeSlice (distance to the slice that wrote it, and whether it lies within that slice's own slab; 255 = none)
export function volumeBuffers(dims) {
  const n = dims.nx * dims.ny * dims.nz;
  return { vol: new Uint8Array(n), qual: new Uint8Array(n).fill(255) };
}

// the stored range in rescaled units (CT: fixed Hounsfield units so the looks mean the same on every CD;
// others: around the file's own window, with headroom for the brightest tissue)
export const CT_LO = -1024, CT_HI = 3071;
// a CT's padding (outside the scanned range): exactly the lowest stored number, never noisy real air
export const CT_PAD = -1024;
export function storeRange(isCT, wc0, ww0) {
  if (isCT)
    return { lo: CT_LO, hi: CT_HI };
  const w = Number.isFinite(ww0) && ww0 > 1 ? ww0 : 256, c = Number.isFinite(wc0) ? wc0 : w / 2;
  return { lo: c - w / 2, hi: c + w };
}
export function toNorm(value, range) { return Math.max(0, Math.min(1, (value - range.lo) / (range.hi - range.lo))); }

// one slice into the volume: every voxel within halfSlab mm of the slice plane that the slice covers takes the
// slice's value there (k x k pixels averaged over a voxel's width), unless a nearer slice already wrote it.
// Any orientation: the march runs over the two grid axes closest to the slice plane and solves the third.
// Pixels at or below padAt (rescaled) are padding, not air: a CT reformat fills the ground outside the scanned
// range with exactly -1024 HU, and a voxel of only padding stays "no data" (0) so the shader caps the scan's edge.
// Returns the [z0, z1) layers it touched, or null.
export function placeSlice(grid, buf, st, pos, px, slope, icept, range, halfSlab, padAt = -Infinity, finalHalf = halfSlab) {
  const { nx, ny, nz } = grid.dims, [vx, vy, vz] = grid.vox;
  const n = st.N;
  const a = [vx * dot(n, grid.X), vy * dot(n, grid.Y), vz * dot(n, grid.N)];   // mm per voxel step, along the normal
  const b = dot(n, sub(pos, grid.origin));
  let dAx = 0;
  for (let k = 1; k < 3; k++) {
    if (Math.abs(a[k]) > Math.abs(a[dAx]))
      dAx = k;
  }
  const uAx = dAx === 0 ? 1 : 0, vAx = dAx === 2 ? 1 : 2;
  const size = [nx, ny, nz], strides = [1, nx, nx * ny];
  // the slice's corners in voxel coordinates bound the (u, v) march
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [c, r] of [[-0.5, -0.5], [st.cols - 0.5, -0.5], [-0.5, st.rows - 0.5], [st.cols - 0.5, st.rows - 0.5]]) {
    const p = sub(add(add(pos, scale(st.X, c * st.dc)), scale(st.Y, r * st.dr)), grid.origin);
    const g = [dot(p, grid.X) / vx, dot(p, grid.Y) / vy, dot(p, grid.N) / vz];
    u0 = Math.min(u0, g[uAx]);
    u1 = Math.max(u1, g[uAx]);
    v0 = Math.min(v0, g[vAx]);
    v1 = Math.max(v1, g[vAx]);
  }
  const ua = Math.max(0, Math.floor(u0)), ub = Math.min(size[uAx], Math.ceil(u1)), va = Math.max(0, Math.floor(v0)), vb = Math.min(size[vAx], Math.ceil(v1));
  if (ua >= ub || va >= vb)
    return null;
  const ad = a[dAx], slabVox = Math.max(0.5, halfSlab / Math.abs(ad));
  const inPlane = Math.max(grid.vox[uAx], grid.vox[vAx]);   // a voxel's width across the slice
  const kc = Math.max(1, Math.min(4, Math.round(inPlane / st.dc))), kr = Math.max(1, Math.min(4, Math.round(inPlane / st.dr)));
  const scaleQ = 255 / (range.hi - range.lo), qUnit = grid.voxel / 8;
  // never past the stack's own ends: a stand-in slab must not paint ground no slice of this series covers
  const [e0, e1] = endsOf(st), n0 = dot(slicePos(st, e0), n), n1 = dot(slicePos(st, e1), n), g2 = (st.maxGap || st.gap) / 2;
  const nLo = Math.min(n0, n1) - g2, nHi = Math.max(n0, n1) + g2, posN = dot(pos, n);
  const vox = [grid.vox[0], grid.vox[1], grid.vox[2]], axes = [grid.X, grid.Y, grid.N];
  const { vol, qual } = buf, cols = st.cols, rows = st.rows;
  let z0 = Infinity, z1 = -Infinity;
  const g = [0, 0, 0];
  for (let v = va; v < vb; v++) {
    for (let u = ua; u < ub; u++) {
      g[uAx] = u + 0.5;
      g[vAx] = v + 0.5;
      g[dAx] = 0;
      const gd = (b - a[uAx] * g[uAx] - a[vAx] * g[vAx]) / ad;   // where the plane crosses this column
      g[dAx] = gd;
      // the plane point in patient mm -> slice pixel
      const P = add(grid.origin, add(add(scale(axes[0], g[0] * vox[0]), scale(axes[1], g[1] * vox[1])), scale(axes[2], g[2] * vox[2])));
      const q = sub(P, pos), cc = dot(q, st.X) / st.dc, rr = dot(q, st.Y) / st.dr;
      if (cc < -0.5 || cc > cols - 0.5 || rr < -0.5 || rr > rows - 0.5)
        continue;
      let sum = 0, cnt = 0;
      const ca = Math.round(cc - (kc - 1) / 2), ra = Math.round(rr - (kr - 1) / 2);
      for (let r = Math.max(0, ra); r < Math.min(rows, ra + kr); r++) {
        for (let c = Math.max(0, ca); c < Math.min(cols, ca + kc); c++) {
          const raw = px[r * cols + c];
          if (raw * slope + icept > padAt) {
            sum += raw;
            cnt++;
          }
        }
      }
      // only padding under this voxel: the slice measured nothing here - written as "no data" (0), by position
      const val = cnt ? Math.round(((sum / cnt) * slope + icept - range.lo) * scaleQ) : 0;
      const byte = !cnt ? 0 : val < 1 ? 1 : val > 255 ? 255 : val;   // 0 is kept for "no slice here" (the shader caps the edge of the data)
      if (gd < -slabVox || gd > size[dAx] + slabVox)
        continue;   // the plane passes this column outside the grid
      const lo = Math.max(0, Math.ceil(gd - slabVox - 0.5)), hi = Math.min(size[dAx] - 1, Math.floor(gd + slabVox - 0.5));
      const near = Math.min(size[dAx] - 1, Math.max(0, Math.floor(gd)));
      const from = Math.min(lo, near), to = Math.max(hi, near);
      const baseIdx = u * strides[uAx] + v * strides[vAx];
      for (let d = from; d <= to; d++) {
        const signed = ad * (d + 0.5 - gd), dist = Math.abs(signed);
        if (posN + signed < nLo || posN + signed > nHi)
          continue;
        // quality: distance in 1/8 voxel (low 7 bits, nearer wins), and bit 7 = within this slice's own final slab
        const own = typeof finalHalf === 'number' ? dist <= finalHalf : signed < 0 ? -signed <= finalHalf.lo : signed <= finalHalf.hi;
        const qv = Math.min(126, Math.round(dist / qUnit)) | (own ? 128 : 0);
        const idx = baseIdx + d * strides[dAx];
        const old = qual[idx];
        // nearer wins; at the same (quantised) distance a voxel inside its writer's own slab is never handed to a
        // slice it lies outside of (else finishVolume would clear whole layers where two slices tie)
        if ((qv & 127) < (old & 127) || ((qv & 127) === (old & 127) && ((qv & 128) || !(old & 128)))) {
          qual[idx] = qv;
          vol[idx] = byte;
          const z = dAx === 2 ? d : v;   // the grid's third axis is either the depth or v (u is never axis 2)
          if (z < z0)
            z0 = z;
          if (z > z1)
            z1 = z;
        }
      }
    }
  }
  return z0 <= z1 ? [z0, z1 + 1] : null;
}

// Otsu's threshold over a 256-bin histogram (separates air from tissue on an MR, where no fixed number does)
export function histogram(layer, hist) {
  const h = hist || new Uint32Array(256);
  for (let i = 0; i < layer.length; i++)
    h[layer[i]]++;
  return h;
}
export function otsu(hist) {
  let total = 0, sum = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i];
    sum += i * hist[i];
  }
  if (!total)
    return 64;
  let wB = 0, sumB = 0, best = 0, at = 64;
  for (let t = 0; t < 255; t++) {
    wB += hist[t];
    if (!wB)
      continue;
    const wF = total - wB;
    if (!wF)
      break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) {
      best = v;
      at = t;
    }
  }
  return at;
}

// the looks a series offers: a CT has fixed Hounsfield thresholds, anything else a surface at its Otsu threshold.
// level = the surface threshold (0..1) or, for the projections, the brightness (0..1)
export function looks(isCT, otsuT) {
  if (isCT) {
    const r = { lo: CT_LO, hi: CT_HI };
    return [
      { key: 'skin', kind: 'surface', level: toNorm(-300, r) },
      { key: 'bone', kind: 'surface', level: toNorm(300, r) },
      { key: 'xray', kind: 'xray', level: 0.5 },
    ];
  }
  return [
    { key: 'surface', kind: 'surface', level: Math.max(8, otsuT) / 255 },
    { key: 'mip', kind: 'mip', level: 0.5 },
  ];
}
// the slider's range: a surface threshold over the stored range, or a brightness for the projections
export function levelRange(kind, isCT) {
  if (kind !== 'surface')
    return { min: 0, max: 1 };
  return isCT ? { min: toNorm(-900, { lo: CT_LO, hi: CT_HI }), max: toNorm(1800, { lo: CT_LO, hi: CT_HI }) } : { min: 0.01, max: 0.9 };
}
// what the slider's value means, for its label: Hounsfield units on a CT surface, a percent otherwise
export function levelText(kind, isCT, level) {
  if (kind === 'surface' && isCT)
    return `${Math.round(CT_LO + level * (CT_HI - CT_LO))} HU`;
  return `${Math.round(level * 100)} %`;
}

// view rotation: patient LPS -> view (x right, y up, z toward the viewer). yaw 0 / pitch 0 = facing the patient
// (their left on our right, head up); pitch > 0 looks down from above, yaw turns about the vertical
export const DEFAULT_VIEW = { yaw: -0.5, pitch: 0.35, zoom: 1 };
export function viewRotation(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const b = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];
  const ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const rx = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]];
  const m3 = (p, q) => p.map((row) => [0, 1, 2].map((j) => row[0] * q[0][j] + row[1] * q[1][j] + row[2] * q[2][j]));
  return m3(rx, m3(ry, b));
}
export function clampPitch(p) { return Math.max(-1.5, Math.min(1.5, p)); }
export function clampZoom3d(z) { return Math.max(0.5, Math.min(8, z)); }

// view -> texture: tex = M^-1 (center + radius * R^T view)
export function rayMatrix(grid, view) {
  const R = viewRotation(view.yaw, view.pitch), k = grid.radius;
  return mul4(invAffine(grid.m), affine(scale(R[0], k), scale(R[1], k), scale(R[2], k), grid.center));
}
export function viewHalf(aspect, zoom) {
  return aspect >= 1 ? [aspect / zoom, 1 / zoom] : [1 / zoom, 1 / (aspect * zoom)];
}

// the slice at pos (normal dir) as a plane in texture space: dot(n, p) = c, n unit length. With the cut on, the
// half where dot(n, p) > c goes: n is turned toward the viewer, so the cut face always faces the camera.
export function slicePlane(grid, pos, dir, view) {
  const R = viewRotation(view.yaw, view.pitch);
  const toward = R[2][0] * dir[0] + R[2][1] * dir[1] + R[2][2] * dir[2] >= 0 ? 1 : -1;
  const m = grid.m, d = scale(dir, toward);
  // n_t = M3^T d ; c = (pos - T) . d
  let n = [m[0] * d[0] + m[1] * d[1] + m[2] * d[2], m[4] * d[0] + m[5] * d[1] + m[6] * d[2], m[8] * d[0] + m[9] * d[1] + m[10] * d[2]];
  let c = dot(sub(pos, [m[12], m[13], m[14]]), d);
  const l = len(n);
  n = scale(n, 1 / l);
  c /= l;
  return { n, c };
}

// ray / unit box in texture space: [tNear, tFar] or null
export function boxHit(o, d) {
  let t0 = -Infinity, t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) {
      if (o[a] < 0 || o[a] > 1)
        return null;
      continue;
    }
    let ta = (0 - o[a]) / d[a], tb = (1 - o[a]) / d[a];
    if (ta > tb)
      [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
  }
  return t1 > Math.max(t0, 0) ? [Math.max(t0, 0), t1] : null;
}

// the ray through view point (sx, sy) clipped to the box and the cut: { o, d, t0, t1, viaFace } or null
export function clipRay(A, sx, sy, cut, plane) {
  const o = apply4(A, [sx, sy, 2]), d = apply4(A, [0, 0, -1], 0);
  const hit = boxHit(o, d);
  if (!hit)
    return null;
  let [t0, t1] = hit, viaFace = false;
  if (cut) {
    const dn = dot(plane.n, d), on = dot(plane.n, o) - plane.c;
    if (Math.abs(dn) <= 1e-12) {
      if (on > 0)
        return null;   // parallel to the cut, on the removed side
    } else {
      const tp = -on / dn;
      if (dn < 0) {
        if (tp > t0) {
          t0 = tp;
          viaFace = true;
        }
      } else {
        t1 = Math.min(t1, tp);
      }
    }
    if (t1 <= t0)
      return null;
  }
  return { o, d, t0, t1, viaFace };
}

// the screen point -> the texture point it shows, by the same march as the shader (nearest voxel): the first voxel
// at or over the surface level, or the brightest one for a projection; a ray entering through the cut face stops on
// the slice itself when tissue is there. null when the ray shows nothing.
export function pickPoint(vol, dims, A, sx, sy, opt) {
  const r = clipRay(A, sx, sy, opt.cut, opt.plane);
  if (!r)
    return null;
  const { o, d } = r;
  const P = (t) => [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]];
  const at = (p) => {
    const x = Math.min(dims.nx - 1, Math.max(0, Math.floor(p[0] * dims.nx)));
    const y = Math.min(dims.ny - 1, Math.max(0, Math.floor(p[1] * dims.ny)));
    const z = Math.min(dims.nz - 1, Math.max(0, Math.floor(p[2] * dims.nz)));
    return vol[(z * dims.ny + y) * dims.nx + x];
  };
  if (r.viaFace && at(P(r.t0 + opt.step * 0.5)) >= opt.faceLevel * 255)
    return P(r.t0);
  let best = -1, bestT = -1;
  for (let t = r.t0; t <= r.t1; t += opt.step) {
    const v = at(P(t));
    if (opt.kind === 'surface') {
      if (v >= opt.level * 255)
        return P(t);
    } else if (v > best) {
      best = v;
      bestT = t;
    }
  }
  return opt.kind !== 'surface' && best > 0 ? P(bestT) : null;
}

// a patient point -> the slice to show: the current stack's nearest slice when the point lies within it, else the
// first other stack that holds it, else the current stack clamped. stacks[k] may be null (not a stack).
export function slicePick(stacks, current, P) {
  // along the slice normal, not the step: a gantry-tilted stack steps sideways too
  const kOf = (st) => {
    if (!st.pos)
      return dot(sub(P, st.first), st.N) / dot(st.step, st.N);
    let best = -1, bd = Infinity;   // an uneven stack: the used slice nearest along the normal
    for (let i = 0; i < st.n; i++) {
      if (!st.use[i])
        continue;
      const dd = Math.abs(dot(sub(P, st.pos[i]), st.N));
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    return bd <= (st.maxGap || st.gap) ? best : (dot(sub(P, st.first), st.N) < 0 ? -1 : st.n);
  };
  const inside = (st) => {
    const k = kOf(st);
    if (k < -0.5 || k > st.n - 0.5)
      return -1;
    const q = sub(P, slicePos(st, Math.round(k)));
    const c = dot(q, st.X) / st.dc, r = dot(q, st.Y) / st.dr;
    return c >= -0.5 && c <= st.cols - 0.5 && r >= -0.5 && r <= st.rows - 0.5 ? Math.round(k) : -1;
  };
  const cur = stacks[current];
  if (cur) {
    const i = inside(cur);
    if (i >= 0)
      return { s: current, i };
  }
  const sameScan = (st) => !cur || (st.modality === cur.modality && (!cur.frameUID || !st.frameUID || st.frameUID === cur.frameUID));
  for (let s = 0; s < stacks.length; s++) {
    if (s === current || !stacks[s] || !sameScan(stacks[s]))
      continue;   // another scan (frame of reference) or modality never takes a tap, whatever its coordinates
    const i = inside(stacks[s]);
    if (i >= 0)
      return { s, i };
  }
  if (!cur)
    return null;
  const k = kOf(cur);
  return { s: current, i: Math.max(0, Math.min(cur.n - 1, Math.round(k))) };
}

// the orientation letters around the 3D view (H / F for head / feet, as the slice view's edge letters): where each patient direction points on screen (x right, y up, unit
// circle), and whether it points mostly out of the screen (then it is not drawn: it would sit on the centre)
export function axisLabels(view) {
  const R = viewRotation(view.yaw, view.pitch);
  const dirs = [{ t: 'L', v: [1, 0, 0] }, { t: 'R', v: [-1, 0, 0] }, { t: 'P', v: [0, 1, 0] }, { t: 'A', v: [0, -1, 0] }, { t: 'H', v: [0, 0, 1] }, { t: 'F', v: [0, 0, -1] }];
  return dirs.map(({ t, v }) => {
    const x = dot(R[0], v), y = dot(R[1], v), z = dot(R[2], v);
    const l = Math.hypot(x, y);
    return { t, x: l > 1e-6 ? x / l : 0, y: l > 1e-6 ? y / l : 0, show: l > 0.35, front: z > 0 };
  });
}

// a tap, not a drag: short and still
export function isTap(ms, movedPx) { return ms < 450 && movedPx < 8; }

// texture point -> patient mm
export function texToPatient(grid, p) { return apply4(grid.m, p); }

// a slice's histogram over the stored range (every step-th pixel), for the Otsu surface level before any 3D exists
export function frameHistogram(px, slope, icept, range, step = 7) {
  const h = new Uint32Array(256), k = 255 / (range.hi - range.lo);
  for (let i = 0; i < px.length; i += step) {
    const q = Math.round((px[i] * slope + icept - range.lo) * k);
    h[q < 0 ? 0 : q > 255 ? 255 : q]++;
  }
  return h;
}

// the slab of one planned slice: its own (final) half-thickness, and the wider one while it stands in for neighbours
// not read yet (reach)
export function slabFor(spacing, reach, voxel) {
  const final = spacing / 2 + voxel * 0.01;
  return { final, half: (spacing * reach) / 2 + voxel * 0.01 };
}
// the slab of entry j of a chosen list: by its own sides when the stack has every position (final = { lo, hi }),
// else by the stack's even spacing
export function slabOf(chosen, j, reach, voxel) {
  if (!chosen.sides)
    return slabFor(chosen.spacing, reach, voxel);
  const [lo, hi] = chosen.sides[j], e = voxel * 0.01;
  return { final: { lo: lo + e, hi: hi + e }, half: Math.max(lo, hi) * reach + e };
}

// the build has placed every planned slice: a voxel only a stand-in reached (no slice of its own lies within its
// slab) becomes "no data", so the finished volume is the same whatever order the slices arrived in. Returns how
// many voxels it cleared.
export function finishVolume(buf) {
  const { vol, qual } = buf;
  let n = 0;
  for (let i = 0; i < vol.length; i++) {
    if (!(qual[i] & 128) && vol[i]) {
      vol[i] = 0;
      qual[i] = 255;
      n++;
    }
  }
  return n;
}
