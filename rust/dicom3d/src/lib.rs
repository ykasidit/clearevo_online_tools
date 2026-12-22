//! The DICOM viewer's 3D engine (ported from public/dicom/vol-logic.js, which is now a thin wrapper over
//! this crate's WebAssembly): series as stacks, the patient-space grid, which slices to read and in
//! what order, placing a slice into the volume at any orientation, the view, and the tap-to-slice
//! pick. Pure: no IO, clock, threads or globals; every function takes its inputs and returns a result.
//!
//! The volume is one 8-bit grid in patient space (DICOM LPS millimetres) along the reference series'
//! rows, columns and slice normal. Texture space (u, v, w) in [0,1]^3 maps to patient mm through
//! `Grid::m`. The view is orthographic: a ray leaves view-space (x, y, 2) along -z; `ray_matrix` takes
//! it into texture space for the shader and for `pick_point`, the CPU twin of the shader's march.
//!
//! Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any
//! later version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
#![forbid(unsafe_code)]

#[cfg(feature = "serde")]
use serde::{Deserialize, Serialize};

pub type V3 = [f64; 3];
pub type M4 = [f64; 16];

// ---- small vector / matrix helpers (4x4 column-major, as WebGL takes them) ----
fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn scale(a: V3, k: f64) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn len(a: V3) -> f64 {
    hypot3(a[0], a[1], a[2])
}
fn hypot3(a: f64, b: f64, c: f64) -> f64 {
    js_hypot(&[a, b, c])
}
/// Math.hypot exactly as V8 computes it (scaled by the largest, Kahan-summed), so lengths and unit vectors are
/// the same to the bit as the JavaScript engine this crate replaces
pub fn js_hypot(v: &[f64]) -> f64 {
    let mut max = 0.0f64;
    let mut nan = false;
    for x in v {
        let a = x.abs();
        if a == f64::INFINITY {
            return f64::INFINITY;
        }
        if a.is_nan() {
            nan = true;
        } else if a > max {
            max = a;
        }
    }
    if nan {
        return f64::NAN;
    }
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut comp) = (0.0f64, 0.0f64);
    for x in v {
        let n = x.abs() / max;
        let summand = n * n - comp;
        let pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
    }
    sum.sqrt() * max
}
fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn unit(a: V3) -> Option<V3> {
    let l = len(a);
    if l > 1e-9 {
        Some(scale(a, 1.0 / l))
    } else {
        None
    }
}
/// JavaScript's Math.round (half up, toward +infinity)
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

fn affine(ex: V3, ey: V3, ez: V3, t: V3) -> M4 {
    [
        ex[0], ex[1], ex[2], 0.0, ey[0], ey[1], ey[2], 0.0, ez[0], ez[1], ez[2], 0.0, t[0], t[1],
        t[2], 1.0,
    ]
}

pub fn mul4(a: &M4, b: &M4) -> M4 {
    let mut o = [0.0; 16];
    for c in 0..4 {
        for r in 0..4 {
            let mut s = 0.0;
            for k in 0..4 {
                s += a[k * 4 + r] * b[c * 4 + k];
            }
            o[c * 4 + r] = s;
        }
    }
    o
}

#[derive(Debug, Clone, PartialEq)]
pub struct Singular;

/// Inverse of an affine 4x4 (the 3x3 part by cofactors); a flat matrix is refused.
pub fn inv_affine(m: &M4) -> Result<M4, Singular> {
    let (a, b, c, d, e, f, g, h, i) = (m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]);
    let ca = e * i - f * h;
    let cb = -(d * i - f * g);
    let cc = d * h - e * g;
    let det = a * ca + b * cb + c * cc;
    if det.is_nan() || det.abs() <= 1e-12 {
        return Err(Singular);
    }
    let k = 1.0 / det;
    let r = [
        ca * k,
        (c * h - b * i) * k,
        (b * f - c * e) * k,
        cb * k,
        (a * i - c * g) * k,
        (c * d - a * f) * k,
        cc * k,
        (b * g - a * h) * k,
        (a * e - b * d) * k,
    ];
    let t = [m[12], m[13], m[14]];
    let it = [
        -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]),
        -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2]),
        -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2]),
    ];
    Ok([
        r[0], r[3], r[6], 0.0, r[1], r[4], r[7], 0.0, r[2], r[5], r[8], 0.0, it[0], it[1], it[2],
        1.0,
    ])
}

pub fn apply4(m: &M4, p: V3, w: f64) -> V3 {
    [
        m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12] * w,
        m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13] * w,
        m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] * w,
    ]
}

/// "a\\b\\c" (a DICOM multi-valued decimal string) -> numbers; None when any of the first `count` is not one
pub fn ds_nums(s: Option<&str>, count: usize) -> Option<Vec<f64>> {
    let s = s?;
    let v: Vec<f64> = s.split('\\').map(js_parse_float).collect();
    if v.len() >= count && v[..count].iter().all(|x| x.is_finite()) {
        Some(v[..count].to_vec())
    } else {
        None
    }
}
/// JavaScript's parseFloat: leading blanks, then the longest decimal prefix; NaN when there is none
fn js_parse_float(s: &str) -> f64 {
    let t = s.trim_start();
    let b = t.as_bytes();
    let mut i = 0;
    if i < b.len() && (b[i] == b'+' || b[i] == b'-') {
        i += 1;
    }
    if t[i..].starts_with("Infinity") {
        return if b.first() == Some(&b'-') {
            f64::NEG_INFINITY
        } else {
            f64::INFINITY
        };
    }
    let digits_from = i;
    while i < b.len() && b[i].is_ascii_digit() {
        i += 1;
    }
    let mut seen = i > digits_from;
    if i < b.len() && b[i] == b'.' {
        i += 1;
        let f0 = i;
        while i < b.len() && b[i].is_ascii_digit() {
            i += 1;
        }
        seen = seen || i > f0;
    }
    if !seen {
        return f64::NAN;
    }
    let mut end = i;
    if i < b.len() && (b[i] == b'e' || b[i] == b'E') {
        let mut j = i + 1;
        if j < b.len() && (b[j] == b'+' || b[j] == b'-') {
            j += 1;
        }
        let e0 = j;
        while j < b.len() && b[j].is_ascii_digit() {
            j += 1;
        }
        if j > e0 {
            end = j;
        }
    }
    t[..end].parse::<f64>().unwrap_or(f64::NAN)
}

// ---- inputs and results (the JSON shapes of the browser's calls, field names as the page uses them) ----

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Budget {
    #[cfg_attr(feature = "serde", serde(rename = "maxXY"))]
    pub max_xy: usize,
    #[cfg_attr(feature = "serde", serde(rename = "maxZ"))]
    pub max_z: usize,
}

/// volume size by device class: a phone must not hold a big texture and its CPU copy beside the slice cache
pub fn volume_budget(device_memory: Option<f64>) -> Budget {
    let m = match device_memory {
        Some(x) if x != 0.0 && !x.is_nan() => x,
        _ => 4.0,
    };
    if m <= 2.0 {
        Budget {
            max_xy: 128,
            max_z: 192,
        }
    } else if m <= 4.0 {
        Budget {
            max_xy: 192,
            max_z: 320,
        }
    } else {
        Budget {
            max_xy: 256,
            max_z: 512,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct SpacingIn {
    #[cfg_attr(feature = "serde", serde(default))]
    pub r: Option<f64>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub c: Option<f64>,
}

/// one slice's header fields (null where absent or not a number)
#[derive(Debug, Clone, Default, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Header {
    #[cfg_attr(feature = "serde", serde(default))]
    pub iop: Option<Vec<Option<f64>>>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub ipp: Option<Vec<Option<f64>>>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub spacing: Option<SpacingIn>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub thickness: Option<f64>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub cols: Option<f64>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub rows: Option<f64>,
    #[cfg_attr(feature = "serde", serde(default, rename = "frameUID"))]
    pub frame_uid: Option<String>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub modality: Option<String>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub samples: Option<f64>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub frames: Option<f64>,
}

/// a position as JavaScript's finite3 takes it: three or more entries, the first three finite numbers
pub fn finite3(v: &Option<Vec<Option<f64>>>) -> Option<V3> {
    let v = v.as_ref()?;
    match (v.first(), v.get(1), v.get(2)) {
        (Some(Some(a)), Some(Some(b)), Some(Some(c)))
            if a.is_finite() && b.is_finite() && c.is_finite() =>
        {
            Some([*a, *b, *c])
        }
        _ => None,
    }
}
fn arr3(v: &[f64]) -> V3 {
    [v[0], v[1], v[2]]
}
fn truthy(x: Option<f64>) -> Option<f64> {
    x.filter(|v| *v != 0.0 && !v.is_nan())
}

/// What one series contributes: the ends' header numbers, and for an uneven stack every slice's position.
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Stack {
    pub n: usize,
    pub cols: usize,
    pub rows: usize,
    #[cfg_attr(feature = "serde", serde(rename = "X"))]
    pub x: V3,
    #[cfg_attr(feature = "serde", serde(rename = "Y"))]
    pub y: V3,
    #[cfg_attr(feature = "serde", serde(rename = "N"))]
    pub nrm: V3,
    pub dc: f64,
    pub dr: f64,
    pub first: V3,
    pub step: V3,
    pub dir: V3,
    pub gap: f64,
    #[cfg_attr(feature = "serde", serde(rename = "frameUID"))]
    pub frame_uid: Option<String>,
    pub modality: String,
    pub oriented: bool,
    pub positioned: bool,
    pub uneven: bool,
    pub pos: Option<Vec<Option<V3>>>,
    #[cfg_attr(feature = "serde", serde(rename = "use"))]
    pub used: Option<Vec<u8>>,
    pub ends: [usize; 2],
    #[cfg_attr(
        feature = "serde",
        serde(rename = "maxGap", default, skip_serializing_if = "Option::is_none")
    )]
    pub max_gap: Option<f64>,
    /// each image's instance number in file order, when the caller has them (they tell which file is missing)
    #[cfg_attr(
        feature = "serde",
        serde(default, skip_serializing_if = "Option::is_none")
    )]
    pub inst: Option<Vec<Option<f64>>>,
    /// Some(true): no position and no slice thickness in the file, so the distance between the images is made up
    #[cfg_attr(
        feature = "serde",
        serde(
            rename = "gapGuessed",
            default,
            skip_serializing_if = "Option::is_none"
        )
    )]
    pub gap_guessed: Option<bool>,
}
/// X-ray pictures (one projection each): several in a series are views, never slices of a stack.
const PROJECTIONS: [&str; 8] = ["CR", "DX", "MG", "PX", "IO", "XA", "RF", "RG"];

