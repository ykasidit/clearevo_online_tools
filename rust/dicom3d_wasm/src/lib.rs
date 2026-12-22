//! The browser's door into the 3D engine (../dicom3d): JSON `{"f": name, "a": [args]}` in, JSON out, with
//! the argument shapes of public/dicom/vol-logic.js, which wraps this module. Glue only: every decision is
//! in dicom3d. Volumes live here (handles, at most `VOLS_MAX` alive) so a slice is placed without copying
//! the volume; a slice's pixels come through one byte buffer the page fills before the call.
//!
//! Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
//! version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
#![deny(unsafe_code)] // the only exception: the export names of `abi` (no unsafe block anywhere)

use dicom3d as d;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

/// volumes alive at once (the page keeps one; node tests make many and free them when collected)
pub const VOLS_MAX: usize = 1024;

#[derive(Default)]
pub struct State {
    pub input: Vec<u8>,
    pub output: Vec<u8>,
    pub px: Vec<u8>,
    pub vols: Vec<Option<d::Volume>>,
}

struct Fail(&'static str, String);
type R = Result<Value, Fail>;

fn type_err(m: impl Into<String>) -> Fail {
    Fail("TypeError", m.into())
}
fn range_err(m: impl Into<String>) -> Fail {
    Fail("RangeError", m.into())
}

fn arg<T: DeserializeOwned>(a: &[Value], i: usize) -> Result<T, Fail> {
    let v = a.get(i).cloned().unwrap_or(Value::Null);
    serde_json::from_value(v).map_err(|e| type_err(format!("argument {i}: {e}")))
}
fn to_json<T: serde::Serialize>(v: &T) -> R {
    serde_json::to_value(v).map_err(|e| type_err(e.to_string()))
}
fn v3(a: &[Value], i: usize) -> Result<d::V3, Fail> {
    let v: Option<Vec<Option<f64>>> = arg(a, i)?;
    d::finite3(&v).ok_or_else(|| type_err(format!("argument {i}: not a position")))
}

// a stack the engine can index without a panic (the page makes them; a test may hand any object)
fn stack_ok(st: &d::Stack) -> Result<(), Fail> {
    let n = st.n;
    if n == 0 || st.cols == 0 || st.rows == 0 {
        return Err(type_err("not a stack"));
    }
    match (&st.pos, &st.used) {
        (None, None) => Ok(()),
        (Some(p), Some(u)) if p.len() >= n && u.len() >= n => {
            if (0..n).any(|i| u[i] != 0 && p[i].is_none()) {
                Err(type_err("a used slice without its position"))
            } else {
                Ok(())
            }
        }
        _ => Err(type_err("positions and their use do not match")),
    }
}
fn stack(a: &[Value], i: usize) -> Result<d::Stack, Fail> {
    let st: d::Stack = arg(a, i)?;
    stack_ok(&st)?;
    Ok(st)
}
fn opt_stack(a: &[Value], i: usize) -> Result<Option<d::Stack>, Fail> {
    let st: Option<d::Stack> = arg(a, i)?;
    if let Some(s) = &st {
        stack_ok(s)?;
    }
    Ok(st)
}
fn stacks_opt(a: &[Value], i: usize) -> Result<Vec<Option<d::Stack>>, Fail> {
    let v: Vec<Option<d::Stack>> = arg(a, i)?;
    for s in v.iter().flatten() {
        stack_ok(s)?;
    }
    Ok(v)
}
fn dims_ok(dm: &d::Dims) -> Result<usize, Fail> {
    if dm.nx == 0 || dm.ny == 0 || dm.nz == 0 {
        return Err(range_err("a volume needs at least one voxel"));
    }
    dm.nx
        .checked_mul(dm.ny)
        .and_then(|v| v.checked_mul(dm.nz))
        .ok_or_else(|| range_err("volume too large"))
}
fn grid(a: &[Value], i: usize) -> Result<d::Grid, Fail> {
    let g: d::Grid = arg(a, i)?;
    dims_ok(&g.dims)?;
    Ok(g)
}

// the page's pixels: `n` values of type `t` at the start of the pixel buffer (little-endian, as wasm memory is)
fn pixels_f64(px: &[u8], t: &str, n: usize) -> Result<Vec<f64>, Fail> {
    macro_rules! read {
        ($ty:ty) => {{
            let w = std::mem::size_of::<$ty>();
            let need = n.checked_mul(w).ok_or_else(|| range_err("pixel count"))?;
            let b = px
                .get(..need)
                .ok_or_else(|| range_err("pixel buffer shorter than its count"))?;
            b.chunks_exact(w)
                .map(|c| <$ty>::from_le_bytes(c.try_into().unwrap()) as f64)
                .collect()
        }};
    }
    Ok(match t {
        "u8" => read!(u8),
        "i8" => read!(i8),
        "u16" => read!(u16),
        "i16" => read!(i16),
        "u32" => read!(u32),
        "i32" => read!(i32),
        "f32" => read!(f32),
        "f64" => read!(f64),
        _ => return Err(type_err(format!("pixel type {t}"))),
    })
}

fn vol_mut(s: &mut State, h: usize) -> Result<&mut d::Volume, Fail> {
    s.vols
        .get_mut(h)
        .and_then(|v| v.as_mut())
        .ok_or_else(|| range_err("no such volume"))
}

fn dispatch(s: &mut State, f: &str, a: &[Value]) -> R {
    match f {
        "consts" => Ok(json!({
            "CT_LO": d::CT_LO, "CT_HI": d::CT_HI, "CT_PAD": d::CT_PAD, "DEFAULT_VIEW": d::DEFAULT_VIEW,
            "SWIM_PERSP": d::SWIM_PERSP,
        })),
        "mul4" => to_json(&d::mul4(&arg(a, 0)?, &arg(a, 1)?)),
        "invAffine" => match d::inv_affine(&arg(a, 0)?) {
            Ok(m) => to_json(&m),
            Err(_) => Err(range_err("singular volume matrix")),
        },
        "apply4" => {
            let w: Option<f64> = arg(a, 2)?;
            to_json(&d::apply4(&arg(a, 0)?, arg(a, 1)?, w.unwrap_or(1.0)))
        }
        "dsNums" => {
            let st: Option<String> = arg(a, 0)?;
            let n: f64 = arg(a, 1)?;
            to_json(&d::ds_nums(st.as_deref(), n.max(0.0) as usize))
        }
        "volumeBudget" => to_json(&d::volume_budget(arg(a, 0)?)),
        "stackInfo" => {
            let n: Option<f64> = arg(a, 2)?;
            let n = match n {
                Some(n) if n >= 2.0 && n.fract() == 0.0 && n < 1e9 => n as usize,
                _ => return Ok(Value::Null),
            };
            let (h0, h1): (Option<d::Header>, Option<d::Header>) = (arg(a, 0)?, arg(a, 1)?);
            let (h2, h3): (Option<d::Header>, Option<d::Header>) = (arg(a, 3)?, arg(a, 4)?);
            to_json(&d::stack_info(
                h0.as_ref(),
                h1.as_ref(),
                n,
                h2.as_ref(),
                h3.as_ref(),
            ))
        }
        "slicePos" => {
            let i: f64 = arg(a, 1)?;
            to_json(&d::slice_pos(&stack(a, 0)?, i.max(0.0) as usize))
        }
        "withPositions" => {
            let st = stack(a, 0)?;
            let ipps: Vec<Option<Vec<Option<f64>>>> = arg(a, 1)?;
            let ipps: Vec<Option<d::V3>> = ipps.into_iter().map(|p| d::finite3(&p)).collect();
            // the instance numbers, when given, travel with the stack (they tell which file of a position is missing)
            let inst: Option<Vec<Option<f64>>> = arg(a, 2)?;
            let st = d::Stack { inst, ..st };
            to_json(&d::with_positions(&st, &ipps))
        }
        "readAllPositions" => {
            let remote: Option<bool> = arg(a, 1)?;
            to_json(&d::read_all_positions(
                opt_stack(a, 0)?.as_ref(),
                remote.unwrap_or(false),
            ))
        }
        "mergeSet" => {
            let r: f64 = arg(a, 1)?;
            let ct: Option<bool> = arg(a, 2)?;
            to_json(&d::merge_set(
                &stacks_opt(a, 0)?,
                r.max(0.0) as usize,
                ct.unwrap_or(false),
            ))
        }
        "planGrid" => {
            let st: Vec<d::Stack> = arg(a, 0)?;
            if st.is_empty() {
                return Err(type_err("no stack"));
            }
            for x in &st {
                stack_ok(x)?;
            }
            to_json(&d::plan_grid(&st, arg(a, 1)?))
        }
        "planGridIn" => {
            let st: Vec<d::Stack> = arg(a, 0)?;
            if st.is_empty() {
                return Err(type_err("no stack"));
            }
            for x in &st {
                stack_ok(x)?;
            }
            let rg: Option<d::Region> = arg(a, 2)?;
            to_json(&d::plan_grid_in(&st, arg(a, 1)?, rg.as_ref()))
        }
        "detailRegion" => {
            let st: Vec<d::Stack> = arg(a, 0)?;
            to_json(&d::detail_region(&st, arg(a, 1)?, v3(a, 2)?))
        }
        "chooseSlices" => to_json(&d::choose_slices(&grid(a, 0)?, &stack(a, 1)?)),
        "buildPlan" => {
            let lists: Vec<Vec<usize>> = arg(a, 0)?;
            to_json(&d::build_plan(&lists))
        }
        "volumeBuffers" => {
            let dm: d::Dims = arg(a, 0)?;
            dims_ok(&dm)?;
            let slot = match s.vols.iter().position(|v| v.is_none()) {
                Some(k) => k,
                None if s.vols.len() < VOLS_MAX => {
                    s.vols.push(None);
                    s.vols.len() - 1
                }
                None => return Err(range_err("too many volumes alive")),
            };
            let v = d::volume_buffers(dm);
            if v.is_none() {
                return Err(range_err("not enough memory for the 3D volume"));
            }
            s.vols[slot] = v;
            Ok(json!({ "h": slot }))
        }
        "volumeFree" => {
            let h: usize = arg(a, 0)?;
            if let Some(v) = s.vols.get_mut(h) {
                *v = None;
            }
            Ok(Value::Null)
        }
        "storeRange" => to_json(&d::store_range(
            arg::<Option<bool>>(a, 0)?.unwrap_or(false),
            arg(a, 1)?,
            arg(a, 2)?,
        )),
        "toNorm" => {
            let v: Option<f64> = arg(a, 0)?;
            to_json(&d::to_norm(v.unwrap_or(f64::NAN), arg(a, 1)?))
        }
        "placeSlice" => {
            let g = grid(a, 0)?;
            let h: usize = arg(a, 1)?;
            let st = stack(a, 2)?;
            let pos = v3(a, 3)?;
            let (t, n): (String, usize) = (arg(a, 4)?, arg(a, 5)?);
            let px = pixels_f64(&s.px, &t, n)?;
            let (slope, icept): (f64, f64) = (arg(a, 6)?, arg(a, 7)?);
            let (range, half): (d::Range, f64) = (arg(a, 8)?, arg(a, 9)?);
            let (pad, fin): (Option<f64>, Option<d::Final>) = (arg(a, 10)?, arg(a, 11)?);
            let need = dims_ok(&g.dims)?;
            let buf = vol_mut(s, h)?;
            if buf.vol.len() != need {
                return Err(range_err("the volume does not match the grid"));
            }
            let z = d::place_slice(&g, buf, &st, pos, &px, slope, icept, range, half, pad, fin);
            to_json(&z.map(|(a, b)| [a, b]))
        }
        "histogram" => {
            let n: usize = arg(a, 0)?;
            let layer =
                s.px.get(..n)
                    .ok_or_else(|| range_err("pixel buffer shorter than its count"))?;
            let mut hist = [0u32; 256];
            d::histogram(layer, &mut hist);
            to_json(&hist.to_vec())
        }
        "otsu" => {
            let h: Vec<Option<f64>> = arg(a, 0)?;
            let mut hist = [0.0; 256];
            for (k, v) in h.iter().take(256).enumerate() {
                hist[k] = v.unwrap_or(0.0);
            }
            to_json(&d::otsu(&hist))
        }
        "looks" => to_json(&d::looks(
            arg::<Option<bool>>(a, 0)?.unwrap_or(false),
            arg::<Option<f64>>(a, 1)?.unwrap_or(f64::NAN),
        )),
        "levelRange" => {
            let k: Option<String> = arg(a, 0)?;
            to_json(&d::level_range(
                k.as_deref().unwrap_or(""),
                arg::<Option<bool>>(a, 1)?.unwrap_or(false),
            ))
        }
        "levelText" => {
            let k: Option<String> = arg(a, 0)?;
            let l: Option<f64> = arg(a, 2)?;
            to_json(&d::level_text(
                k.as_deref().unwrap_or(""),
                arg::<Option<bool>>(a, 1)?.unwrap_or(false),
                l.unwrap_or(f64::NAN),
            ))
        }
        "viewRotation" => to_json(&d::view_rotation(arg(a, 0)?, arg(a, 1)?)),
        "clampPitch" => to_json(&d::clamp_pitch(arg(a, 0)?)),
        "clampZoom3d" => to_json(&d::clamp_zoom3d(arg(a, 0)?)),
        "rayMatrix" => match d::ray_matrix(&grid(a, 0)?, arg(a, 1)?) {
            Ok(m) => to_json(&m),
            Err(_) => Err(range_err("singular volume matrix")),
        },
        "viewHalf" => to_json(&d::view_half(arg(a, 0)?, arg(a, 1)?)),
        "slicePlane" => to_json(&d::slice_plane(
            &grid(a, 0)?,
            v3(a, 1)?,
            v3(a, 2)?,
            arg(a, 3)?,
        )),
        "slicePlaneEye" => to_json(&d::slice_plane_eye(
            &grid(a, 0)?,
            v3(a, 1)?,
            v3(a, 2)?,
            v3(a, 3)?,
        )),
        "planeMeetsBox" => to_json(&d::plane_meets_box(arg(a, 0)?)),
        "boxHit" => to_json(&d::box_hit(v3(a, 0)?, v3(a, 1)?)),
        "clipRay" => {
            let cut: Option<bool> = arg(a, 3)?;
            let persp: Option<f64> = arg(a, 5)?;
            to_json(&d::clip_ray(
                &arg(a, 0)?,
                arg(a, 1)?,
                arg(a, 2)?,
                persp.unwrap_or(0.0),
                cut.unwrap_or(false),
                arg(a, 4)?,
            ))
        }
        "camDefault" => to_json(&d::cam_default(&grid(a, 0)?, arg(a, 1)?)),
        "camMatrix" => match d::cam_matrix(&grid(a, 0)?, arg(a, 1)?) {
            Ok(m) => to_json(&m),
            Err(_) => Err(range_err("singular volume matrix")),
        },
        "camMove" => to_json(&d::cam_move(
            &grid(a, 0)?,
            arg(a, 1)?,
            arg(a, 2)?,
            arg(a, 3)?,
            arg(a, 4)?,
        )),
        "camTurn" => to_json(&d::cam_turn(arg(a, 0)?, arg(a, 1)?, arg(a, 2)?)),
        "camInside" => to_json(&d::cam_inside(&grid(a, 0)?, arg(a, 1)?)),
        "camTop" => to_json(&d::cam_top(&grid(a, 0)?, arg(a, 1)?)),
        "flyReaches" => to_json(&d::fly_reaches(&grid(a, 0)?, arg(a, 1)?)),
        "camFace" => to_json(&d::cam_face(
            &grid(a, 0)?,
            &arg::<d::Cam>(a, 1)?,
            arg(a, 2)?,
            arg(a, 3)?,
            arg(a, 4)?,
        )),
        "slicePoint" => to_json(&d::slice_point(
            arg(a, 0)?,
            arg(a, 1)?,
            arg(a, 2)?,
            arg(a, 3)?,
            arg(a, 4)?,
            arg(a, 5)?,
            arg(a, 6)?,
        )),
        "camAim" => {
            let t: Option<Vec<Option<f64>>> = arg(a, 3)?;
            let e: Option<Vec<Option<f64>>> = arg(a, 4)?;
            to_json(&d::cam_aim(
                &grid(a, 0)?,
                arg::<Option<f64>>(a, 1)?.unwrap_or(f64::NAN),
                arg::<Option<f64>>(a, 2)?.unwrap_or(f64::NAN),
                t.as_ref().and_then(|t| d::finite3(&Some(t.clone()))),
                e.as_ref().and_then(|e| d::finite3(&Some(e.clone()))),
            ))
        }
        "camSees" => to_json(&d::cam_sees(&grid(a, 0)?, arg(a, 1)?, arg(a, 2)?)),
        "camBelow" => to_json(&d::cam_below(&grid(a, 0)?, arg(a, 1)?)),
        "seeThrough" => to_json(&d::see_through(
            arg::<Option<bool>>(a, 0)?.unwrap_or(false),
            arg::<Option<f64>>(a, 1)?.unwrap_or(f64::NAN),
        )),
        "sliceMap" => {
            let (dc, dr, c, r): (f64, f64, f64, f64) =
                (arg(a, 4)?, arg(a, 5)?, arg(a, 6)?, arg(a, 7)?);
            to_json(&d::slice_map(
                &grid(a, 0)?,
                v3(a, 1)?,
                v3(a, 2)?,
                v3(a, 3)?,
                dc,
                dr,
                c,
                r,
            ))
        }
        "glassAlpha" => to_json(&d::glass_alpha(arg(a, 0)?, arg(a, 1)?)),
        "pickPoint" => {
            // the volume: a handle, or `n` bytes the page put in the pixel buffer
            let src: Value = arg(a, 0)?;
            let dm: d::Dims = arg(a, 1)?;
            dims_ok(&dm)?;
            let (am, sx, sy): ([f64; 16], f64, f64) = (arg(a, 2)?, arg(a, 3)?, arg(a, 4)?);
            let opt: d::PickOpt = arg(a, 5)?;
            let p = if let Some(h) = src.get("h").and_then(Value::as_u64) {
                let v = vol_mut(s, h as usize)?;
                d::pick_point(&v.vol, dm, &am, sx, sy, &opt)
            } else {
                let n = src
                    .get("n")
                    .and_then(Value::as_u64)
                    .ok_or_else(|| type_err("no volume"))? as usize;
                let b =
                    s.px.get(..n)
                        .ok_or_else(|| range_err("pixel buffer shorter than its count"))?;
                d::pick_point(b, dm, &am, sx, sy, &opt)
            };
            to_json(&p)
        }
        "slicePick" => {
            let c: f64 = arg(a, 1)?;
            let chosen: Option<Vec<Option<d::Chosen>>> = arg(a, 3)?;
            let tol: Option<f64> = arg(a, 4)?;
            let cur_i: Option<f64> = arg(a, 5)?;
            to_json(&d::slice_pick(
                &stacks_opt(a, 0)?,
                c.max(0.0) as usize,
                v3(a, 2)?,
                chosen.as_deref(),
                tol.unwrap_or(0.0),
                cur_i.filter(|v| *v >= 0.0).map(|v| v as usize),
            ))
        }
        "axisLabels" => to_json(&d::axis_labels(arg(a, 0)?)),
        "isTap" => to_json(&d::is_tap(
            arg::<Option<f64>>(a, 0)?.unwrap_or(f64::NAN),
            arg::<Option<f64>>(a, 1)?.unwrap_or(f64::NAN),
        )),
        "texToPatient" => to_json(&d::tex_to_patient(&grid(a, 0)?, v3(a, 1)?)),
        "frameHistogram" => {
            let (t, n): (String, usize) = (arg(a, 0)?, arg(a, 1)?);
            let px = pixels_f64(&s.px, &t, n)?;
            let (slope, icept, r): (f64, f64, d::Range) = (arg(a, 2)?, arg(a, 3)?, arg(a, 4)?);
            let step: Option<f64> = arg(a, 5)?;
            let step = step.map_or(7, |v| if v >= 1.0 { v as usize } else { 1 });
            to_json(&d::frame_histogram(&px, slope, icept, r, step).to_vec())
        }
        "slabFor" => to_json(&d::slab_for(arg(a, 0)?, arg(a, 1)?, arg(a, 2)?)),
        "slabOf" => {
            let c: d::Chosen = arg(a, 0)?;
            let j: usize = arg(a, 1)?;
            if c.sides.as_ref().is_some_and(|s| j >= s.len()) {
                return Err(range_err("no such entry"));
            }
            to_json(&d::slab_of(&c, j, arg(a, 2)?, arg(a, 3)?))
        }
        "finishVolume" => {
            let h: usize = arg(a, 0)?;
            to_json(&d::finish_volume(vol_mut(s, h)?))
        }
        _ => Err(type_err(format!("no function {f}"))),
    }
}

/// One call: `{"f": name, "a": [...]}` -> `{"ok": result}` or `{"err": "TypeError" | "RangeError", "msg": ...}`.
pub fn call(s: &mut State, input: &[u8]) -> String {
    let req: Result<Value, _> = serde_json::from_slice(input);
    let out = match req {
        Ok(v) => {
            let f = v.get("f").and_then(Value::as_str).unwrap_or("");
            let a = v
                .get("a")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            dispatch(s, f, &a)
        }
        Err(e) => Err(type_err(e.to_string())),
    };
    match out {
        Ok(v) => json!({ "ok": v }).to_string(),
        Err(Fail(k, m)) => json!({ "err": k, "msg": m }).to_string(),
    }
}

#[cfg(target_arch = "wasm32")]
#[allow(unsafe_code)] // #[no_mangle] only: the names JavaScript calls; no unsafe block
mod abi {
    use super::State;
    use std::cell::RefCell;

    thread_local!(static S: RefCell<State> = RefCell::new(State::default()));

    fn grow(v: &mut Vec<u8>, n: usize) -> u32 {
        if v.len() < n {
            v.resize(n, 0);
        }
        v.as_mut_ptr() as usize as u32
    }
    /// room for `n` bytes of call input; its address
    #[no_mangle]
    pub extern "C" fn d3_in(n: u32) -> u32 {
        S.with(|s| grow(&mut s.borrow_mut().input, n as usize))
    }
    /// room for `n` bytes of pixels; its address
    #[no_mangle]
    pub extern "C" fn d3_px(n: u32) -> u32 {
        S.with(|s| grow(&mut s.borrow_mut().px, n as usize))
    }
    /// run the call in the first `n` input bytes; the answer's length (its bytes at d3_out)
    #[no_mangle]
    pub extern "C" fn d3_call(n: u32) -> u32 {
        S.with(|s| {
            let mut s = s.borrow_mut();
            let st = &mut *s;
            let n = (n as usize).min(st.input.len());
            let out = super::call_split(st, n);
            st.output = out.into_bytes();
            st.output.len() as u32
        })
    }
    #[no_mangle]
    pub extern "C" fn d3_out() -> u32 {
        S.with(|s| s.borrow_mut().output.as_mut_ptr() as usize as u32)
    }
    /// a volume's values / quality bytes (0 when there is no such volume)
    #[no_mangle]
    pub extern "C" fn d3_vol(h: u32) -> u32 {
        S.with(|s| match s.borrow_mut().vols.get_mut(h as usize) {
            Some(Some(v)) => v.vol.as_mut_ptr() as usize as u32,
            _ => 0,
        })
    }
    #[no_mangle]
    pub extern "C" fn d3_qual(h: u32) -> u32 {
        S.with(|s| match s.borrow_mut().vols.get_mut(h as usize) {
            Some(Some(v)) => v.qual.as_mut_ptr() as usize as u32,
            _ => 0,
        })
    }
}

/// `call` on the first `n` input bytes, without holding a borrow of the input while the state changes
pub fn call_split(s: &mut State, n: usize) -> String {
    let input = std::mem::take(&mut s.input);
    let out = call(s, &input[..n]);
    s.input = input;
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(s: &mut State, req: Value) -> Value {
        serde_json::from_str(&call(s, req.to_string().as_bytes())).unwrap()
    }

    #[test]
    fn errors_are_named_and_nothing_panics() {
        let mut s = State::default();
        assert_eq!(
            run(&mut s, json!({"f": "invAffine", "a": [vec![0.0; 16]]}))["err"],
            "RangeError"
        );
        assert_eq!(run(&mut s, json!({"f": "nope"}))["err"], "TypeError");
        assert_eq!(call(&mut s, b"{not json"), call(&mut s, b"{not json"));
        // a stack that says a slice is used but gives no position: refused, not a panic
        let bad = json!({"n": 2, "cols": 2, "rows": 2, "X": [1,0,0], "Y": [0,1,0], "N": [0,0,1], "dc": 1, "dr": 1,
            "first": [0,0,0], "step": [0,0,1], "dir": [0,0,1], "gap": 1, "frameUID": null, "modality": "CT",
            "oriented": true, "positioned": true, "uneven": true, "pos": [null, null], "use": [1, 1], "ends": [0, 1]});
        let g = json!({"X": [1,0,0], "Y": [0,1,0], "N": [0,0,1], "origin": [0,0,0], "vox": [1,1,1],
            "dims": {"nx": 2, "ny": 2, "nz": 2}, "m": [2,0,0,0, 0,2,0,0, 0,0,2,0, 0,0,0,1], "center": [1,1,1],
            "radius": 1.7, "voxel": 1});
        assert_eq!(
            run(&mut s, json!({"f": "chooseSlices", "a": [g, bad]}))["err"],
            "TypeError"
        );
        let mut g0 = g.clone();
        g0["dims"]["nz"] = json!(0);
        assert_eq!(
            run(&mut s, json!({"f": "volumeBuffers", "a": [g0["dims"]]}))["err"],
            "RangeError"
        );
    }

    #[test]
    fn a_volume_by_handle() {
        let mut s = State::default();
        let h = run(
            &mut s,
            json!({"f": "volumeBuffers", "a": [{"nx": 2, "ny": 2, "nz": 2}]}),
        )["ok"]["h"]
            .clone();
        assert_eq!(h, 0);
        assert_eq!(s.vols[0].as_ref().unwrap().qual, vec![255; 8]);
        assert_eq!(run(&mut s, json!({"f": "finishVolume", "a": [0]}))["ok"], 0);
        run(&mut s, json!({"f": "volumeFree", "a": [0]}));
        assert_eq!(
            run(&mut s, json!({"f": "finishVolume", "a": [0]}))["err"],
            "RangeError"
        );
        s.px = vec![1, 0, 2, 0];
        assert_eq!(pixels_f64(&s.px, "i16", 2).ok().unwrap(), vec![1.0, 2.0]);
        assert!(pixels_f64(&s.px, "i16", 3).is_err());
    }
}
