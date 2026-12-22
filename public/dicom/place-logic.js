// ClearEvo.com DICOM Viewer - a place in a scan as a link: which file, which image (by its SHA-256), which point, which view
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
// Pure: no DOM, no crypto (the shell hashes the bytes). A place names the image on view by the SHA-256 of its own file,
// not of the CD: the same scan then matches as a ZIP or as an unzipped folder, and one image is hashed, not a gigabyte.
// Points are in the scan's own patient coordinates (mm; DICOM: +x left, +y back, +z head), so they hold on any device.
// A place holds no image and no patient tag; the file name is in it only when the person leaves it in.

export const PLACE_URL = 'https://www.clearevo.com/dicom/';
const NAME_MAX = 200, TEXT_MAX = 8000, MM_MAX = 1e5;
const round = (v, d) => String(+v.toFixed(d));

/**
 * @typedef {{ f: string, sha: string, s: number|null, i: number, n: number, k: number|null, p: number[],
 *   e: number[]|null, yaw: number|null, pitch: number|null, look: string|null, level: number|null, o3: number|null, oS: number|null,
 *   cut: boolean|null, wc: number|null, ww: number|null, box: number[]|null, all: boolean, plain: boolean }} Place
 * f: the file's name; sha: the image file's SHA-256; s / i / n: series number, image (from 1), images in the series; k: its
 * instance number; p: the point, which the eye looks at and turns around; e, yaw,
 * pitch: where it is, how it looks; box: the centre of a Detail box; all: All series in one volume; plain: the file
 * gives no orientation, so the point has no left / back / head
 */

// a file name as it may be shown: no control or direction-changing characters, bounded
export function cleanName(s) { return String(s ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, NAME_MAX); }

// the point in words: L 45.2 P 12.1 H 8.0 (patient directions), or x y z when the file gives none
export function pointWords(p, plain = false) {
  // rounded as the link rounds it first (0.01 mm), so both ends of a share say the same number
  const r1 = (a) => (Math.round(+(+a.toFixed(2) * 10).toFixed(3)) / 10).toFixed(1), v = (a) => r1(Math.abs(a));
  if (plain) return `x ${r1(p[0])} y ${r1(p[1])} z ${r1(p[2])} mm`;
  return `${p[0] >= 0 ? 'L' : 'R'} ${v(p[0])} ${p[1] >= 0 ? 'P' : 'A'} ${v(p[1])} ${p[2] >= 0 ? 'H' : 'F'} ${v(p[2])} mm`;
}

/** @param {Place} pl */
export function placeLink(pl) {
  const q = new URLSearchParams(), vec = (a, d) => a.map((x) => round(x, d)).join('_');
  q.set('at', '1');
  if (pl.f) q.set('f', cleanName(pl.f));
  q.set('sha', pl.sha);
  if (pl.s !== null) q.set('s', String(pl.s));
  q.set('i', String(pl.i)); q.set('n', String(pl.n));
  if (pl.k !== null && pl.k !== pl.i) q.set('k', String(pl.k));
  q.set('p', vec(pl.p, 2));
  if (pl.e) q.set('e', vec(pl.e, 2));
  if (pl.yaw !== null && pl.pitch !== null) q.set('v', vec([pl.yaw, pl.pitch], 4));
  if (pl.look) q.set('look', pl.look);
  if (pl.level !== null) q.set('lv', round(pl.level, 4));
  if (pl.o3 !== null && pl.oS !== null) q.set('o', vec([pl.o3, pl.oS], 2));
  if (pl.cut !== null) q.set('c', pl.cut ? '1' : '0');
  if (pl.wc !== null && pl.ww !== null) q.set('w', vec([pl.wc, pl.ww], 2));
  if (pl.box) q.set('d', vec(pl.box, 2));
  if (pl.all) q.set('a', '1');
  if (pl.plain) q.set('x', '1');
  q.set('z', '1');   // the end mark: a link cut on the way lacks it
  return `${PLACE_URL}#${q}`;
}