/// One series as a stack, from its first and last slice's header fields, and (four or more slices) the
/// second and the second-to-last. None when it cannot be a 3D stack: one image, a colour or multi-frame
/// clip, no size, orientation that turns, every image at one position (a time series). Slices that do not
/// advance evenly flag `uneven` (every slice's own position is needed: `with_positions`).
pub fn stack_info(
    h_first: Option<&Header>,
    h_last: Option<&Header>,
    n: usize,
    h_second: Option<&Header>,
    h_penult: Option<&Header>,
) -> Option<Stack> {
    let (hf, hl) = (h_first?, h_last?);
    if n < 2 {
        return None;
    }
    if truthy(hf.samples).unwrap_or(1.0) != 1.0 || truthy(hf.frames).unwrap_or(1.0) > 1.0 {
        return None;
    }
    let (cols, rows) = match (hf.cols, hf.rows) {
        (Some(c), Some(r)) if c > 0.0 && r > 0.0 => (c, r),
        _ => return None,
    };
    if hl.cols != Some(cols) || hl.rows != Some(rows) {
        return None;
    }
    let (mut x, mut y, mut oriented) = ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0], false);
    if let Some(iop) = iop6(&hf.iop) {
        if let (Some(ux), Some(uy)) = (unit(arr3(&iop[0..3])), unit(arr3(&iop[3..6]))) {
            if dot(ux, uy).abs() < 0.1 {
                x = ux;
                y = uy;
                oriented = true;
            }
        }
    }
    if oriented && hl.iop.is_some() {
        let li = iop6(&hl.iop).unwrap_or([f64::NAN; 6]);
        let ok = match (unit(arr3(&li[0..3])), unit(arr3(&li[3..6]))) {
            (Some(lx), Some(ly)) => dot(lx, x) >= 0.99 && dot(ly, y) >= 0.99,
            _ => false,
        };
        if !ok {
            return None; // the orientation turns within the series: not one stack
        }
    }
    let nrm = unit(cross(x, y))?;
    let sp = hf.spacing.clone().unwrap_or_default();
    let dc = match sp.c {
        Some(c) if c > 0.0 => c,
        _ => 1.0,
    };
    let dr = match sp.r {
        Some(r) if r > 0.0 => r,
        _ => 1.0,
    };
    let first = finite3(&hf.ipp);
    let mut step: Option<V3> = None;
    let mut uneven = false;
    if let (Some(f), Some(l)) = (first, finite3(&hl.ipp)) {
        if len(sub(l, f)) < 0.01 {
            return None; // every image at one position: a time series, not a stack
        }
        let s = scale(sub(l, f), 1.0 / (n as f64 - 1.0));
        let along = dot(s, nrm);
        let pairs = [
            (Some(f), h_second.and_then(|h| finite3(&h.ipp))),
            (h_penult.and_then(|h| finite3(&h.ipp)), Some(l)),
        ];
        for (a, b) in pairs {
            if let (true, Some(a), Some(b)) = (n >= 4, a, b) {
                if (dot(sub(b, a), nrm) - along).abs() > 0.25 * along.abs() + 0.01 {
                    uneven = true;
                }
            }
        }
        let l2 = len(s);
        // a stack moves along its normal; one that slides sideways or not at all is a scout set or a time series
        step = if !(l2 > 0.01 && l2 < 50.0) || dot(s, nrm).abs() / l2 < 0.5 {
            None
        } else {
            Some(s)
        };
    }
    let positioned = step.is_some();
    let modality = hf.modality.clone().unwrap_or_default();
    if !positioned && PROJECTIONS.contains(&modality.trim()) {
        return None;
    }
    let thick = hf.thickness.filter(|t| *t > 0.0);
    let step = step.unwrap_or_else(|| scale(nrm, thick.unwrap_or(dc.min(dr))));
    let first = first.unwrap_or([0.0, 0.0, 0.0]);
    Some(Stack {
        n,
        cols: cols as usize,
        rows: rows as usize,
        x,
        y,
        nrm,
        dc,
        dr,
        first,
        step,
        dir: unit(step).unwrap_or(nrm),
        gap: len(step),
        frame_uid: hf.frame_uid.clone().filter(|s| !s.is_empty()),
        modality,
        oriented,
        positioned,
        uneven: positioned && uneven,
        pos: None,
        used: None,
        ends: [0, n - 1],
        gap_guessed: (!positioned && thick.is_none()).then_some(true),
        max_gap: None,
        inst: None,
    })
}
// an orientation as JavaScript reads it: a null entry counts as 0, a missing one as NaN (then no unit vector)
fn iop6(v: &Option<Vec<Option<f64>>>) -> Option<[f64; 6]> {
    let v = v.as_ref()?;
    let mut o = [f64::NAN; 6];
    for (k, x) in v.iter().take(6).enumerate() {
        o[k] = x.unwrap_or(0.0);
    }
    Some(o)
}

/// The position of slice i: its own, when the stack has every slice's (an uneven one), else first + i * step.
pub fn slice_pos(st: &Stack, i: usize) -> V3 {
    if let Some(Some(p)) = st.pos.as_ref().and_then(|v| v.get(i)) {
        return *p;
    }
    add(st.first, scale(st.step, i as f64))
}
fn ends_of(st: &Stack) -> [usize; 2] {
    st.ends
}

/// An uneven stack with every slice's ImagePositionPatient (None where unreadable): one kind of image is used (the
/// first image at each position of the first kind: two images per position would mix two contrasts, and where a
/// file of that kind is lost the position stays a gap, never the other kind), the ends are the lowest and highest
/// along the normal, `gap` the finest distance between used positions and `max_gap` the widest. None when
/// fewer than two positions are known - except a stack with no position tags at all, which stays as it was.
pub fn with_positions(st: &Stack, ipps: &[Option<V3>]) -> Option<Stack> {
    let nrm = st.nrm;
    let mut seen: Vec<f64> = Vec::new();
    let mut used = vec![0u8; st.n];
    let pos: Vec<Option<V3>> = (0..st.n)
        .map(|i| {
            ipps.get(i)
                .copied()
                .flatten()
                .filter(|p| p.iter().all(|x| x.is_finite()))
        })
        .collect();
    let zs: Vec<Option<f64>> = pos.iter().map(|p| p.map(|p| dot(p, nrm))).collect();
    let kinds = kinds_from(&zs, st.inst.as_deref());
    let kind0 = kinds.iter().flatten().min().copied();
    for i in 0..st.n {
        let Some(p) = pos[i] else {
            continue;
        };
        let z = dot(p, nrm);
        if kinds[i] != kind0 || seen.iter().any(|q| (q - z).abs() < 0.01) {
            continue;
        }
        seen.push(z);
        used[i] = 1;
    }
    if seen.is_empty() && !st.positioned {
        // a series without position tags at all: no slice told us more, it stays placed by its slice thickness
        return Some(st.clone());
    }
    if seen.len() < 2 {
        return None;
    }
    let mut zs = seen.clone();
    zs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let mut gaps: Vec<f64> = zs.windows(2).map(|w| w[1] - w[0]).collect();
    gaps.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let gap = gaps[0].max(0.01);
    let max_gap = *gaps.last().unwrap();
    let (mut lo, mut hi): (Option<usize>, Option<usize>) = (None, None);
    for i in 0..st.n {
        if used[i] == 0 {
            continue;
        }
        let z = dot(pos[i].unwrap(), nrm);
        if lo.is_none_or(|k| z < dot(pos[k].unwrap(), nrm)) {
            lo = Some(i);
        }
        if hi.is_none_or(|k| z > dot(pos[k].unwrap(), nrm)) {
            hi = Some(i);
        }
    }
    let (lo, hi) = (lo?, hi?);
    Some(Stack {
        first: pos[lo].unwrap(),
        pos: Some(pos),
        used: Some(used),
        gap,
        max_gap: Some(max_gap),
        inst: st.inst.clone(),
        gap_guessed: None,
        ends: [lo, hi],
        dir: nrm,
        step: scale(nrm, gap),
        ..st.clone()
    })
}

/// Read every slice's position before building? Always from a file on this device; over HTTP only for a
/// stack whose ends already show it is uneven (each header is a read; the panel asks first).
pub fn read_all_positions(st: Option<&Stack>, remote: bool) -> bool {
    st.is_some_and(|s| !remote || s.uneven)
}

