//! Time to go: how long the battery lasts at the smoothed current, down to where the INVERTER cuts, or up to full. A
//! straight line; charging slows near full, so the page writes "≈".
use crate::cutoff::tol;
use crate::js::{at, b, f, num, round};
use serde_json::{json, Value};

pub const IDLE_A: f64 = 0.05;
pub const EMA_TAU_S: f64 = 60.0;
const EST_SPARE: f64 = 0.01; // within 1 % of an estimate the pack has reached it
const MAX_H: f64 = 30.0 * 24.0;

/// {remainAh, nominalAh, currentA, cutoffPct (null = a voltage not yet placed on the % scale)} -> {kind, hours}: kind
/// empty | full | idle | atCutoff | unknown. With est (the % is only an estimate for cutoffV, packV the reading) also
/// `to`, the % it counts to: 0 once the pack runs on at the estimate; and kind nearV at that voltage, a measurement.
pub fn time_to_go(o: &Value) -> Value {
    let no = |k: &str| json!({"kind": k, "hours": null});
    let (Some(rem), Some(nom), Some(a)) = (f(o, "remainAh"), f(o, "nominalAh"), f(o, "currentA"))
    else {
        return no("unknown");
    };
    if nom <= 0.0 {
        return no("unknown");
    }
    if a.abs() < IDLE_A {
        return no("idle");
    }
    if a > 0.0 {
        return json!({"kind": "full", "hours": num((nom - rem).max(0.0) / a)});
    }
    if o.get("cutoffPct").is_some_and(Value::is_null) {
        return no("unknown");
    }
    let usable = rem - nom * f(o, "cutoffPct").unwrap_or(0.0).clamp(0.0, 95.0) / 100.0;
    if b(o, "est") {
        let near = f(o, "cutoffV").is_some_and(|v| f(o, "packV").is_some_and(|x| x <= v + tol(v)));
        if near {
            return no("nearV");
        }
        let on = usable > nom * EST_SPARE; // else it is there and still running
        let (left, to) = if on {
            (usable, at(o, "cutoffPct").clone())
        } else {
            (rem.max(0.0), 0.into())
        };
        return json!({"kind": "empty", "hours": num(left / -a), "to": to});
    }
    if usable > 0.0 {
        return json!({"kind": "empty", "hours": num(usable / -a)});
    }
    json!({"kind": "atCutoff", "hours": 0})
}

/// {d, h, m, capped}: at most 30 d, so a trickle never reads "4 years"; null for no hours.
pub fn split(hours: Option<f64>) -> Value {
    let Some(h) = hours.filter(|h| *h >= 0.0) else {
        return Value::Null;
    };
    let m = round(h.min(MAX_H) * 60.0) as i64;
    json!({"d": m / 1440, "h": m % 1440 / 60, "m": m % 60, "capped": h > MAX_H})
}

/// The smoothed current: {v, t} (null = none yet) and a new value at t -> {v, t}. A compressor's or an inverter fan's
/// swing does not make the estimate jump.
pub fn ema(st: &Value, x: Option<f64>, t: f64, tau_s: f64) -> Value {
    let Some(x) = x else { return st.clone() };
    let Some(v) = f(st, "v") else {
        return json!({"v": num(x), "t": num(t)});
    };
    let dt = ((t - f(st, "t").unwrap_or(t)) / 1000.0).max(0.0);
    json!({"v": num(v + (1.0 - (-dt / tau_s).exp()) * (x - v)), "t": num(t)})
}