// a link, or a whole message with one in it -> the place, or null when there is none that is whole
/** @returns {Place|null} */
export function parsePlace(text) {
  const m = /#(at=1&[^\s"'<>]+)/.exec(String(text ?? '').slice(0, TEXT_MAX));
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const num = (k) => { const v = q.get(k); return v !== null && /^-?\d{1,10}(\.\d{1,9})?$/.test(v) ? +v : null; };
  const vec = (k, n, max = MM_MAX) => {
    const a = (q.get(k) ?? '').split('_');
    return a.length === n && a.every((v) => /^-?\d{1,10}(\.\d{1,9})?$/.test(v) && Math.abs(+v) <= max) ? a.map(Number) : null;
  };
  const count = (k) => { const v = num(k); return v !== null && Number.isInteger(v) && v >= 1 && v <= 1e6 ? v : null; };
  if (!(q.get('z') ?? '').startsWith('1')) return null;   // (a full stop or bracket behind the link is not its fault)
  const sha = (q.get('sha') ?? '').toLowerCase(), p = vec('p', 3), i = count('i'), n = count('n');
  if (!/^[0-9a-f]{64}$/.test(sha) || !p || i === null || n === null || i > n) return null;
  const v = vec('v', 2, 100), o = vec('o', 2, 1), w = vec('w', 2, 1e6), look = q.get('look'), c = q.get('c');
  const shown = o && o[0] >= 0 && o[1] >= 0 && o[0] + o[1] > 0 ? o : null;   // both layers off would show nothing
  return {
    f: cleanName(q.get('f')), sha, s: num('s'), i, n, k: num('k') ?? i, p, e: vec('e', 3),
    yaw: v && v[0], pitch: v && v[1], look: look && /^[a-z]{1,12}$/.test(look) ? look : null, level: num('lv'),
    o3: shown && shown[0], oS: shown && shown[1], cut: c === '1' ? true : c === '0' ? false : null,
    wc: w && w[1] > 0 ? w[0] : null, ww: w && w[1] > 0 ? w[1] : null, box: vec('d', 3), all: q.get('a') === '1', plain: q.get('x') === '1',
  };
}

// which images of the open scan can be the place's one, likeliest first; the shell hashes them until one matches
// series: [{ num, instances: [{ instance }] }]
export function placeCandidates(series, pl) {
  const out = [], seen = new Set();
  const add = (s, i) => { const k = `${s}:${i}`; if (!seen.has(k)) { seen.add(k); out.push({ s, i }); } };
  const same = series.map((x, s) => ({ x, s })).filter(({ x }) => (x.num ?? null) === pl.s || (pl.s === null && x.num === 9999));
  for (const { x, s } of same) if (x.instances.length === pl.n) add(s, pl.i - 1);
  for (const { x, s } of same) x.instances.forEach((it, i) => { if (it.instance === pl.k) add(s, i); });
  return out;
}

// where a patient point lies on an image: { x, y } in image pixels and off, how far it is from the image's plane (mm);
// null without the image's own position, orientation and spacing
export function imagePoint(ipp, iop, spacing, p) {
  if (!ipp || !iop || iop.length !== 6 || !iop.every(Number.isFinite) || !spacing || !(spacing.c > 0) || !(spacing.r > 0)) return null;
  const X = iop.slice(0, 3), Y = iop.slice(3), d = p.map((v, k) => v - ipp[k]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const N = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
  return { x: dot(d, X) / spacing.c + 0.5, y: dot(d, Y) / spacing.r + 0.5, off: Math.abs(dot(d, N)) };
}

// ... and back: the patient point of an image pixel, or null without those tags
export function imageAt(ipp, iop, spacing, q) {
  if (!imagePoint(ipp, iop, spacing, [0, 0, 0])) return null;
  return ipp.map((v, k) => v + iop[k] * (q.x - 0.5) * spacing.c + iop[k + 3] * (q.y - 0.5) * spacing.r);
}

// what the main area shows: both views where they fit, else one - the 3D first; a series that is no stack (stack ===
// false) has no 3D, so its picture shows. w, h: the area in CSS pixels
export const ONE_W = 900, ONE_H = 330;
export function viewsFor({ w, h, panel, want, stack }) {
  if (!panel) return 'slice';
  if (w >= ONE_W && h >= ONE_H) return 'both';
  return want === 'slice' || stack === false ? 'slice' : '3d';
}