/// The stacks that join the reference in "all series": the same scan (frame of reference) and modality,
/// with position tags. A CT's Hounsfield units mean the same in every series, so any orientation joins.
/// Other modalities differ in contrast series to series, so only same-orientation sections that add new
/// ground join.
pub fn merge_set(stacks: &[Option<Stack>], reference: usize, is_ct: bool) -> Vec<usize> {
    let r = match stacks.get(reference) {
        Some(Some(r)) => r,
        _ => return vec![],
    };
    let mut out = vec![reference];
    if !r.positioned {
        return out;
    }
    let slab = |st: &Stack| {
        let [e0, e1] = ends_of(st);
        let a = dot(slice_pos(st, e0), r.nrm);
        let b = dot(slice_pos(st, e1), r.nrm);
        let g = st.gap / 2.0;
        (a.min(b) - g, a.max(b) + g)
    };
    for (k, st) in stacks.iter().enumerate() {
        let st = match st {
            Some(s) if k != reference => s,
            _ => continue,
        };
        if !st.positioned || !st.oriented || !r.oriented {
            continue;
        }
        if let (Some(a), Some(b)) = (&r.frame_uid, &st.frame_uid) {
            if a != b {
                continue;
            }
        }
        if st.modality != r.modality {
            continue;
        }
        if !is_ct {
            if dot(r.nrm, st.nrm).abs() < 0.996 || dot(r.x, st.x).abs() < 0.996 {
                continue;
            }
            let (a0, a1) = slab(st);
            let overlaps = out.iter().any(|&j| {
                let (b0, b1) = slab(stacks[j].as_ref().unwrap());
                let ov = a1.min(b1) - a0.max(b0);
                ov > 0.5 * (a1 - a0).min(b1 - b0)
            });
            if overlaps {
                continue;
            }
        }
        out.push(k);
    }
    out
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Dims {
    pub nx: usize,
    pub ny: usize,
    pub nz: usize,
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Grid {
    #[cfg_attr(feature = "serde", serde(rename = "X"))]
    pub x: V3,
    #[cfg_attr(feature = "serde", serde(rename = "Y"))]
    pub y: V3,
    #[cfg_attr(feature = "serde", serde(rename = "N"))]
    pub nrm: V3,
    pub origin: V3,
    pub vox: V3,
    pub dims: Dims,
    pub m: M4,
    pub center: V3,
    pub radius: f64,
    pub voxel: f64,
}

/// The grid over the stacks (the first is the reference: its axes are the grid's). Voxels as fine as the
/// finest stack, coarsened to fit the budget.
pub fn plan_grid(stacks: &[Stack], budget: Budget) -> Grid {
    plan_grid_in(stacks, budget, None).expect("a grid over the whole stacks always exists")
}

/// A box around a point, patient mm: the detail volume's ground (a cube of side 2 x half, on the grid's axes).
#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Region {
    pub center: V3,
    pub half: f64,
}

/// The detail box around a point: as large as the budget holds at the stacks' own pixel size (the scan's own
/// sharpness), at least DETAIL_HALF_MIN and at most DETAIL_HALF_MAX mm each way.
pub const DETAIL_HALF_MIN: f64 = 10.0;
pub const DETAIL_HALF_MAX: f64 = 40.0;
pub fn detail_region(stacks: &[Stack], budget: Budget, center: V3) -> Region {
    let px = stacks
        .iter()
        .map(|s| s.dc.min(s.dr))
        .filter(|v| v.is_finite() && *v > 0.0)
        .fold(f64::INFINITY, f64::min);
    let half = if px.is_finite() {
        (budget.max_xy as f64 * px / 2.0).clamp(DETAIL_HALF_MIN, DETAIL_HALF_MAX)
    } else {
        DETAIL_HALF_MIN
    };
    Region { center, half }
}

/// The grid over the stacks, or over the part of them inside `region` (None when the region misses them).
pub fn plan_grid_in(stacks: &[Stack], budget: Budget, region: Option<&Region>) -> Option<Grid> {
    let r = &stacks[0];
    let (gx, gy, gn) = (r.x, r.y, r.nrm);
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    let (mut px, mut gap) = (f64::INFINITY, f64::INFINITY);
    for st in stacks {
        px = px.min(st.dc).min(st.dr);
        gap = gap.min(st.gap);
        for i in ends_of(st) {
            let p0 = slice_pos(st, i);
            let (cm, rm) = (st.cols as f64 - 0.5, st.rows as f64 - 0.5);
            for (c, rr) in [(-0.5, -0.5), (cm, -0.5), (-0.5, rm), (cm, rm)] {
                let p = add(add(p0, scale(st.x, c * st.dc)), scale(st.y, rr * st.dr));
                let q = [dot(p, gx), dot(p, gy), dot(p, gn)];
                for a in 0..3 {
                    lo[a] = lo[a].min(q[a]);
                    hi[a] = hi[a].max(q[a]);
                }
            }
            // the slab of slice thickness around its centre
            let (g, qn) = (st.gap / 2.0, dot(p0, gn));
            lo[2] = lo[2].min(qn - g);
            hi[2] = hi[2].max(qn + g);
        }
    }
    if let Some(rg) = region {
        let c = [dot(rg.center, gx), dot(rg.center, gy), dot(rg.center, gn)];
        if !c.iter().all(|v| v.is_finite()) || rg.half.is_nan() || rg.half <= 0.0 {
            return None;
        }
        for a in 0..3 {
            lo[a] = lo[a].max(c[a] - rg.half);
            hi[a] = hi[a].min(c[a] + rg.half);
            if hi[a].is_nan() || lo[a].is_nan() || hi[a] <= lo[a] {
                return None;
            }
        }
    }
    let (ex, ey, ez) = (hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    let vxy = px.max(ex.max(ey) / budget.max_xy as f64);
    let vz = gap.max(ez / budget.max_z as f64);
    let fit = |e: f64, v: f64, max: usize| ((e / v - 1e-9).ceil() as usize).clamp(1, max.max(1));
    let nx = fit(ex, vxy, budget.max_xy);
    let ny = fit(ey, vxy, budget.max_xy);
    let nz = fit(ez, vz, budget.max_z);
    let origin = add(add(scale(gx, lo[0]), scale(gy, lo[1])), scale(gn, lo[2]));
    let (vx, vy, vzz) = (ex / nx as f64, ey / ny as f64, ez / nz as f64);
    let m = affine(scale(gx, ex), scale(gy, ey), scale(gn, ez), origin);
    let center = add(
        origin,
        scale(add(add(scale(gx, ex), scale(gy, ey)), scale(gn, ez)), 0.5),
    );
    Some(Grid {
        x: gx,
        y: gy,
        nrm: gn,
        origin,
        vox: [vx, vy, vzz],
        dims: Dims { nx, ny, nz },
        m,
        center,
        radius: hypot3(ex, ey, ez) / 2.0,
        voxel: vx.min(vy).min(vzz),
    })
}

// the grid box's span along a direction, mm (dot of its corners with it)
fn grid_span_along(grid: &Grid, d: V3) -> (f64, f64) {
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    for c in 0..8 {
        let t = [(c & 1) as f64, ((c >> 1) & 1) as f64, ((c >> 2) & 1) as f64];
        let z = dot(apply4(&grid.m, t, 1.0), d);
        lo = lo.min(z);
        hi = hi.max(z);
    }
    (lo, hi)
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Chosen {
    pub list: Vec<usize>,
    pub spacing: f64,
    #[cfg_attr(
        feature = "serde",
        serde(default, skip_serializing_if = "Option::is_none")
    )]
    pub sides: Option<Vec<[f64; 2]>>,
}

/// The slices of a stack worth reading: one per voxel along the stack's own direction, always the last
/// one too; by position (with each slice's own two sides) when the stack has every position.
pub fn choose_slices(grid: &Grid, st: &Stack) -> Chosen {
    let d = st.dir;
    let along = hypot3(
        dot(d, grid.x) * grid.vox[0],
        dot(d, grid.y) * grid.vox[1],
        dot(d, grid.nrm) * grid.vox[2],
    );
    if let (Some(pos), Some(used)) = (&st.pos, &st.used) {
        let z = |i: usize| dot(pos[i].unwrap(), st.nrm);
        let mut idx: Vec<usize> = (0..st.n).filter(|&i| used[i] != 0).collect();
        idx.sort_by(|&a, &b| z(a).partial_cmp(&z(b)).unwrap());
        let mut list: Vec<usize> = Vec::new();
        let last = *idx.last().unwrap();
        for &i in &idx {
            if list.is_empty() || z(i) - z(*list.last().unwrap()) >= along * 0.9 || i == last {
                list.push(i);
            }
        }
        // each chosen slice covers half the way to each neighbour; a gap much wider than the usual one is a
        // hole (missing files) and stays empty: that side gets only the usual half
        let gaps: Vec<f64> = list.windows(2).map(|w| z(w[1]) - z(w[0])).collect();
        let usual = if gaps.is_empty() {
            st.gap
        } else {
            let mut s = gaps.clone();
            s.sort_by(|a, b| a.partial_cmp(b).unwrap());
            s[s.len() >> 1]
        };
        let half = |g: f64| (if g > 1.5 * usual { usual } else { g }) / 2.0;
        let sides: Vec<[f64; 2]> = (0..list.len())
            .map(|k| {
                [
                    if k > 0 {
                        half(gaps[k - 1])
                    } else {
                        usual / 2.0
                    },
                    if k < gaps.len() {
                        half(gaps[k])
                    } else {
                        usual / 2.0
                    },
                ]
            })
            .collect();
        let widest = sides
            .iter()
            .map(|s| s[0].max(s[1]))
            .fold(f64::NEG_INFINITY, f64::max);
        // a detail grid covers part of the stack: only the slices whose ground meets it are read
        let (glo, ghi) = grid_span_along(grid, st.nrm);
        let keep: Vec<usize> = (0..list.len())
            .filter(|&k| z(list[k]) + sides[k][1] >= glo && z(list[k]) - sides[k][0] <= ghi)
            .collect();
        return Chosen {
            list: keep.iter().map(|&k| list[k]).collect(),
            spacing: 2.0 * widest,
            sides: Some(keep.iter().map(|&k| sides[k]).collect()),
        };
    }
    let k = (js_round(along / st.gap) as usize).max(1);
    let mut out: Vec<usize> = (0..st.n).step_by(k).collect();
    if *out.last().unwrap() != st.n - 1 {
        out.push(st.n - 1);
    }
    let (glo, ghi) = grid_span_along(grid, st.nrm);
    let reach = k as f64 * st.gap;
    out.retain(|&i| {
        let z = dot(slice_pos(st, i), st.nrm);
        z + reach >= glo && z - reach <= ghi
    });
    Chosen {
        list: out,
        spacing: k as f64 * st.gap,
        sides: None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct PlanEntry {
    pub s: usize,
    pub j: usize,
    pub i: usize,
    pub reach: usize,
}

/// Coarse to fine over all stacks: about eight spread slices of every stack first, then the midpoints,
/// down to all. reach = how many chosen slices on either side this one stands in for until they arrive.
pub fn build_plan(lists: &[Vec<usize>]) -> Vec<PlanEntry> {
    let mut passes: Vec<Vec<PlanEntry>> = Vec::new();
    for (s, list) in lists.iter().enumerate() {
        let mut st = 1usize;
        while st * 8 < list.len() {
            st *= 2;
        }
        let mut seen = vec![false; list.len()];
        let mut p = 0;
        let mut k = st;
        while k >= 1 {
            if passes.len() <= p {
                passes.push(Vec::new());
            }
            let mut j = 0;
            while j < list.len() {
                if !seen[j] {
                    seen[j] = true;
                    passes[p].push(PlanEntry {
                        s,
                        j,
                        i: list[j],
                        reach: k,
                    });
                }
                j += k;
            }
            k /= 2;
            p += 1;
        }
    }
    passes.concat()
}

/// The volume being built: values (1..255; 0 = no slice reached this voxel) and, per voxel, the quality
/// byte of `place_slice` (distance to the slice that wrote it in 1/8 voxel, low 7 bits; bit 7 = inside
/// that slice's own slab; 255 = none).
#[derive(Debug, Clone, PartialEq)]
pub struct Volume {
    pub dims: Dims,
    pub vol: Vec<u8>,
    pub qual: Vec<u8>,
}
/// None when the memory for it is refused (a phone short of memory: an answer, not a crash).
pub fn volume_buffers(dims: Dims) -> Option<Volume> {
    let n = dims.nx.checked_mul(dims.ny)?.checked_mul(dims.nz)?;
    let filled = |v: u8| {
        let mut b = Vec::new();
        b.try_reserve_exact(n).ok()?;
        b.resize(n, v);
        Some(b)
    };
    Some(Volume {
        dims,
        vol: filled(0)?,
        qual: filled(255)?,
    })
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Range {
    pub lo: f64,
    pub hi: f64,
}
pub const CT_LO: f64 = -1024.0;
pub const CT_HI: f64 = 3071.0;
/// a CT's padding (outside the scanned range): exactly the lowest stored number, never noisy real air
pub const CT_PAD: f64 = -1024.0;

/// The stored range in rescaled units (CT: fixed Hounsfield units; others: around the file's own window).
pub fn store_range(is_ct: bool, wc0: Option<f64>, ww0: Option<f64>) -> Range {
    if is_ct {
        return Range {
            lo: CT_LO,
            hi: CT_HI,
        };
    }
    let w = match ww0 {
        Some(w) if w.is_finite() && w > 1.0 => w,
        _ => 256.0,
    };
    let c = match wc0 {
        Some(c) if c.is_finite() => c,
        _ => w / 2.0,
    };
    Range {
        lo: c - w / 2.0,
        hi: c + w,
    }
}
pub fn to_norm(value: f64, r: Range) -> f64 {
    ((value - r.lo) / (r.hi - r.lo)).clamp(0.0, 1.0)
}

/// a slice's own slab: one half-thickness, or one each way along the stack normal (lo toward lower positions)
#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize), serde(untagged))]
pub enum Final {
    Both(f64),
    Sides { lo: f64, hi: f64 },
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Slab {
    #[cfg_attr(feature = "serde", serde(rename = "final"))]
    pub fin: Final,
    pub half: f64,
}

/// The slab of one planned slice: its own (final) half-thickness, and the wider one while it stands in for
/// neighbours not read yet (reach).
pub fn slab_for(spacing: f64, reach: usize, voxel: f64) -> Slab {
    let fin = spacing / 2.0 + voxel * 0.01;
    Slab {
        fin: Final::Both(fin),
        half: (spacing * reach as f64) / 2.0 + voxel * 0.01,
    }
}
/// The slab of entry j of a chosen list: by its own sides when the stack has every position.
pub fn slab_of(chosen: &Chosen, j: usize, reach: usize, voxel: f64) -> Slab {
    match &chosen.sides {
        None => slab_for(chosen.spacing, reach, voxel),
        Some(sides) => {
            let [lo, hi] = sides[j];
            let e = voxel * 0.01;
            Slab {
                fin: Final::Sides {
                    lo: lo + e,
                    hi: hi + e,
                },
                half: lo.max(hi) * reach as f64 + e,
            }
        }
    }
}

/// One slice into the volume: every voxel within `half_slab` mm of the slice plane that the slice covers
/// takes the slice's value there (k x k pixels averaged over a voxel's width), unless a nearer slice
/// already wrote it; never past the stack's own ends. Pixels at or below `pad_at` (rescaled) are padding:
/// a voxel of only padding is written as "no data" (0) by position. Any orientation: the march runs over the
/// two grid axes closest to the slice plane and solves the third. Returns the [z0, z1) layers touched.
#[allow(clippy::too_many_arguments)]
pub fn place_slice<T: Copy + Into<f64>>(
    grid: &Grid,
    buf: &mut Volume,
    st: &Stack,
    pos: V3,
    px: &[T],
    slope: f64,
    icept: f64,
    range: Range,
    half_slab: f64,
    pad_at: Option<f64>,
    fin: Option<Final>,
) -> Option<(usize, usize)> {
    let Dims { nx, ny, nz } = grid.dims;
    let [vx, vy, vz] = grid.vox;
    let n = st.nrm;
    let a = [
        vx * dot(n, grid.x),
        vy * dot(n, grid.y),
        vz * dot(n, grid.nrm),
    ]; // mm per voxel step, along the normal
    let b = dot(n, sub(pos, grid.origin));
    let mut d_ax = 0;
    for k in 1..3 {
        if a[k].abs() > a[d_ax].abs() {
            d_ax = k;
        }
    }
    let u_ax = if d_ax == 0 { 1 } else { 0 };
    let v_ax = if d_ax == 2 { 1 } else { 2 };
    let size = [nx, ny, nz];
    let strides = [1, nx, nx * ny];
    let (cols, rows) = (st.cols, st.rows);
    // the slice's corners in voxel coordinates bound the (u, v) march
    let (mut u0, mut u1, mut v0, mut v1) = (
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
    );
    let (cm, rm) = (cols as f64 - 0.5, rows as f64 - 0.5);
    for (c, r) in [(-0.5, -0.5), (cm, -0.5), (-0.5, rm), (cm, rm)] {
        let p = sub(
            add(add(pos, scale(st.x, c * st.dc)), scale(st.y, r * st.dr)),
            grid.origin,
        );
        let g = [
            dot(p, grid.x) / vx,
            dot(p, grid.y) / vy,
            dot(p, grid.nrm) / vz,
        ];
        u0 = u0.min(g[u_ax]);
        u1 = u1.max(g[u_ax]);
        v0 = v0.min(g[v_ax]);
        v1 = v1.max(g[v_ax]);
    }
    let ua = u0.floor().max(0.0) as i64;
    let ub = (u1.ceil() as i64).min(size[u_ax] as i64);
    let va = v0.floor().max(0.0) as i64;
    let vb = (v1.ceil() as i64).min(size[v_ax] as i64);
    if !u0.is_finite() || !v0.is_finite() || ua >= ub || va >= vb {
        return None;
    }
    let ad = a[d_ax];
    let slab_vox = (half_slab / ad.abs()).max(0.5);
    let in_plane = grid.vox[u_ax].max(grid.vox[v_ax]); // a voxel's width across the slice
    let kc = (js_round(in_plane / st.dc) as i64).clamp(1, 4);
    let kr = (js_round(in_plane / st.dr) as i64).clamp(1, 4);
    let scale_q = 255.0 / (range.hi - range.lo);
    let q_unit = grid.voxel / 8.0;
    let fin = fin.unwrap_or(Final::Both(half_slab));
    let pad = pad_at.unwrap_or(f64::NEG_INFINITY);
    // never past the stack's own ends: a stand-in slab must not paint ground no slice of this series covers
    let [e0, e1] = ends_of(st);
    let (n0, n1) = (dot(slice_pos(st, e0), n), dot(slice_pos(st, e1), n));
    let g2 = st.max_gap.filter(|g| *g != 0.0).unwrap_or(st.gap) / 2.0;
    let (n_lo, n_hi, pos_n) = (n0.min(n1) - g2, n0.max(n1) + g2, dot(pos, n));
    let axes = [grid.x, grid.y, grid.nrm];
    let (mut z0, mut z1) = (i64::MAX, i64::MIN);
    let mut g = [0.0f64; 3];
    for v in va..vb {
        for u in ua..ub {
            g[u_ax] = u as f64 + 0.5;
            g[v_ax] = v as f64 + 0.5;
            let gd = (b - a[u_ax] * g[u_ax] - a[v_ax] * g[v_ax]) / ad; // where the plane crosses this column
            g[d_ax] = gd;
            // the plane point in patient mm -> slice pixel
            let p = add(
                grid.origin,
                add(
                    add(scale(axes[0], g[0] * vx), scale(axes[1], g[1] * vy)),
                    scale(axes[2], g[2] * vz),
                ),
            );
            let q = sub(p, pos);
            let cc = dot(q, st.x) / st.dc;
            let rr = dot(q, st.y) / st.dr;
            if cc < -0.5 || cc > cm || rr < -0.5 || rr > rm {
                continue;
            }
            let (mut sum, mut cnt) = (0.0f64, 0u32);
            let ca = js_round(cc - (kc as f64 - 1.0) / 2.0) as i64;
            let ra = js_round(rr - (kr as f64 - 1.0) / 2.0) as i64;
            for r in ra.max(0)..(ra + kr).min(rows as i64) {
                for c in ca.max(0)..(ca + kc).min(cols as i64) {
                    // a pixel the buffer lacks reads as NaN in JavaScript: never above the padding level
                    let raw: f64 = match px.get(r as usize * cols + c as usize) {
                        Some(x) => (*x).into(),
                        None => continue,
                    };
                    if raw * slope + icept > pad {
                        sum += raw;
                        cnt += 1;
                    }
                }
            }
            // only padding under this voxel: the slice measured nothing here - "no data" (0), by position
            let byte = if cnt == 0 {
                0u8
            } else {
                let val = js_round(((sum / cnt as f64) * slope + icept - range.lo) * scale_q);
                val.clamp(1.0, 255.0) as u8 // 0 is kept for "no slice here"
            };
            let sd = size[d_ax] as f64;
            if gd < -slab_vox || gd > sd + slab_vox {
                continue; // the plane passes this column outside the grid
            }
            let lo = ((gd - slab_vox - 0.5).ceil().max(0.0)) as i64;
            let hi = ((gd + slab_vox - 0.5).floor()).min(sd - 1.0) as i64;
            let near = (gd.floor().max(0.0)).min(sd - 1.0) as i64;
            let (from, to) = (lo.min(near), hi.max(near));
            let base = u as usize * strides[u_ax] + v as usize * strides[v_ax];
            for d in from..=to {
                let signed = ad * (d as f64 + 0.5 - gd);
                let dist = signed.abs();
                if pos_n + signed < n_lo || pos_n + signed > n_hi {
                    continue;
                }
                // quality: distance in 1/8 voxel (low 7 bits, nearer wins), bit 7 = within this slice's own slab
                let own = match fin {
                    Final::Both(h) => dist <= h,
                    Final::Sides { lo, hi } => {
                        if signed < 0.0 {
                            -signed <= lo
                        } else {
                            signed <= hi
                        }
                    }
                };
                let qv = (js_round(dist / q_unit).min(126.0) as u8) | if own { 128 } else { 0 };
                let idx = base + d as usize * strides[d_ax];
                let old = buf.qual[idx];
                // nearer wins; at the same (quantised) distance a voxel inside its writer's own slab is never
                // handed to a slice it lies outside of (else finishing would clear whole layers)
                if (qv & 127) < (old & 127)
                    || ((qv & 127) == (old & 127) && ((qv & 128) != 0 || (old & 128) == 0))
                {
                    buf.qual[idx] = qv;
                    buf.vol[idx] = byte;
                    let z = if d_ax == 2 { d } else { v }; // the grid's third axis is either the depth or v
                    z0 = z0.min(z);
                    z1 = z1.max(z);
                }
            }
        }
    }
    if z0 <= z1 {
        Some((z0 as usize, z1 as usize + 1))
    } else {
        None
    }
}

/// The build has placed every planned slice: a voxel only a stand-in reached becomes "no data", so the
/// finished volume is the same whatever order the slices arrived in. Returns how many it cleared.
pub fn finish_volume(buf: &mut Volume) -> usize {
    let mut n = 0;
    for i in 0..buf.vol.len() {
        if buf.qual[i] & 128 == 0 && buf.vol[i] != 0 {
            buf.vol[i] = 0;
            buf.qual[i] = 255;
            n += 1;
        }
    }
    n
}

/// a 256-bin histogram of 8-bit values
pub fn histogram(layer: &[u8], hist: &mut [u32; 256]) {
    for &v in layer {
        hist[v as usize] += 1;
    }
}
/// Otsu's threshold over a 256-bin histogram (separates air from tissue on an MR)
pub fn otsu(hist: &[f64; 256]) -> usize {
    let (mut total, mut sum) = (0.0, 0.0);
    for (i, &h) in hist.iter().enumerate() {
        total += h;
        sum += i as f64 * h;
    }
    if total == 0.0 {
        return 64;
    }
    let (mut wb, mut sumb, mut best, mut at) = (0.0, 0.0, 0.0, 64usize);
    for (t, &h) in hist.iter().enumerate().take(255) {
        wb += h;
        if wb == 0.0 {
            continue;
        }
        let wf = total - wb;
        if wf == 0.0 {
            break;
        }
        sumb += t as f64 * h;
        let (mb, mf) = (sumb / wb, (sum - sumb) / wf);
        let v = wb * wf * (mb - mf) * (mb - mf);
        if v > best {
            best = v;
            at = t;
        }
    }
    at
}
/// a slice's histogram over the stored range (every step-th pixel), for the Otsu surface level
pub fn frame_histogram<T: Copy + Into<f64>>(
    px: &[T],
    slope: f64,
    icept: f64,
    r: Range,
    step: usize,
) -> [u32; 256] {
    let mut h = [0u32; 256];
    let k = 255.0 / (r.hi - r.lo);
    let mut i = 0;
    while i < px.len() {
        let raw: f64 = px[i].into();
        let q = js_round((raw * slope + icept - r.lo) * k);
        h[q.clamp(0.0, 255.0) as usize] += 1;
        i += step.max(1);
    }
    h
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Look {
    pub key: String,
    pub kind: String,
    pub level: f64,
}
/// The looks a series offers: a CT has fixed Hounsfield thresholds, anything else a surface at its Otsu
/// threshold. level = the surface threshold (0..1) or, for the projections, the brightness (0..1).
pub fn looks(is_ct: bool, otsu_t: f64) -> Vec<Look> {
    let l = |k: &str, kind: &str, level: f64| Look {
        key: k.into(),
        kind: kind.into(),
        level,
    };
    if is_ct {
        let r = Range {
            lo: CT_LO,
            hi: CT_HI,
        };
        return vec![
            l("skin", "surface", to_norm(-300.0, r)),
            l("bone", "surface", to_norm(300.0, r)),
            l("xray", "xray", 0.5),
        ];
    }
    vec![
        l("surface", "surface", otsu_t.max(8.0) / 255.0),
        l("mip", "mip", 0.5),
    ]
}
#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct LevelRange {
    pub min: f64,
    pub max: f64,
}
pub fn level_range(kind: &str, is_ct: bool) -> LevelRange {
    if kind != "surface" {
        return LevelRange { min: 0.0, max: 1.0 };
    }
    if is_ct {
        let r = Range {
            lo: CT_LO,
            hi: CT_HI,
        };
        LevelRange {
            min: to_norm(-900.0, r),
            max: to_norm(1800.0, r),
        }
    } else {
        LevelRange {
            min: 0.01,
            max: 0.9,
        }
    }
}
/// what the slider's value means: Hounsfield units on a CT surface, a percent otherwise
pub fn level_text(kind: &str, is_ct: bool, level: f64) -> String {
    if kind == "surface" && is_ct {
        format!("{} HU", js_round(CT_LO + level * (CT_HI - CT_LO)) as i64)
    } else {
        format!("{} %", js_round(level * 100.0) as i64)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct View {
    pub yaw: f64,
    pub pitch: f64,
    #[cfg_attr(feature = "serde", serde(default = "one"))]
    pub zoom: f64,
}
#[cfg(feature = "serde")]
fn one() -> f64 {
    1.0
}
pub const DEFAULT_VIEW: View = View {
    yaw: -0.5,
    pitch: 0.35,
    zoom: 1.0,
};

/// patient LPS -> view (x right, y up, z toward the viewer). yaw 0 / pitch 0 = facing the patient (their
/// left on our right, head up); pitch > 0 looks down from above, yaw turns about the vertical. Rows.
pub fn view_rotation(yaw: f64, pitch: f64) -> [V3; 3] {
    let (cy, sy, cp, sp) = (yaw.cos(), yaw.sin(), pitch.cos(), pitch.sin());
    let b = [[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]];
    let ry = [[cy, 0.0, sy], [0.0, 1.0, 0.0], [-sy, 0.0, cy]];
    let rx = [[1.0, 0.0, 0.0], [0.0, cp, -sp], [0.0, sp, cp]];
    let m3 = |p: [V3; 3], q: [V3; 3]| {
        let mut o = [[0.0; 3]; 3];
        for (r, row) in p.iter().enumerate() {
            for j in 0..3 {
                o[r][j] = row[0] * q[0][j] + row[1] * q[1][j] + row[2] * q[2][j];
            }
        }
        o
    };
    m3(rx, m3(ry, b))
}
pub fn clamp_pitch(p: f64) -> f64 {
    p.clamp(-1.5, 1.5)
}
pub fn clamp_zoom3d(z: f64) -> f64 {
    z.clamp(0.5, 8.0)
}

/// view -> texture: tex = M^-1 (center + radius * R^T view)
pub fn ray_matrix(grid: &Grid, view: View) -> Result<M4, Singular> {
    let r = view_rotation(view.yaw, view.pitch);
    let k = grid.radius;
    Ok(mul4(
        &inv_affine(&grid.m)?,
        &affine(scale(r[0], k), scale(r[1], k), scale(r[2], k), grid.center),
    ))
}
pub fn view_half(aspect: f64, zoom: f64) -> [f64; 2] {
    if aspect >= 1.0 {
        [aspect / zoom, 1.0 / zoom]
    } else {
        [1.0 / zoom, 1.0 / (aspect * zoom)]
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Plane {
    pub n: V3,
    pub c: f64,
}
/// The slice at pos (normal dir) as a plane in texture space: dot(n, p) = c, n unit length, turned toward the
/// viewer so that with the cut on the half dot(n, p) > c goes and the cut face always faces the camera.
pub fn slice_plane(grid: &Grid, pos: V3, dir: V3, view: View) -> Plane {
    let r = view_rotation(view.yaw, view.pitch);
    let toward = if dot(r[2], dir) >= 0.0 { 1.0 } else { -1.0 };
    let m = &grid.m;
    let d = scale(dir, toward);
    let n = [
        m[0] * d[0] + m[1] * d[1] + m[2] * d[2],
        m[4] * d[0] + m[5] * d[1] + m[6] * d[2],
        m[8] * d[0] + m[9] * d[1] + m[10] * d[2],
    ];
    let c = dot(sub(pos, [m[12], m[13], m[14]]), d);
    let l = len(n);
    Plane {
        n: scale(n, 1.0 / l),
        c: c / l,
    }
}

/// Does a texture-space plane pass through the volume's box? A slice beyond a Detail box cuts nothing: with the cut
/// on it would take the whole box away (the eye's side of a plane the box lies wholly on).
pub fn plane_meets_box(pl: Plane) -> bool {
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    for c in 0..8 {
        let t = [(c & 1) as f64, ((c >> 1) & 1) as f64, ((c >> 2) & 1) as f64];
        let v = dot(pl.n, t) - pl.c;
        lo = lo.min(v);
        hi = hi.max(v);
    }
    lo <= 1e-9 && hi >= -1e-9
}

/// The slice plane as slice_plane gives it, turned toward an eye at `eye` (patient mm): with the cut on, the side
/// the eye is on goes, wherever the eye is (in front of the slice, behind it, inside the scan).
pub fn slice_plane_eye(grid: &Grid, pos: V3, dir: V3, eye: V3) -> Plane {
    let toward = if dot(sub(eye, pos), dir) >= 0.0 {
        1.0
    } else {
        -1.0
    };
    let m = &grid.m;
    let d = scale(dir, toward);
    let n = [
        m[0] * d[0] + m[1] * d[1] + m[2] * d[2],
        m[4] * d[0] + m[5] * d[1] + m[6] * d[2],
        m[8] * d[0] + m[9] * d[1] + m[10] * d[2],
    ];
    let c = dot(sub(pos, [m[12], m[13], m[14]]), d);
    let l = len(n);
    Plane {
        n: scale(n, 1.0 / l),
        c: c / l,
    }
}

/// ray / unit box in texture space: [t_near, t_far]
pub fn box_hit(o: V3, d: V3) -> Option<[f64; 2]> {
    let (mut t0, mut t1) = (f64::NEG_INFINITY, f64::INFINITY);
    for a in 0..3 {
        if d[a].abs() < 1e-12 {
            if o[a] < 0.0 || o[a] > 1.0 {
                return None;
            }
            continue;
        }
        let (mut ta, mut tb) = ((0.0 - o[a]) / d[a], (1.0 - o[a]) / d[a]);
        if ta > tb {
            std::mem::swap(&mut ta, &mut tb);
        }
        t0 = t0.max(ta);
        t1 = t1.min(tb);
    }
    if t1 > t0.max(0.0) {
        Some([t0.max(0.0), t1])
    } else {
        None
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Clip {
    pub o: V3,
    pub d: V3,
    pub t0: f64,
    pub t1: f64,
    #[cfg_attr(feature = "serde", serde(rename = "viaFace"))]
    pub via_face: bool,
}
/// The ray through view point (sx, sy) clipped to the box and the cut. persp = 0: the orthographic view (the ray
/// leaves (sx, sy, 2) along -z); persp > 0: the swimming camera (from the eye at the view's origin through
/// (sx * persp, sy * persp, -1), unit length in view units), whose ray starts where the eye is when it is inside.
pub fn clip_ray(
    a: &M4,
    sx: f64,
    sy: f64,
    persp: f64,
    cut: bool,
    plane: Option<Plane>,
) -> Option<Clip> {
    let (o, d) = if persp > 0.0 {
        let v = [sx * persp, sy * persp, -1.0];
        let l = len(v);
        (
            apply4(a, [0.0, 0.0, 0.0], 1.0),
            apply4(a, scale(v, 1.0 / l), 0.0),
        )
    } else {
        (
            apply4(a, [sx, sy, 2.0], 1.0),
            apply4(a, [0.0, 0.0, -1.0], 0.0),
        )
    };
    let [mut t0, mut t1] = box_hit(o, d)?;
    let mut via_face = false;
    if cut {
        let pl = plane?;
        let dn = dot(pl.n, d);
        let on = dot(pl.n, o) - pl.c;
        if dn.abs() <= 1e-12 {
            if on > 0.0 {
                return None; // parallel to the cut, on the removed side
            }
        } else {
            let tp = -on / dn;
            if dn < 0.0 {
                if tp > t0 {
                    t0 = tp;
                    via_face = true;
                }
            } else {
                t1 = t1.min(tp);
            }
        }
        if t1 <= t0 {
            return None;
        }
    }
    Some(Clip {
        o,
        d,
        t0,
        t1,
        via_face,
    })
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct PickOpt {
    pub kind: String,
    #[cfg_attr(feature = "serde", serde(default))]
    pub level: f64,
    pub step: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub cut: bool,
    #[cfg_attr(feature = "serde", serde(default))]
    pub plane: Option<Plane>,
    #[cfg_attr(feature = "serde", serde(default, rename = "faceLevel"))]
    pub face_level: Option<f64>,
    /// the swimming camera's tan(half the field of view); 0 = the orthographic view
    #[cfg_attr(feature = "serde", serde(default))]
    pub persp: f64,
    /// "glass": a second boundary level (bone on a CT)
    #[cfg_attr(feature = "serde", serde(default))]
    pub level2: Option<f64>,
    /// the slice layer as drawn: its plane, where a point lies on its image (slice_map) and its opacity
    #[cfg_attr(feature = "serde", serde(default))]
    pub slice: Option<SliceLayer>,
    /// the 3D layer's opacity (1 = as before the layers)
    #[cfg_attr(feature = "serde", serde(default = "one_f"))]
    pub a3: f64,
    /// "glass": each boundary layer's opacity as drawn (glass_alpha; absent: 1, the first boundary wins)
    #[cfg_attr(feature = "serde", serde(default))]
    pub alphas: Option<Vec<f64>>,
    /// the projections' drawing numbers, as the shader takes them (absent: a projection shows at the 3D's opacity):
    /// the window [lo, hi] (0..1), air (0..1), mm per ray unit, the stored range in Hounsfield units
    #[cfg_attr(feature = "serde", serde(default))]
    pub win: Option<[f64; 2]>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub air: f64,
    #[cfg_attr(feature = "serde", serde(default, rename = "mmPerUnit"))]
    pub mm_per_unit: f64,
    #[cfg_attr(feature = "serde", serde(default, rename = "huSpan"))]
    pub hu_span: f64,
}
#[cfg(feature = "serde")]
fn one_f() -> f64 {
    1.0
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct SliceLayer {
    pub plane: Plane,
    pub map: [f64; 8],
    pub alpha: f64,
}

// does the trilinear footprint of texture point q (its 2 x 2 x 2 voxels) touch a voxel no slice wrote? (the shader's
// touchesNoData: real air is never 0)
fn touches_no_data(vol: &[u8], dims: Dims, q: V3) -> bool {
    let n = [dims.nx, dims.ny, dims.nz];
    let base: Vec<i64> = (0..3)
        .map(|a| (q[a] * n[a] as f64 - 0.5).floor() as i64)
        .collect();
    for dz in 0..2 {
        for dy in 0..2 {
            for dx in 0..2 {
                let c = [base[0] + dx, base[1] + dy, base[2] + dz];
                let ix: Vec<usize> = (0..3)
                    .map(|a| c[a].clamp(0, n[a] as i64 - 1) as usize)
                    .collect();
                if vol
                    .get((ix[2] * dims.ny + ix[1]) * dims.nx + ix[0])
                    .copied()
                    .unwrap_or(0)
                    == 0
                {
                    return true;
                }
            }
        }
    }
    false
}
/// The screen point -> the texture point it shows, by the same march as the shader (nearest voxel): the
/// first voxel at or over the surface level, or the brightest one for a projection; a ray entering through
/// the cut face stops on the slice itself when tissue is there.
pub fn pick_point(vol: &[u8], dims: Dims, a: &M4, sx: f64, sy: f64, opt: &PickOpt) -> Option<V3> {
    let r = clip_ray(a, sx, sy, opt.persp, opt.cut, opt.plane)?;
    let (o, d) = (r.o, r.d);
    let p = |t: f64| [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]];
    // the slice image where the ray meets it (the shader's slice layer)
    let sl = opt.slice.filter(|s| s.alpha > 0.0);
    let ts = sl.and_then(|s| {
        let dn = dot(s.plane.n, d);
        if dn.abs() <= 1e-12 {
            return None;
        }
        let t = (s.plane.c - dot(s.plane.n, o)) / dn;
        let q = p(t);
        let m = s.map;
        let (u, v) = (
            dot([m[0], m[1], m[2]], q) + m[3],
            dot([m[4], m[5], m[6]], q) + m[7],
        );
        let on = (0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v);
        (on && t >= r.t0 - 1e-9 && t <= r.t1 + 1e-9).then_some(t)
    });
    // every layer on the ray, front to back, with the opacity it is drawn at; the tap goes to the one that shows most
    // (what it adds to the picture: its opacity times what the layers in front let through: the shader's addLayer)
    let mut layers: Vec<(f64, f64)> = if opt.a3 > 0.0 {
        pick_layers(vol, dims, &r, opt, ts.is_some())
    } else {
        Vec::new()
    };
    let projection = opt.kind != "surface" && opt.kind != "glass";
    if let Some(t) = ts {
        // a projection has no depth: the slice lies over it
        let at = if projection { f64::NEG_INFINITY } else { t };
        // at the same depth the slice is in front (the shader adds it first)
        let k = layers
            .iter()
            .position(|l| l.0 >= at - 1e-5)
            .unwrap_or(layers.len());
        layers.insert(k, (t, sl.map_or(0.0, |s| s.alpha.min(1.0))));
    }
    let (mut covered, mut best, mut best_w) = (0.0f64, None, 0.0f64);
    for (t, a) in layers {
        let w = (1.0 - covered) * a.clamp(0.0, 1.0);
        if w > best_w + 1e-12 {
            best_w = w;
            best = Some(t);
        }
        covered += w;
        if covered > 0.999 {
            break;
        }
    }
    best.map(p)
}

// The 3D layer's layers along the clipped ray (the shader's march): (ray parameter, opacity as drawn). A surface: its
// hit; see-through: every boundary crossed; a projection: where it is brightest, at the strength it is drawn.
fn pick_layers(
    vol: &[u8],
    dims: Dims,
    r: &Clip,
    opt: &PickOpt,
    meets_slice: bool,
) -> Vec<(f64, f64)> {
    let a3 = opt.a3.clamp(0.0, 1.0);
    let (o, d) = (r.o, r.d);
    let p = |t: f64| [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]];
    let at = |q: V3| {
        let ix = |v: f64, n: usize| ((v * n as f64).floor().max(0.0) as usize).min(n - 1);
        vol.get((ix(q[2], dims.nz) * dims.ny + ix(q[1], dims.ny)) * dims.nx + ix(q[0], dims.nx))
            .copied()
            .unwrap_or(0) as f64
    };
    match opt.kind.as_str() {
        "glass" => {
            if opt.step.is_nan() || opt.step <= 0.0 {
                return Vec::new();
            }
            let lvs = [Some(opt.level * 255.0), opt.level2.map(|l| l * 255.0)];
            let alpha = |k: usize| {
                opt.alphas
                    .as_ref()
                    .and_then(|v| v.get(k))
                    .copied()
                    .unwrap_or(1.0)
            };
            let vx = opt.step / 0.7;
            let mut out = Vec::new();
            let mut covered = 0.0;
            let mut prev = at(p(r.t0));
            let mut t = r.t0 + opt.step;
            while t <= r.t1 && covered < 0.97 {
                let v = at(p(t));
                for (k, lv) in lvs.iter().enumerate() {
                    let Some(lv) = *lv else { continue };
                    if (prev < lv) == (v < lv) {
                        continue;
                    }
                    // where the scanned range ends (no data next to the crossing) the shader draws no layer
                    let m = t - opt.step * 0.5;
                    if [m - vx, m, m + vx]
                        .iter()
                        .any(|&u| touches_no_data(vol, dims, p(u)))
                    {
                        continue;
                    }
                    let a = (alpha(k) * a3).clamp(0.0, 1.0);
                    covered += (1.0 - covered) * a;
                    out.push((t, a));
                }
                prev = v;
                t += opt.step;
            }
            out
        }
        "surface" => pick_t(vol, dims, r, opt, meets_slice)
            .map(|t| vec![(t, a3)])
            .unwrap_or_default(),
        _ => {
            let Some(t) = pick_t(vol, dims, r, opt, meets_slice) else {
                return Vec::new();
            };
            // the strength the shader draws the projection at (without its numbers: the 3D's own opacity)
            let g = match opt.win {
                None => 1.0,
                Some([lo, hi]) => {
                    let span = (hi - lo).max(1e-4);
                    if opt.kind == "mip" {
                        ((at(p(t)) / 255.0 - lo) / span).clamp(0.0, 1.0) * (0.4 + 1.2 * opt.level)
                    } else {
                        let mut sum = 0.0;
                        let mut u = r.t0;
                        while u <= r.t1 {
                            sum += (at(p(u)) / 255.0 - opt.air).max(0.0);
                            u += opt.step;
                        }
                        let mu = sum * opt.hu_span / 1000.0 * opt.step * opt.mm_per_unit * 0.02;
                        1.0 - (-mu * 2f64.powf((opt.level - 0.5) * 6.0) * 0.12).exp()
                    }
                }
            };
            vec![(t, g.clamp(0.0, 1.0) * a3)]
        }
    }
}

// where along the clipped ray the 3D layer shows something (the shader's march), as a ray parameter
fn pick_t(vol: &[u8], dims: Dims, r: &Clip, opt: &PickOpt, meets_slice: bool) -> Option<f64> {
    let (o, d) = (r.o, r.d);
    let p = |t: f64| [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]];
    let at = |q: V3| {
        let ix = |v: f64, n: usize| ((v * n as f64).floor().max(0.0) as usize).min(n - 1);
        vol.get((ix(q[2], dims.nz) * dims.ny + ix(q[1], dims.ny)) * dims.nx + ix(q[0], dims.nx))
            .copied()
            .unwrap_or(0) as f64
    };
    // the cut face shows the volume's own values (the shader's rule). Where the ray meets the slice image, that image
    // is the face and the march goes on to the surface behind it - unless the look's own tissue is cut there: the march
    // would stop at once and light the inside of the cut as if it were skin, so the face shows its values then too
    let face = opt.face_level.unwrap_or(f64::NAN);
    let v0 = at(p(r.t0 + opt.step * 0.5));
    if r.via_face
        && v0 >= face * 255.0
        && (!meets_slice || opt.kind != "surface" || v0 >= opt.level * 255.0)
    {
        return Some(r.t0);
    }
    if opt.step.is_nan() || opt.step <= 0.0 {
        return None;
    }
    // the swimming eye inside the scan passes through the tissue it is in: a surface counts once the ray has left it
    let eye_in = opt.persp > 0.0 && r.t0 <= 0.0;
    match opt.kind.as_str() {
        "surface" => {
            let lv = opt.level * 255.0;
            let mut outside = !eye_in || at(p(r.t0)) < lv;
            let mut t = r.t0;
            while t <= r.t1 {
                if at(p(t)) >= lv {
                    if outside {
                        return Some(t);
                    }
                } else {
                    outside = true;
                }
                t += opt.step;
            }
            None
        }
        "glass" => {
            // the first boundary the ray crosses, either way: the nearest layer drawn; none next to "no data"
            // (the scanned range ends there: the shader draws no layer)
            let lvs = [Some(opt.level * 255.0), opt.level2.map(|l| l * 255.0)];
            let vx = opt.step / 0.7;
            let mut prev = at(p(r.t0));
            let mut t = r.t0 + opt.step;
            while t <= r.t1 {
                let v = at(p(t));
                if lvs.iter().flatten().any(|&lv| (prev < lv) != (v < lv)) {
                    let m = t - opt.step * 0.5;
                    if ![m - vx, m, m + vx]
                        .iter()
                        .any(|&u| touches_no_data(vol, dims, p(u)))
                    {
                        return Some(t);
                    }
                }
                prev = v;
                t += opt.step;
            }
            None
        }
        _ => {
            let (mut best, mut best_t) = (-1.0, -1.0);
            let mut t = r.t0;
            while t <= r.t1 {
                let v = at(p(t));
                if v > best {
                    best = v;
                    best_t = t;
                }
                t += opt.step;
            }
            if best > 0.0 {
                Some(best_t)
            } else {
                None
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Pick {
    pub s: usize,
    pub i: usize,
}
/// A patient point -> the slice to show: the current stack's nearest slice when the point lies within it,
/// else the first other stack of the same scan and modality that holds it, else the current one clamped.
/// `chosen`: the build's chosen slices per stack (choose_slices), when known: then a point is inside a stack read
/// slice by slice exactly where the build gave its chosen slices ground (their sides), give or take `tol` mm.
/// `cur_i`: the image the slice view shows. A series with several images at one position (diffusion b0 / b1000, dual
/// echo) answers the image of the same rank at the picked position: the kind of image being read stays.
pub fn slice_pick(
    stacks: &[Option<Stack>],
    current: usize,
    p: V3,
    chosen: Option<&[Option<Chosen>]>,
    tol: f64,
    cur_i: Option<usize>,
) -> Option<Pick> {
    let pick = slice_pick_used(stacks, current, p, chosen, tol)?;
    let (Some(st), Some(ci)) = (stacks.get(current).and_then(|s| s.as_ref()), cur_i) else {
        return Some(pick);
    };
    let ck = image_kinds(st);
    let (Some(kc), Some(ts)) = (
        ck.get(ci).copied().flatten(),
        stacks.get(pick.s).and_then(|s| s.as_ref()),
    ) else {
        return Some(pick);
    };
    let Some(tpos) = &ts.pos else {
        return Some(pick);
    };
    let zt = |i: usize| tpos.get(i).copied().flatten().map(|q| dot(q, ts.nrm));
    let Some(zp) = zt(pick.i) else {
        return Some(pick);
    };
    // the image of the kind being read (diffusion b0 / b1000, an echo) at the picked position, or, where that kind
    // lacks the position (a missing file), at the next one - not the other kind there
    let tk = if pick.s == current {
        ck
    } else {
        image_kinds(ts)
    };
    let of_kind = |j: usize| tk.get(j).copied().flatten() == Some(kc);
    // one kind (most series): the pick stands (it follows the build's own ground)
    if (0..ts.n).all(|j| tk.get(j).copied().flatten().is_none_or(|k| k == kc)) {
        return Some(pick);
    }
    // the image of that kind nearest the point under the finger (the picked position's on a tie); where that kind lacks
    // the position (a lost file; the build left it a gap) the next one, not one more than a slice and a half beyond it
    let zq = dot(p, ts.nrm);
    let near = (0..ts.n)
        .filter(|&j| of_kind(j))
        .filter_map(|j| zt(j).map(|v| (j, (v - zq).abs(), (v - zp).abs())))
        .min_by(|a, b| {
            let key = |e: &(usize, f64, f64)| ((e.1 * 1e3).round(), e.2);
            key(a)
                .partial_cmp(&key(b))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|(j, d, _)| (j, d));
    if let Some((j, d)) = near {
        if d <= (zp - zq).abs() + ts.gap.max(0.01) * 1.5 + 0.01 {
            return Some(Pick { s: pick.s, i: j });
        }
    }
    // no image of that kind near: the same place among the images at the position
    let zc = st
        .pos
        .as_ref()
        .and_then(|p| p.get(ci).copied().flatten())
        .map(|q| dot(q, st.nrm));
    let Some(zc) = zc else {
        return Some(pick);
    };
    let zs = |i: usize| {
        st.pos
            .as_ref()
            .and_then(|p| p.get(i).copied().flatten())
            .map(|q| dot(q, st.nrm))
    };
    let rank = (0..ci)
        .filter(|&j| zs(j).is_some_and(|v| (v - zc).abs() < 0.01))
        .count();
    let same: Vec<usize> = (0..ts.n)
        .filter(|&j| zt(j).is_some_and(|v| (v - zp).abs() < 0.01))
        .collect();
    Some(Pick {
        s: pick.s,
        i: same.get(rank).copied().unwrap_or(pick.i),
    })
}

// The kind of each image of a stack read slice by slice (diffusion b0 / b1000, echoes): (kind stored after kind, place
// at its position). A series has as many kinds as most of its positions have images; with one, every image is one
// kind. Stored kind after kind, a kind ends in file order where one of its positions comes again (a lost file does not
// move that, nor does acquisition order). Stored interleaved, it is the place in a run of one position - which a lost
// file shifts, so where the instance numbers run on with few holes each image's slot gives the place. None for an
// image without a position.
fn image_kinds(st: &Stack) -> Vec<Option<(usize, usize)>> {
    let zs: Vec<Option<f64>> = (0..st.n)
        .map(|i| {
            st.pos
                .as_ref()
                .and_then(|p| p.get(i).copied().flatten())
                .map(|q| dot(q, st.nrm))
        })
        .collect();
    kinds_from(&zs, st.inst.as_deref())
}

fn kinds_from(zs: &[Option<f64>], inst: Option<&[Option<f64>]>) -> Vec<Option<(usize, usize)>> {
    let one = || zs.iter().map(|z| z.map(|_| (0, 0))).collect();
    // images per position: the most common count is the number of kinds
    let mut per: Vec<(f64, i64)> = Vec::new();
    for z in zs.iter().flatten() {
        match per.iter_mut().find(|e| (e.0 - z).abs() < 0.01) {
            Some(e) => e.1 += 1,
            None => per.push((*z, 1)),
        }
    }
    let kinds = mode(per.iter().map(|e| e.1)).unwrap_or(1);
    if kinds <= 1 {
        return one();
    }
    // in file order: a kind ends where one of its positions comes again (a lost file never does that, nor does a kind
    // stored in acquisition order, odd slices then even); runs of one position, for the interleaved layout
    let mut out = Vec::with_capacity(zs.len());
    let mut runs = Vec::<(usize, usize)>::new(); // (first image, length)
    let mut in_kind: Vec<f64> = Vec::new();
    let (mut kind, mut run, mut last) = (0usize, 0usize, None::<f64>);
    // the run of positions moving one way that the image is in (a kind's pass starts with a jump back): where the next
    // kind's first file is the very position the kind before it lost, the repeat comes one image late, and the kind
    // starts back at that run's start
    let (mut kind_start, mut mono_start, mut mono_dir) = (0usize, 0usize, 0.0f64);
    // the move back is for orders that run one way (or odd then even): in an order that turns at every step (centre
    // out) the last image of a kind can sit in the next kind's first run, so the first kind's turns gate it
    let mut turns0 = 0usize;
    for (i, v) in zs.iter().enumerate() {
        let Some(v) = *v else {
            out.push(None);
            continue;
        };
        match last {
            Some(l) if (v - l).abs() < 0.01 => run += 1,
            _ => {
                run = 0;
                runs.push((i, 0));
            }
        }
        if let Some(r) = runs.last_mut() {
            r.1 += 1;
        }
        if run == 0 {
            match last {
                Some(l) => {
                    let d = (v - l).signum();
                    if mono_dir == 0.0 {
                        mono_dir = d;
                    } else if d != mono_dir {
                        mono_start = i;
                        mono_dir = 0.0;
                        if kind == 0 {
                            turns0 += 1;
                        }
                    }
                }
                None => mono_start = i,
            }
            if in_kind.iter().any(|q| (q - v).abs() < 0.01) {
                kind += 1;
                in_kind.clear();
                let from = if mono_start > kind_start && turns0 <= 2 {
                    mono_start
                } else {
                    i
                };
                for k in from..i {
                    if let Some((_, r)) = out[k] {
                        out[k] = Some((kind, r));
                        if r == 0 {
                            in_kind.extend(zs[k]);
                        }
                    }
                }
                kind_start = from;
            }
            in_kind.push(v);
        }
        last = Some(v);
        out.push(Some((kind, run)));
    }
    // kind after kind (runs of one image): by the instance numbers where they fit, else by the positions
    if mode(runs.iter().map(|r| r.1 as i64)).unwrap_or(1) <= 1 {
        let by_pos: Vec<_> = out.into_iter().map(|k| k.map(|(k, _)| (k, 0))).collect();
        return kinds_by_number(zs, inst, kinds as usize, per.len(), &by_pos).unwrap_or(by_pos);
    }
    // interleaved: the place in the run, from the slots where they can be had
    let Some(slot) = slots(zs, inst) else {
        return out.into_iter().map(|k| k.map(|(_, r)| (0, r))).collect();
    };
    let o = mode(
        runs.iter()
            .filter(|r| r.1 as i64 == kinds)
            .map(|r| slot[r.0].rem_euclid(kinds)),
    )
    .unwrap_or_else(|| runs.first().map_or(0, |r| slot[r.0].rem_euclid(kinds)));
    (0..zs.len())
        .map(|i| out[i].map(|_| (0, (slot[i] - o).rem_euclid(kinds) as usize)))
        .collect()
}

// (kind, place at its position) per image in file order; None for an image without a position
type Kinds = Vec<Option<(usize, usize)>>;

// Kind after kind, from the instance numbers: kind = (number - first) / positions, slot = the rest. A lost file
// leaves the others' numbers where they were, so this holds where the positions alone cannot tell (the first file of a
// kind lost) - but which number was the first is itself unknown when the first file is the lost one. So every first
// number the lost files allow is tried, and the one kept is where the kinds agree slot by slot on the position (each
// kind is stored in the same order), then, on a tie, whose kinds turn least where the order runs one
// way, else numbering from 1, then what agrees most with the positions' own reading.
// no kind two images at one position.
fn kinds_by_number(
    zs: &[Option<f64>],
    inst: Option<&[Option<f64>]>,
    kinds: usize,
    p: usize,
    by_pos: &[Option<(usize, usize)>],
) -> Option<Vec<Option<(usize, usize)>>> {
    let inst = inst?;
    let num: Vec<Option<i64>> = (0..zs.len())
        .map(|i| {
            zs[i]?;
            inst.get(i)
                .copied()
                .flatten()
                .filter(|x| x.is_finite() && x.fract() == 0.0 && x.abs() < 1e9)
                .map(|x| x as i64)
        })
        .collect();
    let have: Vec<i64> = num.iter().flatten().copied().collect();
    let n = have.len() as i64;
    if p == 0
        || kinds < 2
        || n != zs.iter().flatten().count() as i64
        || have.windows(2).any(|w| w[1] <= w[0])
    {
        return None;
    }
    let (lo, hi) = (*have.first()?, *have.last()?);
    let total = (kinds * p) as i64;
    let missing = total - n;
    if missing < 0 || missing > (n / 10).max(1) {
        return None;
    }
    struct Cand {
        agree: usize,
        turns: i64,
        base: i64,
        same: usize,
        out: Kinds,
    }
    let mut cands: Vec<Cand> = Vec::new();
    for base in (lo - missing)..=lo {
        if hi - base + 1 > total {
            continue;
        }
        // kind and slot of each image; None when a kind would hold two images at one position
        let mut at: Vec<Vec<(i64, f64)>> = vec![Vec::new(); kinds];
        let mut out = Vec::with_capacity(zs.len());
        let mut ok = true;
        for i in 0..zs.len() {
            let (Some(z), Some(x)) = (zs[i], num[i]) else {
                out.push(None);
                continue;
            };
            let (k, slot) = (((x - base) / p as i64) as usize, (x - base) % p as i64);
            if k >= kinds || at[k].iter().any(|q| (q.1 - z).abs() < 0.01) {
                ok = false;
                break;
            }
            at[k].push((slot, z));
            out.push(Some((k, 0)));
        }
        if !ok {
            continue;
        }
        let agree = (0..kinds)
            .flat_map(|a| ((a + 1)..kinds).map(move |b| (a, b)))
            .map(|(a, b)| {
                at[a]
                    .iter()
                    .filter(|x| at[b].iter().any(|y| y.0 == x.0 && (y.1 - x.1).abs() < 0.01))
                    .count()
            })
            .sum::<usize>();
        let turns: i64 = at
            .iter()
            .map(|k| {
                let d: Vec<f64> = k.windows(2).map(|w| (w[1].1 - w[0].1).signum()).collect();
                d.windows(2).filter(|w| w[0] != w[1]).count() as i64
            })
            .sum();
        let same = out
            .iter()
            .zip(by_pos)
            .filter(|(a, b)| a.is_some() && a == b)
            .count();
        cands.push(Cand {
            agree,
            turns,
            base,
            same,
            out,
        });
    }
    // a lost file at an end leaves two first numbers that agree alike (the empty slot moves from the last kind to the
    // first): the turns tell them apart only in orders that run one way (or odd then even); in an order that turns at
    // every step (centre out) one turn more or less is noise, and numbering from 1 is the common habit
    let top = cands.iter().map(|c| c.agree).max()?;
    cands.retain(|c| c.agree == top);
    let least = cands.iter().map(|c| c.turns).min()?;
    let one_way = least <= 2 * kinds as i64;
    cands
        .into_iter()
        .max_by_key(|c| {
            (
                if one_way { -c.turns } else { 0 },
                c.base == 1,
                c.same,
                -c.base,
            )
        })
        .map(|c| c.out)
}

// the most common value (a tie: the larger, so one lost file does not pick the shorter count)
fn mode(xs: impl Iterator<Item = i64>) -> Option<i64> {
    let mut c: Vec<(i64, usize)> = Vec::new();
    for x in xs {
        match c.iter_mut().find(|e| e.0 == x) {
            Some(e) => e.1 += 1,
            None => c.push((x, 1)),
        }
    }
    c.into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then(a.0.cmp(&b.0)))
        .map(|e| e.0)
}

// each positioned image's slot in the series, from its instance number: only when they rise in file order with at most
// a few holes (a lost file or two), else None (numbering by twos, restarts: the file order is the better guess)
fn slots(zs: &[Option<f64>], inst: Option<&[Option<f64>]>) -> Option<Vec<i64>> {
    let inst = inst?;
    let mut v = vec![0i64; zs.len()];
    let (mut prev, mut first, mut count) = (None::<i64>, None::<i64>, 0i64);
    for i in 0..zs.len() {
        if zs[i].is_none() {
            continue;
        }
        let x = inst
            .get(i)
            .copied()
            .flatten()
            .filter(|x| x.is_finite() && x.fract() == 0.0 && x.abs() < 1e9)? as i64;
        if prev.is_some_and(|p| x <= p) {
            return None;
        }
        prev = Some(x);
        let f = *first.get_or_insert(x);
        v[i] = x - f;
        count += 1;
    }
    let span = prev? - first? + 1;
    (span - count <= (count / 10).max(1)).then_some(v)
}

// the pick among the images each stack uses (the first at each position)
fn slice_pick_used(
    stacks: &[Option<Stack>],
    current: usize,
    p: V3,
    chosen: Option<&[Option<Chosen>]>,
    tol: f64,
) -> Option<Pick> {
    // along the slice normal, not the step: a gantry-tilted stack steps sideways too. (k inside the stack, or out of
    // range; the nearest slice for the fallback)
    let k_of = |si: usize, st: &Stack| -> (f64, f64) {
        match (&st.pos, &st.used) {
            (Some(pos), Some(used)) => {
                let zp = dot(p, st.nrm);
                // the build's own ground: the chosen slice nearest the point, its side toward the point
                let built = chosen
                    .and_then(|c| c.get(si))
                    .and_then(|c| c.as_ref())
                    .and_then(|c| {
                        let sides = c.sides.as_ref()?;
                        let (mut j, mut bd) = (None, f64::INFINITY);
                        for (k, &i) in c.list.iter().enumerate() {
                            let z = pos.get(i).copied().flatten().map(|q| dot(q, st.nrm))?;
                            if (zp - z).abs() < bd {
                                bd = (zp - z).abs();
                                j = Some((k, z));
                            }
                        }
                        let (k, z) = j?;
                        let side = sides.get(k)?;
                        Some(bd <= (if zp < z { side[0] } else { side[1] }) + tol.max(0.0))
                    });
                let mut idx: Vec<(f64, usize)> = (0..st.n)
                    .filter(|&i| used[i] != 0)
                    .map(|i| (dot(pos[i].unwrap(), st.nrm), i))
                    .collect();
                if idx.is_empty() {
                    return (-1.0, 0.0);
                }
                idx.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
                let mut gaps: Vec<f64> = idx.windows(2).map(|w| w[1].0 - w[0].0).collect();
                let usual = if gaps.is_empty() {
                    st.gap
                } else {
                    gaps.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
                    gaps[gaps.len() >> 1]
                };
                // the nearest used slice (the lowest index on a tie, as before)
                let (mut k, mut bd) = (0usize, f64::INFINITY);
                for (j, &(z, i)) in idx.iter().enumerate() {
                    let dd = (zp - z).abs();
                    if dd < bd || (dd == bd && i < idx[k].1) {
                        bd = dd;
                        k = j;
                    }
                }
                let best = idx[k].1 as f64;
                // what the build gave that slice on the point's side: half the way to its neighbour, the usual half
                // beside a hole (choose_slices' sides); a little more, for the voxel the tap lands in
                let nb = if zp >= idx[k].0 {
                    idx.get(k + 1)
                } else {
                    k.checked_sub(1).map(|j| &idx[j])
                };
                let g = nb.map_or(usual, |n| (n.0 - idx[k].0).abs());
                let cover = (if g > 1.5 * usual { usual } else { g }) / 2.0;
                if built.unwrap_or(bd <= 1.5 * cover + 1e-9) {
                    (best, best)
                } else {
                    (-1.0, best)
                }
            }
            _ => {
                let k = dot(sub(p, st.first), st.nrm) / dot(st.step, st.nrm);
                (k, k)
            }
        }
    };
    let inside = |si: usize, st: &Stack| -> Option<usize> {
        let k = k_of(si, st).0;
        if !(k >= -0.5 && k <= st.n as f64 - 0.5) {
            return None;
        }
        let i = js_round(k) as usize;
        let q = sub(p, slice_pos(st, i));
        let (c, r) = (dot(q, st.x) / st.dc, dot(q, st.y) / st.dr);
        if c >= -0.5 && c <= st.cols as f64 - 0.5 && r >= -0.5 && r <= st.rows as f64 - 0.5 {
            Some(i)
        } else {
            None
        }
    };
    let cur = stacks.get(current).and_then(|s| s.as_ref());
    if let Some(c) = cur {
        if let Some(i) = inside(current, c) {
            return Some(Pick { s: current, i });
        }
    }
    let same_scan = |st: &Stack| match cur {
        None => true,
        Some(c) => {
            st.modality == c.modality
                && match (&c.frame_uid, &st.frame_uid) {
                    (Some(a), Some(b)) => a == b,
                    _ => true,
                }
        }
    };
    for (s, st) in stacks.iter().enumerate() {
        let st = match st {
            Some(x) if s != current && same_scan(x) => x,
            _ => continue, // another scan (frame of reference) or modality never takes a tap
        };
        if let Some(i) = inside(s, st) {
            return Some(Pick { s, i });
        }
    }
    let c = cur?;
    let k = k_of(current, c).1;
    Some(Pick {
        s: current,
        i: js_round(k).max(0.0).min(c.n as f64 - 1.0) as usize,
    })
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct AxisLabel {
    pub t: String,
    pub x: f64,
    pub y: f64,
    pub show: bool,
    pub front: bool,
}
/// The orientation letters around the 3D view (H / F for head / feet, as the slice view's edge letters):
/// where each patient direction points on screen, hidden when it points mostly out of the screen.
pub fn axis_labels(view: View) -> Vec<AxisLabel> {
    let r = view_rotation(view.yaw, view.pitch);
    let dirs: [(&str, V3); 6] = [
        ("L", [1.0, 0.0, 0.0]),
        ("R", [-1.0, 0.0, 0.0]),
        ("P", [0.0, 1.0, 0.0]),
        ("A", [0.0, -1.0, 0.0]),
        ("H", [0.0, 0.0, 1.0]),
        ("F", [0.0, 0.0, -1.0]),
    ];
    dirs.iter()
        .map(|(t, v)| {
            let (x, y, z) = (dot(r[0], *v), dot(r[1], *v), dot(r[2], *v));
            let l = js_hypot(&[x, y]);
            AxisLabel {
                t: (*t).into(),
                x: if l > 1e-6 { x / l } else { 0.0 },
                y: if l > 1e-6 { y / l } else { 0.0 },
                show: l > 0.35,
                front: z > 0.0,
            }
        })
        .collect()
}

// ---- the camera: it turns around a point ahead of it (the whole scan, at first) and swims in, through anything; a
// turn is the orbit of view_rotation (the scene follows the finger), the eye looks along -R[2] ----

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Cam {
    /// the point it turns around, patient mm
    pub target: V3,
    /// the eye's distance from it, mm
    pub dist: f64,
    pub yaw: f64,
    pub pitch: f64,
    /// the eye, patient mm (worked out from the four above; never read back)
    pub pos: V3,
}
/// tan(half the field of view) (about 55 degrees across)
pub const SWIM_PERSP: f64 = 0.52;
/// the nearest the eye comes to the point it turns around, in the scan's radius: swimming on moves that point ahead
pub const CAM_NEAR: f64 = 0.3;
/// the farthest the eye goes from that point, and that point from the scan's centre, in the scan's radius
pub const CAM_FAR: f64 = 3.0;
pub const CAM_TARGET_REACH: f64 = 1.5;
/// the camera turns up to straight down from above and straight up from below (the fly-through starts looking down)
pub const CAM_PITCH_MAX: f64 = std::f64::consts::FRAC_PI_2;
/// the fly-through starts this far (in the scan's radius) above the top of the scan
pub const FLY_ABOVE: f64 = 0.15;

fn cam_at(target: V3, dist: f64, yaw: f64, pitch: f64) -> Cam {
    let r = view_rotation(yaw, pitch);
    Cam {
        target,
        dist,
        yaw,
        pitch,
        pos: add(target, scale(r[2], dist)),
    }
}
/// The first view: the whole scan in sight, from the given direction.
pub fn cam_default(grid: &Grid, view: View) -> Cam {
    let dist = grid.radius * 1.02 * (1.0 + SWIM_PERSP * SWIM_PERSP).sqrt() / SWIM_PERSP;
    cam_at(grid.center, dist, view.yaw, clamp_pitch(view.pitch))
}
/// view -> texture: the eye at the view's origin, one view unit = the scan's radius
pub fn cam_matrix(grid: &Grid, cam: Cam) -> Result<M4, Singular> {
    let c = cam_at(cam.target, cam.dist, cam.yaw, cam.pitch);
    let r = view_rotation(c.yaw, c.pitch);
    let k = grid.radius;
    Ok(mul4(
        &inv_affine(&grid.m)?,
        &affine(scale(r[0], k), scale(r[1], k), scale(r[2], k), c.pos),
    ))
}
/// Move along the eye's own axes, in the scan's radius: right / up move the eye and the point it turns around
/// together; forward swims the eye in (past that point when it is near: the point moves ahead with it).
pub fn cam_move(grid: &Grid, cam: Cam, right: f64, up: f64, fwd: f64) -> Cam {
    let r = view_rotation(cam.yaw, cam.pitch);
    let k = grid.radius;
    let mut t = add(add(cam.target, scale(r[0], right * k)), scale(r[1], up * k));
    let mut d = cam.dist - fwd * k;
    if d < CAM_NEAR * k {
        t = add(t, scale(r[2], d - CAM_NEAR * k)); // -R[2] is forward
        d = CAM_NEAR * k;
    }
    d = d.min(CAM_FAR * k);
    // the point it turns around stays within CAM_TARGET_REACH of the centre: a move past it stops on the way (along
    // the move, never sideways: swimming on at the limit must not slide the view)
    let reach = CAM_TARGET_REACH * k;
    let (a0, b) = (sub(cam.target, grid.center), sub(t, cam.target));
    if len(sub(t, grid.center)) > reach {
        let (bb, ab, aa) = (dot(b, b), dot(a0, b), dot(a0, a0));
        let disc = ab * ab - bb * (aa - reach * reach);
        t = if aa <= reach * reach && bb > 0.0 && disc >= 0.0 {
            let s = ((-ab + disc.sqrt()) / bb).clamp(0.0, 1.0);
            add(cam.target, scale(b, s))
        } else {
            // already outside (an old view): straight back toward the centre
            add(grid.center, scale(a0, reach / len(a0).max(1e-12)))
        };
    }
    if !t.iter().all(|v| v.is_finite()) || !d.is_finite() {
        return cam_at(cam.target, cam.dist, cam.yaw, cam.pitch);
    }
    cam_at(t, d, cam.yaw, cam.pitch)
}
/// Turn the view around the point ahead (a drag: the scene follows the finger).
pub fn cam_turn(cam: Cam, dyaw: f64, dpitch: f64) -> Cam {
    cam_at(
        cam.target,
        cam.dist,
        // past straight up / down the picture is upside down: the scene still follows the finger
        cam.yaw + if cam.pitch.cos() < 0.0 { -dyaw } else { dyaw },
        turn_pitch(cam.pitch, dpitch),
    )
}
// a drag stops at straight up / down; a pose past it (cam_face on a tilted slice: the picture upside down from the
// head's top) is kept and turns on from there, and stops again once back within
fn turn_pitch(p: f64, d: f64) -> f64 {
    if p.abs() <= CAM_PITCH_MAX {
        return (p + d).clamp(-CAM_PITCH_MAX, CAM_PITCH_MAX);
    }
    wrap_pi(p + d)
}
fn wrap_pi(a: f64) -> f64 {
    let t = std::f64::consts::TAU;
    let r = (a + std::f64::consts::PI).rem_euclid(t) - std::f64::consts::PI;
    if r <= -std::f64::consts::PI {
        r + t
    } else {
        r
    }
}
// the scan box's span along each patient axis (LPS), patient mm: [lo, hi] for x, y, z
fn box_span(grid: &Grid) -> [[f64; 2]; 3] {
    let mut sp = [[f64::INFINITY, f64::NEG_INFINITY]; 3];
    for c in 0..8 {
        let t = [(c & 1) as f64, ((c >> 1) & 1) as f64, ((c >> 2) & 1) as f64];
        let p = apply4(&grid.m, t, 1.0);
        for k in 0..3 {
            sp[k][0] = sp[k][0].min(p[k]);
            sp[k][1] = sp[k][1].max(p[k]);
        }
    }
    sp
}
/// Can a flight come down over this point and reach it: inside the scan box (cam_top keeps the eye over its span).
pub fn fly_reaches(grid: &Grid, p: V3) -> bool {
    // in the box itself (its own axes: a tilted series' box is smaller than its span along the patient's axes)
    p.iter().all(|v| v.is_finite())
        && match inv_affine(&grid.m) {
            Ok(mi) => apply4(&mi, p, 1.0).iter().all(|v| (0.0..=1.0).contains(v)),
            Err(_) => false,
        }
}
/// The fly-through's start: the eye just above the top of the scan looking straight down, the face toward the top of
/// the picture and the patient's left on the left (as seen from above); over the point the eye looks at now (aim
/// first, then fly), kept over the scan, else over its middle.
pub fn cam_top(grid: &Grid, aim: Option<Cam>) -> Cam {
    let sp = box_span(grid);
    let k = grid.radius;
    let over = |v: f64, i: usize| v.clamp(sp[i][0], sp[i][1]);
    let at = aim
        .map(|c| c.target)
        .filter(|t| t.iter().all(|v| v.is_finite()))
        .unwrap_or(grid.center);
    let eye = [over(at[0], 0), over(at[1], 1), sp[2][1] + FLY_ABOVE * k];
    cam_at(
        sub(eye, [0.0, 0.0, CAM_NEAR * k]),
        CAM_NEAR * k,
        std::f64::consts::PI,
        CAM_PITCH_MAX,
    )
}
/// Where a point of a slice's image lies in the patient: (col, row) in pixels from the image's top left corner (pixel
/// centres at .5), on the slice whose first pixel's centre is at ipp.
pub fn slice_point(ipp: V3, x: V3, y: V3, dc: f64, dr: f64, col: f64, row: f64) -> V3 {
    add(
        ipp,
        add(scale(x, (col - 0.5) * dc), scale(y, (row - 0.5) * dr)),
    )
}
/// The eye turned to face a slice (normal `nrm`), looking at `p` on it from the side it is on now and no further back
/// than it is; the picture's up is the slice image's up (`up`, the direction of a row upward) when the eye looks
/// along the head's axis, else the head's top.
pub fn cam_face(grid: &Grid, cam: &Cam, p: V3, nrm: V3, up: V3) -> Option<Cam> {
    let l = len(nrm);
    if !(l > 1e-9) || !p.iter().chain(nrm.iter()).all(|v| v.is_finite()) {
        return None;
    }
    let mut w = scale(nrm, 1.0 / l);
    if dot(w, sub(cam.pos, p)) < 0.0 {
        w = scale(w, -1.0);
    }
    let pi = std::f64::consts::PI;
    // straight along the head's axis: the picture's up, sin(pitch) (sin yaw, cos yaw, 0), is the image's up
    let axis = |k: f64| {
        let (ux, uy) = (up[0] * k, up[1] * k);
        let y = if ux.abs() + uy.abs() > 1e-9 {
            ux.atan2(uy)
        } else {
            pi
        };
        (y, k * CAM_PITCH_MAX)
    };
    let h = js_hypot(&[w[0], w[1]]);
    let k = if w[2] >= 0.0 { 1.0 } else { -1.0 };
    let (yaw, pitch) = if h > 1e-9 {
        // two poses look along w (the picture's left-right stays level): the one whose up is nearer the image's up,
        // past straight up / down where the slice is tilted that way
        let (y0, p0) = ((-w[0]).atan2(-w[1]), w[2].atan2(h));
        let alt = (wrap_pi(y0 + pi), wrap_pi(pi - p0));
        let fit = |(y, q): (f64, f64)| dot(view_rotation(y, q)[1], up) / len(up).max(1e-12);
        let best = if fit(alt) > fit((y0, p0)) {
            alt
        } else {
            (y0, p0)
        };
        // with no roll, a slice leaning sideways from the axial would come out turned: then looking along the
        // head's axis is nearer (off the normal by the lean only, the image's up on top)
        let lean = w[2].abs().clamp(-1.0, 1.0).acos();
        let turned = fit(best).clamp(-1.0, 1.0).acos();
        if w[2].abs() > 0.5 && turned > lean {
            axis(k)
        } else {
            best
        }
    } else {
        axis(k)
    };
    let d = cam_default(
        grid,
        View {
            yaw,
            pitch: 0.0,
            zoom: 1.0,
        },
    );
    let dist = d.dist.min(len(sub(cam.pos, p))).max(CAM_NEAR * grid.radius);
    Some(cam_at(p, dist, yaw, pitch))
}
/// The whole of a new volume in sight from the direction the eye looked before, turning around `target` (the point a
/// Detail here was aimed at) when it is a finite point, else around the volume's centre.
pub fn cam_aim(grid: &Grid, yaw: f64, pitch: f64, target: Option<V3>, eye: Option<V3>) -> Cam {
    let d = cam_default(
        grid,
        View {
            yaw: if yaw.is_finite() {
                yaw
            } else {
                DEFAULT_VIEW.yaw
            },
            pitch,
            zoom: 1.0,
        },
    );
    let t = target
        .filter(|t| t.iter().all(|v| v.is_finite()))
        .unwrap_or(grid.center);
    // the aimed point is the first thing on the eye's ray, so the way from the eye to it is clear: never further back
    // than the eye was (from inside the scan, backing off would put what the eye was in front of the point)
    let near = eye
        .filter(|e| e.iter().all(|v| v.is_finite()))
        .map(|e| len(sub(e, t)))
        .unwrap_or(f64::INFINITY);
    // a pose past straight up / down (cam_face) stays as it was
    let pitch = if pitch.is_finite() && pitch.abs() >= CAM_PITCH_MAX {
        wrap_pi(pitch)
    } else {
        d.pitch
    };
    cam_at(
        t,
        d.dist.min(near).max(CAM_NEAR * grid.radius),
        d.yaw,
        pitch,
    )
}
/// Has the eye passed below the bottom of the scan (the fly-through is over)?
pub fn cam_below(grid: &Grid, cam: Cam) -> bool {
    let lo = box_span(grid)[2][0];
    cam_at(cam.target, cam.dist, cam.yaw, cam.pitch).pos[2] < lo - FLY_ABOVE * grid.radius
}
/// Is any part of the scan's box in the picture (half: view_half)? A corner of it in view, or a ray of a fine raster
/// that meets it (the eye inside, or the box wider than the view).
pub fn cam_sees(grid: &Grid, cam: Cam, half: [f64; 2]) -> bool {
    let (Ok(a), n) = (cam_matrix(grid, cam), 8) else {
        return false;
    };
    let Ok(inv) = inv_affine(&a) else {
        return false;
    };
    let lim = [half[0] * SWIM_PERSP, half[1] * SWIM_PERSP];
    let corner = (0..8).any(|c| {
        let t = [(c & 1) as f64, ((c >> 1) & 1) as f64, ((c >> 2) & 1) as f64];
        let v = apply4(&inv, t, 1.0);
        v[2] < 0.0 && v[0].abs() <= -v[2] * lim[0] && v[1].abs() <= -v[2] * lim[1]
    });
    corner
        || (0..=2 * n).any(|i| {
            (0..=2 * n).any(|j| {
                let at = |k: i32, h: f64| (k - n) as f64 / n as f64 * h;
                let (x, y) = (at(i, half[0]), at(j, half[1]));
                clip_ray(&a, x, y, SWIM_PERSP, false, None).is_some()
            })
        })
}
/// Is the eye inside the scan's box?
pub fn cam_inside(grid: &Grid, cam: Cam) -> bool {
    let e = cam_at(cam.target, cam.dist, cam.yaw, cam.pitch).pos;
    match inv_affine(&grid.m) {
        Ok(mi) => apply4(&mi, e, 1.0).iter().all(|v| (0.0..=1.0).contains(v)),
        Err(_) => false,
    }
}

/// Where a texture point lies on a slice's image, for the shader: u = su . (p, 1), v = sv . (p, 1), [0, 1] across the
/// image's pixels (their outer edges). The slice: its position (the first pixel's centre), row and column
/// directions, pixel spacing (column, row) and size.
#[allow(clippy::too_many_arguments)]
pub fn slice_map(
    grid: &Grid,
    ipp: V3,
    x: V3,
    y: V3,
    dc: f64,
    dr: f64,
    cols: f64,
    rows: f64,
) -> [f64; 8] {
    let m = &grid.m;
    let (ex, ey, ez, t) = (
        [m[0], m[1], m[2]],
        [m[4], m[5], m[6]],
        [m[8], m[9], m[10]],
        [m[12], m[13], m[14]],
    );
    let (ku, kv) = (1.0 / (dc * cols), 1.0 / (dr * rows));
    let o = sub(t, ipp);
    [
        dot(ex, x) * ku,
        dot(ey, x) * ku,
        dot(ez, x) * ku,
        dot(o, x) * ku + 0.5 / cols,
        dot(ex, y) * kv,
        dot(ey, y) * kv,
        dot(ez, y) * kv,
        dot(o, y) * kv + 0.5 / rows,
    ]
}

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(feature = "serde", derive(Serialize, Deserialize))]
pub struct Glass {
    pub look: Look,
    /// the boundary levels (0..1) drawn as see-through layers: skin, then bone on a CT
    pub levels: Vec<f64>,
    /// each layer's opacity at the middle of the slider
    pub alphas: Vec<f64>,
}
/// The see-through look: every boundary of the body drawn as a thin, half-clear layer, so the inside shows through
/// the outside and the eye can swim through all of it. level = the layers' opacity (the slider).
pub fn see_through(is_ct: bool, otsu_t: f64) -> Glass {
    let look = Look {
        key: "glass".into(),
        kind: "glass".into(),
        level: 0.5,
    };
    if is_ct {
        let r = Range {
            lo: CT_LO,
            hi: CT_HI,
        };
        return Glass {
            look,
            levels: vec![to_norm(-300.0, r), to_norm(300.0, r)],
            alphas: vec![0.16, 0.5],
        };
    }
    Glass {
        look,
        levels: vec![otsu_t.max(8.0) / 255.0],
        alphas: vec![0.32],
    }
}
/// a layer's opacity for the slider's value (0..1; 0.5 = as see_through gives it)
pub fn glass_alpha(alpha: f64, level: f64) -> f64 {
    (alpha * (2f64).powf((level - 0.5) * 5.0)).clamp(0.0, 0.95)
}

/// a tap, not a drag: short and still
pub fn is_tap(ms: f64, moved_px: f64) -> bool {
    ms < 450.0 && moved_px < 8.0
}
/// texture point -> patient mm
pub fn tex_to_patient(grid: &Grid, p: V3) -> V3 {
    apply4(&grid.m, p, 1.0)
}

#[cfg(test)]
mod tests;
